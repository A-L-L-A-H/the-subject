import {
  type AutomationDispatchInput,
  type AutomationDispatchResult,
  AutomationRoutingDecision,
  AutomationRoutingPolicy,
  type AutomationRunRecord,
  type AutomationRunStatus,
  type AutomationTriggerKind,
  type CircuitBreakerScopeKind,
  type CircuitBreakerState,
  type PolicyEvaluationInput,
  PolicyEvaluationResult,
  type PolicyToolKind,
} from "@thesubject/contracts";
import {
  createHybridIntelligenceRouter,
  type AiRoutingPolicy,
  type LocalAiRuntimeContract,
  type RuntimeHealthStatus,
} from "@thesubject/intelligence";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as PolicyEngineV2 from "../policy/PolicyEngineV2.ts";
import * as CircuitBreakerService from "../usage/CircuitBreakerService.ts";

export class AutomationPersistenceError extends Schema.TaggedError<AutomationPersistenceError>()(
  "AutomationPersistenceError",
  { operation: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Automation persistence operation ${this.operation} failed.`;
  }
}

export class AutomationRunNotFoundError extends Schema.TaggedError<AutomationRunNotFoundError>()(
  "AutomationRunNotFoundError",
  { runId: Schema.String },
) {
  override get message(): string {
    return `Automation run ${this.runId} was not found.`;
  }
}

export class AutomationInvalidTransitionError extends Schema.TaggedError<AutomationInvalidTransitionError>()(
  "AutomationInvalidTransitionError",
  { runId: Schema.String, fromStatus: Schema.String, toStatus: Schema.String },
) {
  override get message(): string {
    return `Cannot transition automation run ${this.runId} from ${this.fromStatus} to ${this.toStatus}.`;
  }
}

interface AutomationRunRow {
  readonly run_id: string;
  readonly schedule_id: string | null;
  readonly workflow_id: string | null;
  readonly idempotency_key: string;
  readonly trigger_kind: AutomationTriggerKind;
  readonly status: AutomationRunStatus;
  readonly actor_id: string;
  readonly thread_id: string | null;
  readonly tool_kind: PolicyToolKind;
  readonly target: string;
  readonly routing_policy_json: string;
  readonly routing_decision_json: string | null;
  readonly policy_decision_json: string | null;
  readonly breaker_state: CircuitBreakerState | null;
  readonly error_message: string | null;
  readonly attempt_count: number;
  readonly created_at_iso: string;
  readonly updated_at_iso: string;
  readonly completed_at_iso: string | null;
}

const RoutingPolicyJson = Schema.fromJsonString(AutomationRoutingPolicy);
const RoutingDecisionJson = Schema.fromJsonString(AutomationRoutingDecision);
const PolicyDecisionJson = Schema.fromJsonString(PolicyEvaluationResult);

const decodeRoutingPolicy = Schema.decodeUnknownEffect(RoutingPolicyJson);
const encodeRoutingPolicy = Schema.encodeEffect(RoutingPolicyJson);
const decodeRoutingDecision = Schema.decodeUnknownEffect(RoutingDecisionJson);
const encodeRoutingDecision = Schema.encodeEffect(RoutingDecisionJson);
const decodePolicyDecision = Schema.decodeUnknownEffect(PolicyDecisionJson);
const encodePolicyDecision = Schema.encodeEffect(PolicyDecisionJson);

const toPersistenceError = (operation: string) => (cause: unknown) =>
  new AutomationPersistenceError({ operation, cause });

const toAiRoutingPolicy = (policy: AutomationRoutingPolicy): AiRoutingPolicy => ({
  preferLocal: policy.preferLocal,
  locality: policy.locality,
  fallbackOrder: [...policy.fallbackOrder],
  ...(policy.maxLatencyMs !== undefined ? { maxLatencyMs: policy.maxLatencyMs } : {}),
  ...(policy.airgapped !== undefined ? { airgapped: policy.airgapped } : {}),
  ...(policy.routingMode !== undefined ? { routingMode: policy.routingMode } : {}),
  ...(policy.runtimeHealth !== undefined ? { runtimeHealth: policy.runtimeHealth } : {}),
  ...(policy.turnKind !== undefined ? { turnKind: policy.turnKind } : {}),
});

const resolveBreakerScopes = (
  input: AutomationDispatchInput,
): ReadonlyArray<readonly [CircuitBreakerScopeKind, string]> => {
  if (input.breakerScopeKind !== undefined && input.breakerScopeId !== undefined) {
    return [[input.breakerScopeKind, input.breakerScopeId]];
  }
  const scopes: Array<readonly [CircuitBreakerScopeKind, string]> = [];
  if (input.threadId !== undefined) {
    scopes.push(["thread", input.threadId]);
  }
  const workflowScopeId = input.workflowId ?? input.scheduleId;
  if (workflowScopeId !== undefined) {
    scopes.push(["workflow", workflowScopeId]);
  }
  if (scopes.length === 0) {
    scopes.push(["workflow", input.idempotencyKey]);
  }
  return scopes;
};

const BREAKER_SEVERITY: Readonly<Record<CircuitBreakerState, number>> = {
  CLOSED: 0,
  WARNING_80PCT: 1,
  DEGRADED_LOCAL: 2,
  TRIPPED_PAUSED: 3,
};

const RECOVERABLE_STATUSES = new Set<AutomationRunStatus>(["queued", "running"]);

export class UnifiedAutomationService extends Context.Service<
  UnifiedAutomationService,
  {
    readonly dispatchRun: (
      input: AutomationDispatchInput,
    ) => Effect.Effect<AutomationDispatchResult, AutomationPersistenceError>;
    readonly markCompleted: (
      runId: string,
    ) => Effect.Effect<
      AutomationRunRecord,
      AutomationRunNotFoundError | AutomationInvalidTransitionError | AutomationPersistenceError
    >;
    readonly markFailed: (
      runId: string,
      errorMessage: string,
    ) => Effect.Effect<
      AutomationRunRecord,
      AutomationRunNotFoundError | AutomationInvalidTransitionError | AutomationPersistenceError
    >;
    readonly recoverInflightRuns: () => Effect.Effect<
      ReadonlyArray<AutomationRunRecord>,
      AutomationPersistenceError
    >;
    readonly getRunById: (
      runId: string,
    ) => Effect.Effect<AutomationRunRecord | null, AutomationPersistenceError>;
    readonly getRunByIdempotencyKey: (
      idempotencyKey: string,
    ) => Effect.Effect<AutomationRunRecord | null, AutomationPersistenceError>;
    readonly listRuns: (options?: {
      readonly status?: AutomationRunStatus;
      readonly scheduleId?: string;
      readonly limit?: number;
    }) => Effect.Effect<ReadonlyArray<AutomationRunRecord>, AutomationPersistenceError>;
    readonly registerRuntime: (runtime: LocalAiRuntimeContract) => Effect.Effect<void>;
    readonly setRuntimeHealth: (
      runtimeId: string,
      status: RuntimeHealthStatus,
    ) => Effect.Effect<void>;
    readonly listRuntimes: () => Effect.Effect<ReadonlyArray<LocalAiRuntimeContract>>;
  }
>()("thesubject/workflows/UnifiedAutomationService") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const policyEngine = yield* PolicyEngineV2.PolicyEngineV2;
  const breaker = yield* CircuitBreakerService.CircuitBreakerService;
  const router = createHybridIntelligenceRouter();
  let runSeq = 0;

  // Uses Effect.fnUntraced because this helper always runs within a traced service method's span.
  const decodeRow = Effect.fnUntraced(function* (row: AutomationRunRow) {
    const routingPolicy = yield* decodeRoutingPolicy(row.routing_policy_json).pipe(
      Effect.mapError(toPersistenceError("decodeRoutingPolicy")),
    );
    const routingDecision =
      row.routing_decision_json === null
        ? null
        : yield* decodeRoutingDecision(row.routing_decision_json).pipe(
            Effect.mapError(toPersistenceError("decodeRoutingDecision")),
          );
    const policyDecision =
      row.policy_decision_json === null
        ? null
        : yield* decodePolicyDecision(row.policy_decision_json).pipe(
            Effect.mapError(toPersistenceError("decodePolicyDecision")),
          );

    return {
      runId: row.run_id,
      scheduleId: row.schedule_id,
      workflowId: row.workflow_id,
      idempotencyKey: row.idempotency_key,
      triggerKind: row.trigger_kind,
      status: row.status,
      actorId: row.actor_id,
      threadId: row.thread_id,
      toolKind: row.tool_kind,
      target: row.target,
      routingPolicy,
      routingDecision,
      policyDecision,
      breakerState: row.breaker_state,
      errorMessage: row.error_message,
      attemptCount: row.attempt_count,
      createdAtIso: row.created_at_iso,
      updatedAtIso: row.updated_at_iso,
      completedAtIso: row.completed_at_iso,
    } satisfies AutomationRunRecord;
  });

  // Uses Effect.fnUntraced because callers already own the outer operation span.
  const selectByRunId = Effect.fnUntraced(function* (runId: string) {
    const rows = yield* sql<AutomationRunRow>`
      SELECT
        run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
        actor_id, thread_id, tool_kind, target, routing_policy_json,
        routing_decision_json, policy_decision_json, breaker_state, error_message,
        attempt_count, created_at_iso, updated_at_iso, completed_at_iso
      FROM durable_automation_runs
      WHERE run_id = ${runId}
      LIMIT 1
    `.pipe(Effect.mapError(toPersistenceError("selectByRunId")));
    const row = rows[0];
    if (row === undefined) return null;
    return yield* decodeRow(row);
  });

  // Uses Effect.fnUntraced because callers already own the outer operation span.
  const selectByIdempotencyKey = Effect.fnUntraced(function* (idempotencyKey: string) {
    const rows = yield* sql<AutomationRunRow>`
      SELECT
        run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
        actor_id, thread_id, tool_kind, target, routing_policy_json,
        routing_decision_json, policy_decision_json, breaker_state, error_message,
        attempt_count, created_at_iso, updated_at_iso, completed_at_iso
      FROM durable_automation_runs
      WHERE idempotency_key = ${idempotencyKey}
      LIMIT 1
    `.pipe(Effect.mapError(toPersistenceError("selectByIdempotencyKey")));
    const row = rows[0];
    if (row === undefined) return null;
    return yield* decodeRow(row);
  });

  const dispatchRun = Effect.fn("UnifiedAutomationService.dispatchRun")(function* (
    input: AutomationDispatchInput,
  ) {
    const now = yield* DateTime.now;
    const nowIso = DateTime.formatIso(now);
    const entropy = yield* Random.nextIntBetween(0, 0x7fffffff);
    runSeq += 1;
    const candidateRunId = `auto_${DateTime.toEpochMillis(now)}_${runSeq}_${entropy.toString(16)}`;
    const routingPolicyJson = yield* encodeRoutingPolicy(input.routingPolicy).pipe(
      Effect.mapError(toPersistenceError("encodeRoutingPolicy")),
    );

    const claim = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`
            INSERT OR IGNORE INTO durable_automation_runs (
              run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
              actor_id, thread_id, tool_kind, target, routing_policy_json,
              routing_decision_json, policy_decision_json, breaker_state,
              error_message, attempt_count, created_at_iso, updated_at_iso, completed_at_iso
            ) VALUES (
              ${candidateRunId},
              ${input.scheduleId ?? null},
              ${input.workflowId ?? null},
              ${input.idempotencyKey},
              ${input.triggerKind},
              ${"queued"},
              ${input.actorId},
              ${input.threadId ?? null},
              ${input.toolKind},
              ${input.target},
              ${routingPolicyJson},
              ${null},
              ${null},
              ${null},
              ${null},
              ${1},
              ${nowIso},
              ${nowIso},
              ${null}
            )
          `;
          const claimed = yield* selectByIdempotencyKey(input.idempotencyKey);
          return claimed;
        }),
      )
      .pipe(Effect.mapError(toPersistenceError("claimRun")));

    if (claim === null) {
      return yield* new AutomationPersistenceError({
        operation: "claimRun",
        cause: new Error("Failed to read claimed automation run row."),
      });
    }

    if (claim.runId !== candidateRunId) {
      return {
        runId: claim.runId,
        deduplicated: true,
        status: claim.status,
        routingDecision: claim.routingDecision,
        policyDecision: claim.policyDecision,
        breakerState: claim.breakerState,
        run: claim,
      } satisfies AutomationDispatchResult;
    }

    const policyInput: PolicyEvaluationInput = {
      actorId: input.actorId,
      toolKind: input.toolKind,
      target: input.target,
      ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
      ...(input.workspaceRoot !== undefined ? { workspaceRoot: input.workspaceRoot } : {}),
      ...(input.repoPolicyPath !== undefined ? { repoPolicyPath: input.repoPolicyPath } : {}),
      ...(input.sessionGrants !== undefined ? { sessionGrants: input.sessionGrants } : {}),
    };
    const policyDecision = yield* policyEngine.evaluate(policyInput);
    const policyDecisionJson = yield* encodePolicyDecision(policyDecision).pipe(
      Effect.mapError(toPersistenceError("encodePolicyDecision")),
    );

    if (policyDecision.decision === "deny") {
      const blockedIso = DateTime.formatIso(yield* DateTime.now);
      const updated = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              UPDATE durable_automation_runs
              SET status = ${"blocked_policy"},
                  policy_decision_json = ${policyDecisionJson},
                  error_message = ${policyDecision.reason},
                  updated_at_iso = ${blockedIso},
                  completed_at_iso = ${blockedIso}
              WHERE run_id = ${claim.runId} AND status = ${"queued"}
            `;
            return yield* selectByRunId(claim.runId);
          }),
        )
        .pipe(Effect.mapError(toPersistenceError("blockPolicy")));

      const run = updated ?? claim;
      return {
        runId: run.runId,
        deduplicated: false,
        status: run.status,
        routingDecision: run.routingDecision,
        policyDecision: run.policyDecision,
        breakerState: run.breakerState,
        run,
      } satisfies AutomationDispatchResult;
    }

    const scopes = resolveBreakerScopes(input);
    let breakerState: CircuitBreakerState = "CLOSED";
    let trippedReason: string | null = null;
    for (const [scopeKind, scopeId] of scopes) {
      const view = yield* breaker
        .getState(scopeKind, scopeId)
        .pipe(Effect.mapError(toPersistenceError("checkCircuitBreaker")));
      const candidateState = view.evaluation.state;
      if (BREAKER_SEVERITY[candidateState] > BREAKER_SEVERITY[breakerState]) {
        breakerState = candidateState;
      }
      if (candidateState === "TRIPPED_PAUSED") {
        trippedReason =
          view.evaluation.reason ??
          `Circuit breaker ${scopeKind}:${scopeId} is TRIPPED_PAUSED; human reset required.`;
        break;
      }
    }

    if (breakerState === "TRIPPED_PAUSED") {
      const blockedIso = DateTime.formatIso(yield* DateTime.now);
      const updated = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              UPDATE durable_automation_runs
              SET status = ${"blocked_breaker"},
                  policy_decision_json = ${policyDecisionJson},
                  breaker_state = ${breakerState},
                  error_message = ${trippedReason},
                  updated_at_iso = ${blockedIso},
                  completed_at_iso = ${blockedIso}
              WHERE run_id = ${claim.runId} AND status = ${"queued"}
            `;
            return yield* selectByRunId(claim.runId);
          }),
        )
        .pipe(Effect.mapError(toPersistenceError("blockBreaker")));

      const run = updated ?? claim;
      return {
        runId: run.runId,
        deduplicated: false,
        status: run.status,
        routingDecision: run.routingDecision,
        policyDecision: run.policyDecision,
        breakerState: run.breakerState,
        run,
      } satisfies AutomationDispatchResult;
    }

    const baseRoutingPolicy = toAiRoutingPolicy(input.routingPolicy);
    const effectiveRoutingPolicy: AiRoutingPolicy =
      breakerState === "DEGRADED_LOCAL" &&
      baseRoutingPolicy.airgapped !== true &&
      baseRoutingPolicy.routingMode !== "airgapped"
        ? {
            ...baseRoutingPolicy,
            preferLocal: true,
            routingMode: "local-only",
          }
        : baseRoutingPolicy;

    const hasRegisteredRuntimes = router.listRuntimes().length > 0;
    const rawDecision = router.selectRuntime(effectiveRoutingPolicy);
    const routingDecision: AutomationRoutingDecision | null =
      rawDecision === null
        ? null
        : {
            runtimeId: rawDecision.runtimeId,
            locality: rawDecision.locality,
            reason: rawDecision.reason,
            ...(rawDecision.airgapped !== undefined ? { airgapped: rawDecision.airgapped } : {}),
            ...(rawDecision.fallbackUsed !== undefined
              ? { fallbackUsed: rawDecision.fallbackUsed }
              : {}),
            ...(rawDecision.latencyMs !== undefined ? { latencyMs: rawDecision.latencyMs } : {}),
          };

    if (hasRegisteredRuntimes && routingDecision === null) {
      const failedIso = DateTime.formatIso(yield* DateTime.now);
      const failureReason =
        effectiveRoutingPolicy.airgapped === true ||
        effectiveRoutingPolicy.routingMode === "airgapped"
          ? "No eligible local loopback runtime satisfied airgapped routing policy."
          : "No eligible runtime satisfied routing policy.";
      const updated = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              UPDATE durable_automation_runs
              SET status = ${"failed"},
                  routing_decision_json = ${null},
                  policy_decision_json = ${policyDecisionJson},
                  breaker_state = ${breakerState},
                  error_message = ${failureReason},
                  updated_at_iso = ${failedIso},
                  completed_at_iso = ${failedIso}
              WHERE run_id = ${claim.runId} AND status = ${"queued"}
            `;
            return yield* selectByRunId(claim.runId);
          }),
        )
        .pipe(Effect.mapError(toPersistenceError("failRouting")));

      const run = updated ?? claim;
      return {
        runId: run.runId,
        deduplicated: false,
        status: run.status,
        routingDecision: run.routingDecision,
        policyDecision: run.policyDecision,
        breakerState: run.breakerState,
        run,
      } satisfies AutomationDispatchResult;
    }

    const routingDecisionJson =
      routingDecision === null
        ? null
        : yield* encodeRoutingDecision(routingDecision).pipe(
            Effect.mapError(toPersistenceError("encodeRoutingDecision")),
          );

    const runningIso = DateTime.formatIso(yield* DateTime.now);
    const updated = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* sql`
            UPDATE durable_automation_runs
            SET status = ${"running"},
                routing_decision_json = ${routingDecisionJson},
                policy_decision_json = ${policyDecisionJson},
                breaker_state = ${breakerState},
                updated_at_iso = ${runningIso}
            WHERE run_id = ${claim.runId} AND status = ${"queued"}
          `;
          return yield* selectByRunId(claim.runId);
        }),
      )
      .pipe(Effect.mapError(toPersistenceError("startRun")));

    const run = updated ?? claim;
    return {
      runId: run.runId,
      deduplicated: false,
      status: run.status,
      routingDecision: run.routingDecision,
      policyDecision: run.policyDecision,
      breakerState: run.breakerState,
      run,
    } satisfies AutomationDispatchResult;
  });

  const transitionTerminal = Effect.fnUntraced(function* (
    runId: string,
    nextStatus: "completed" | "failed",
    errorMessage: string | null,
  ) {
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const outcome = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const existing = yield* selectByRunId(runId);
          if (existing === null) {
            return { kind: "missing" } as const;
          }
          if (!RECOVERABLE_STATUSES.has(existing.status)) {
            return { kind: "invalid", fromStatus: existing.status } as const;
          }
          yield* sql`
            UPDATE durable_automation_runs
            SET status = ${nextStatus},
                error_message = ${errorMessage},
                updated_at_iso = ${nowIso},
                completed_at_iso = ${nowIso}
            WHERE run_id = ${runId} AND status IN ('queued', 'running')
          `;
          const updated = yield* selectByRunId(runId);
          if (updated === null) {
            return { kind: "missing" } as const;
          }
          return { kind: "ok", run: updated } as const;
        }),
      )
      .pipe(Effect.mapError(toPersistenceError(`transition_${nextStatus}`)));

    if (outcome.kind === "missing") {
      return yield* new AutomationRunNotFoundError({ runId });
    }
    if (outcome.kind === "invalid") {
      return yield* new AutomationInvalidTransitionError({
        runId,
        fromStatus: outcome.fromStatus,
        toStatus: nextStatus,
      });
    }
    return outcome.run;
  });

  const markCompleted = Effect.fn("UnifiedAutomationService.markCompleted")(function* (
    runId: string,
  ) {
    return yield* transitionTerminal(runId, "completed", null);
  });

  const markFailed = Effect.fn("UnifiedAutomationService.markFailed")(function* (
    runId: string,
    errorMessage: string,
  ) {
    return yield* transitionTerminal(runId, "failed", errorMessage);
  });

  const recoverInflightRuns = Effect.fn("UnifiedAutomationService.recoverInflightRuns")(
    function* () {
      const nowIso = DateTime.formatIso(yield* DateTime.now);
      const recoveryMessage = "Interrupted inflight automation run recovered after restart.";
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const inflight = yield* sql<{ readonly run_id: string }>`
              SELECT run_id
              FROM durable_automation_runs
              WHERE status IN ('queued', 'running')
              ORDER BY created_at_iso ASC
            `;
            if (inflight.length === 0) {
              return [] as ReadonlyArray<AutomationRunRecord>;
            }
            yield* sql`
              UPDATE durable_automation_runs
              SET status = ${"failed"},
                  error_message = COALESCE(error_message, ${recoveryMessage}),
                  updated_at_iso = ${nowIso},
                  completed_at_iso = ${nowIso}
              WHERE status IN ('queued', 'running')
            `;
            const recovered: AutomationRunRecord[] = [];
            for (const row of inflight) {
              const record = yield* selectByRunId(row.run_id);
              if (record !== null) {
                recovered.push(record);
              }
            }
            return recovered as ReadonlyArray<AutomationRunRecord>;
          }),
        )
        .pipe(Effect.mapError(toPersistenceError("recoverInflightRuns")));
    },
  );

  const getRunById = Effect.fn("UnifiedAutomationService.getRunById")(function* (runId: string) {
    return yield* selectByRunId(runId);
  });

  const getRunByIdempotencyKey = Effect.fn("UnifiedAutomationService.getRunByIdempotencyKey")(
    function* (idempotencyKey: string) {
      return yield* selectByIdempotencyKey(idempotencyKey);
    },
  );

  const listRuns = Effect.fn("UnifiedAutomationService.listRuns")(function* (options?: {
    readonly status?: AutomationRunStatus;
    readonly scheduleId?: string;
    readonly limit?: number;
  }) {
    const limit = Math.max(1, Math.min(options?.limit ?? 100, 500));
    const rows = yield* (
      options?.status !== undefined && options?.scheduleId !== undefined
        ? sql<AutomationRunRow>`
          SELECT
            run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
            actor_id, thread_id, tool_kind, target, routing_policy_json,
            routing_decision_json, policy_decision_json, breaker_state, error_message,
            attempt_count, created_at_iso, updated_at_iso, completed_at_iso
          FROM durable_automation_runs
          WHERE status = ${options.status} AND schedule_id = ${options.scheduleId}
          ORDER BY updated_at_iso DESC
          LIMIT ${limit}
        `
        : options?.status !== undefined
          ? sql<AutomationRunRow>`
            SELECT
              run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
              actor_id, thread_id, tool_kind, target, routing_policy_json,
              routing_decision_json, policy_decision_json, breaker_state, error_message,
              attempt_count, created_at_iso, updated_at_iso, completed_at_iso
            FROM durable_automation_runs
            WHERE status = ${options.status}
            ORDER BY updated_at_iso DESC
            LIMIT ${limit}
          `
          : options?.scheduleId !== undefined
            ? sql<AutomationRunRow>`
              SELECT
                run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
                actor_id, thread_id, tool_kind, target, routing_policy_json,
                routing_decision_json, policy_decision_json, breaker_state, error_message,
                attempt_count, created_at_iso, updated_at_iso, completed_at_iso
              FROM durable_automation_runs
              WHERE schedule_id = ${options.scheduleId}
              ORDER BY updated_at_iso DESC
              LIMIT ${limit}
            `
            : sql<AutomationRunRow>`
              SELECT
                run_id, schedule_id, workflow_id, idempotency_key, trigger_kind, status,
                actor_id, thread_id, tool_kind, target, routing_policy_json,
                routing_decision_json, policy_decision_json, breaker_state, error_message,
                attempt_count, created_at_iso, updated_at_iso, completed_at_iso
              FROM durable_automation_runs
              ORDER BY updated_at_iso DESC
              LIMIT ${limit}
            `
    ).pipe(Effect.mapError(toPersistenceError("listRuns")));

    const decoded: AutomationRunRecord[] = [];
    for (const row of rows) {
      decoded.push(yield* decodeRow(row));
    }
    return decoded as ReadonlyArray<AutomationRunRecord>;
  });

  const registerRuntime = Effect.fn("UnifiedAutomationService.registerRuntime")(function* (
    runtime: LocalAiRuntimeContract,
  ) {
    yield* Effect.sync(() => {
      router.registerRuntime(runtime);
    });
  });

  const setRuntimeHealth = Effect.fn("UnifiedAutomationService.setRuntimeHealth")(function* (
    runtimeId: string,
    status: RuntimeHealthStatus,
  ) {
    yield* Effect.sync(() => {
      router.setRuntimeHealth(runtimeId, status);
    });
  });

  const listRuntimes = Effect.fn("UnifiedAutomationService.listRuntimes")(function* () {
    return yield* Effect.sync(() => router.listRuntimes());
  });

  return UnifiedAutomationService.of({
    dispatchRun,
    markCompleted,
    markFailed,
    recoverInflightRuns,
    getRunById,
    getRunByIdempotencyKey,
    listRuns,
    registerRuntime,
    setRuntimeHealth,
    listRuntimes,
  });
});

export const layer = Layer.effect(UnifiedAutomationService, make);
