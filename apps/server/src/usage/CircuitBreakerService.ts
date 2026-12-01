import {
  type CircuitBreakerEvaluationResult,
  type CircuitBreakerEvent,
  type CircuitBreakerPolicy,
  type CircuitBreakerPolicyInput,
  type CircuitBreakerResetInput,
  type CircuitBreakerScopeKind,
  type CircuitBreakerState,
  type CircuitBreakerUsageSample,
} from "@thesubject/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";

import * as AuditSinkService from "../policy/AuditSinkService.ts";

export class CircuitBreakerResetForbiddenError extends Schema.TaggedError<CircuitBreakerResetForbiddenError>()(
  "CircuitBreakerResetForbiddenError",
  { actorType: Schema.String },
) {
  override get message(): string {
    return `Only a human operator can reset a circuit breaker (received actorType=${this.actorType}).`;
  }
}

export class CircuitBreakerPersistenceError extends Schema.TaggedError<CircuitBreakerPersistenceError>()(
  "CircuitBreakerPersistenceError",
  { operation: Schema.String, detail: Schema.String },
) {
  override get message(): string {
    return `Circuit breaker ${this.operation} failed: ${this.detail}`;
  }
}

interface ScopeCounters {
  state: CircuitBreakerState;
  turnsUsed: number;
  estimatedUsdUsed: number;
  lastToolSignature: string | null;
  lastFailureCode: string | null;
  identicalFailureStreak: number;
}

const DEFAULT_MAX_TURNS = 40;
const DEFAULT_MAX_ESTIMATED_USD = 10;
const DEFAULT_MAX_IDENTICAL_FAILURES = 3;
// Conservative char-based fallback cost estimator (~$3/MTok blended) when provider hides token counts.
const FALLBACK_USD_PER_CHAR = 0.000001;

export interface CircuitBreakerStatusView {
  readonly policy: CircuitBreakerPolicy | null;
  readonly evaluation: CircuitBreakerEvaluationResult;
  readonly recentEvents: ReadonlyArray<CircuitBreakerEvent>;
}

export class CircuitBreakerService extends Context.Service<
  CircuitBreakerService,
  {
    readonly upsertPolicy: (
      input: CircuitBreakerPolicyInput,
    ) => Effect.Effect<CircuitBreakerPolicy, CircuitBreakerPersistenceError>;
    readonly getState: (
      scopeKind: CircuitBreakerScopeKind,
      scopeId: string,
    ) => Effect.Effect<CircuitBreakerStatusView, CircuitBreakerPersistenceError>;
    readonly recordSample: (
      sample: CircuitBreakerUsageSample,
    ) => Effect.Effect<CircuitBreakerEvaluationResult, CircuitBreakerPersistenceError>;
    readonly reset: (
      input: CircuitBreakerResetInput,
    ) => Effect.Effect<
      CircuitBreakerEvaluationResult,
      CircuitBreakerResetForbiddenError | CircuitBreakerPersistenceError
    >;
  }
>()("thesubject/usage/CircuitBreakerService") {}

const scopeKey = (scopeKind: CircuitBreakerScopeKind, scopeId: string) => `${scopeKind}:${scopeId}`;

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const auditSink = yield* AuditSinkService.AuditSinkService;
  const mutex = yield* Semaphore.make(1);
  const counters = new Map<string, ScopeCounters>();
  let eventSeq = 0;

  const getOrInitCounters = (key: string): ScopeCounters => {
    const existing = counters.get(key);
    if (existing !== undefined) return existing;
    const initial: ScopeCounters = {
      state: "CLOSED",
      turnsUsed: 0,
      estimatedUsdUsed: 0,
      lastToolSignature: null,
      lastFailureCode: null,
      identicalFailureStreak: 0,
    };
    counters.set(key, initial);
    return initial;
  };

  const loadPolicy = Effect.fn("CircuitBreakerService.loadPolicy")(function* (
    scopeKind: CircuitBreakerScopeKind,
    scopeId: string,
  ) {
    const rows = yield* sql<{
      readonly policy_id: string;
      readonly scope_kind: CircuitBreakerScopeKind;
      readonly scope_id: string;
      readonly max_turns: number;
      readonly max_estimated_usd: number;
      readonly max_identical_failures: number;
      readonly on_trip_action: "pause" | "downgrade_local";
      readonly updated_at: string;
    }>`
      SELECT policy_id, scope_kind, scope_id, max_turns, max_estimated_usd,
             max_identical_failures, on_trip_action, updated_at
      FROM circuit_breaker_policies
      WHERE scope_kind = ${scopeKind} AND scope_id = ${scopeId}
    `.pipe(
      Effect.mapError(
        (cause: SqlError.SqlError) =>
          new CircuitBreakerPersistenceError({ operation: "loadPolicy", detail: String(cause) }),
      ),
    );
    const row = rows[0];
    if (row === undefined) return null;
    return {
      policyId: row.policy_id,
      scopeKind: row.scope_kind,
      scopeId: row.scope_id,
      maxTurns: row.max_turns,
      maxEstimatedUsd: row.max_estimated_usd,
      maxIdenticalFailures: row.max_identical_failures,
      onTripAction: row.on_trip_action,
      updatedAt: row.updated_at,
    } satisfies CircuitBreakerPolicy;
  });

  const recordTransitionEvent = Effect.fn("CircuitBreakerService.recordTransitionEvent")(
    function* (args: {
      readonly policyId: string;
      readonly threadId: string;
      readonly prevState: CircuitBreakerState;
      readonly nextState: CircuitBreakerState;
      readonly reason: string;
      readonly actorId: string;
    }) {
      const now = yield* DateTime.now;
      const createdAt = DateTime.formatIso(now);
      eventSeq++;
      const eventId = `cb_${DateTime.toEpochMillis(now)}_${eventSeq}`;
      yield* sql`
        INSERT INTO circuit_breaker_events (
          event_id, policy_id, thread_id, prev_state, next_state, reason, actor_id, created_at
        ) VALUES (
          ${eventId},
          ${args.policyId},
          ${args.threadId},
          ${args.prevState},
          ${args.nextState},
          ${args.reason},
          ${args.actorId},
          ${createdAt}
        )
      `.pipe(
        Effect.mapError(
          (cause: SqlError.SqlError) =>
            new CircuitBreakerPersistenceError({ operation: "insertEvent", detail: String(cause) }),
        ),
      );
    },
  );

  const upsertPolicy = Effect.fn("CircuitBreakerService.upsertPolicy")(function* (
    input: CircuitBreakerPolicyInput,
  ) {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const updatedAt = DateTime.formatIso(yield* DateTime.now);
        const policyId = `cbp_${input.scopeKind}_${input.scopeId}`;
        yield* sql`
          INSERT INTO circuit_breaker_policies (
            policy_id, scope_kind, scope_id, max_turns, max_estimated_usd,
            max_identical_failures, on_trip_action, updated_at
          ) VALUES (
            ${policyId},
            ${input.scopeKind},
            ${input.scopeId},
            ${input.maxTurns},
            ${input.maxEstimatedUsd},
            ${input.maxIdenticalFailures},
            ${input.onTripAction},
            ${updatedAt}
          )
          ON CONFLICT(scope_kind, scope_id) DO UPDATE SET
            max_turns = excluded.max_turns,
            max_estimated_usd = excluded.max_estimated_usd,
            max_identical_failures = excluded.max_identical_failures,
            on_trip_action = excluded.on_trip_action,
            updated_at = excluded.updated_at
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new CircuitBreakerPersistenceError({
                operation: "upsertPolicy",
                detail: String(cause),
              }),
          ),
        );
        return {
          policyId,
          scopeKind: input.scopeKind,
          scopeId: input.scopeId,
          maxTurns: input.maxTurns,
          maxEstimatedUsd: input.maxEstimatedUsd,
          maxIdenticalFailures: input.maxIdenticalFailures,
          onTripAction: input.onTripAction,
          updatedAt,
        } satisfies CircuitBreakerPolicy;
      }),
    );
  });

  const getState = Effect.fn("CircuitBreakerService.getState")(function* (
    scopeKind: CircuitBreakerScopeKind,
    scopeId: string,
  ) {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const policy = yield* loadPolicy(scopeKind, scopeId);
        const state = getOrInitCounters(scopeKey(scopeKind, scopeId));
        const eventRows = yield* sql<{
          readonly event_id: string;
          readonly policy_id: string;
          readonly thread_id: string;
          readonly prev_state: CircuitBreakerState;
          readonly next_state: CircuitBreakerState;
          readonly reason: string;
          readonly actor_id: string;
          readonly created_at: string;
        }>`
          SELECT event_id, policy_id, thread_id, prev_state, next_state, reason, actor_id, created_at
          FROM circuit_breaker_events
          WHERE thread_id = ${scopeId}
          ORDER BY created_at DESC
          LIMIT 20
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new CircuitBreakerPersistenceError({
                operation: "listEvents",
                detail: String(cause),
              }),
          ),
        );

        return {
          policy,
          evaluation: {
            state: state.state,
            turnsUsed: state.turnsUsed,
            estimatedUsdUsed: Number(state.estimatedUsdUsed.toFixed(6)),
            identicalFailureStreak: state.identicalFailureStreak,
            warningTriggered: state.state === "WARNING_80PCT",
            tripped: state.state === "TRIPPED_PAUSED" || state.state === "DEGRADED_LOCAL",
            reason: eventRows[0]?.reason ?? null,
          },
          recentEvents: eventRows.map((row) => ({
            eventId: row.event_id,
            policyId: row.policy_id,
            threadId: row.thread_id,
            prevState: row.prev_state,
            nextState: row.next_state,
            reason: row.reason,
            actorId: row.actor_id,
            createdAt: row.created_at,
          })),
        } satisfies CircuitBreakerStatusView;
      }),
    );
  });

  const recordSample = Effect.fn("CircuitBreakerService.recordSample")(function* (
    sample: CircuitBreakerUsageSample,
  ) {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const policy = yield* loadPolicy(sample.scopeKind, sample.scopeId);
        const maxTurns = policy?.maxTurns ?? DEFAULT_MAX_TURNS;
        const maxUsd = policy?.maxEstimatedUsd ?? DEFAULT_MAX_ESTIMATED_USD;
        const maxFailures = policy?.maxIdenticalFailures ?? DEFAULT_MAX_IDENTICAL_FAILURES;
        const onTripAction = policy?.onTripAction ?? "pause";
        const policyId = policy?.policyId ?? `default_${sample.scopeKind}_${sample.scopeId}`;

        const entry = getOrInitCounters(scopeKey(sample.scopeKind, sample.scopeId));
        if (entry.state === "TRIPPED_PAUSED") {
          return {
            state: entry.state,
            turnsUsed: entry.turnsUsed,
            estimatedUsdUsed: Number(entry.estimatedUsdUsed.toFixed(6)),
            identicalFailureStreak: entry.identicalFailureStreak,
            warningTriggered: false,
            tripped: true,
            reason: "Circuit breaker is TRIPPED_PAUSED; human reset required.",
          } satisfies CircuitBreakerEvaluationResult;
        }

        const prevState = entry.state;
        const deltaUsd =
          sample.estimatedUsd ??
          ((sample.promptChars ?? 0) + (sample.completionChars ?? 0)) * FALLBACK_USD_PER_CHAR;

        entry.turnsUsed += 1;
        entry.estimatedUsdUsed += deltaUsd;

        if (sample.failureCode !== undefined && sample.toolSignature !== undefined) {
          if (
            entry.lastToolSignature === sample.toolSignature &&
            entry.lastFailureCode === sample.failureCode
          ) {
            entry.identicalFailureStreak += 1;
          } else {
            entry.lastToolSignature = sample.toolSignature;
            entry.lastFailureCode = sample.failureCode;
            entry.identicalFailureStreak = 1;
          }
        } else {
          entry.lastToolSignature = null;
          entry.lastFailureCode = null;
          entry.identicalFailureStreak = 0;
        }

        let nextState: CircuitBreakerState = prevState;
        let reason: string | null = null;

        const loopTripped = entry.identicalFailureStreak >= maxFailures;
        const budgetExceeded = entry.turnsUsed >= maxTurns || entry.estimatedUsdUsed >= maxUsd;
        const budgetWarning =
          entry.turnsUsed >= Math.ceil(maxTurns * 0.8) || entry.estimatedUsdUsed >= maxUsd * 0.8;

        if (loopTripped || budgetExceeded) {
          if (
            prevState !== "DEGRADED_LOCAL" &&
            onTripAction === "downgrade_local" &&
            sample.hasHealthyLocalRuntime === true
          ) {
            nextState = "DEGRADED_LOCAL";
            reason = loopTripped
              ? `Identical failure loop (${entry.identicalFailureStreak}x) triggered local fallback.`
              : "Usage ceiling reached; downgraded turn routing to local runtime.";
          } else {
            nextState = "TRIPPED_PAUSED";
            reason = loopTripped
              ? `Identical failure streak reached ${entry.identicalFailureStreak}/${maxFailures}.`
              : `Budget limit reached (turns=${entry.turnsUsed}/${maxTurns}, usd=${entry.estimatedUsdUsed.toFixed(4)}/${maxUsd}).`;
          }
        } else if (budgetWarning && prevState === "CLOSED") {
          nextState = "WARNING_80PCT";
          reason = "Usage reached >= 80% warning threshold.";
        }

        entry.state = nextState;
        if (nextState !== prevState && reason !== null) {
          yield* recordTransitionEvent({
            policyId,
            threadId: sample.threadId,
            prevState,
            nextState,
            reason,
            actorId: "system_circuit_breaker",
          });
        }

        return {
          state: nextState,
          turnsUsed: entry.turnsUsed,
          estimatedUsdUsed: Number(entry.estimatedUsdUsed.toFixed(6)),
          identicalFailureStreak: entry.identicalFailureStreak,
          warningTriggered: nextState === "WARNING_80PCT",
          tripped: nextState === "TRIPPED_PAUSED" || nextState === "DEGRADED_LOCAL",
          reason,
        } satisfies CircuitBreakerEvaluationResult;
      }),
    );
  });

  const reset = Effect.fn("CircuitBreakerService.reset")(function* (
    input: CircuitBreakerResetInput,
  ) {
    if (input.actorType !== "user") {
      return yield* new CircuitBreakerResetForbiddenError({ actorType: input.actorType });
    }

    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const policy = yield* loadPolicy(input.scopeKind, input.scopeId);
        const policyId = policy?.policyId ?? `default_${input.scopeKind}_${input.scopeId}`;
        const entry = getOrInitCounters(scopeKey(input.scopeKind, input.scopeId));
        const prevState = entry.state;

        entry.state = "CLOSED";
        entry.turnsUsed = 0;
        entry.estimatedUsdUsed = 0;
        entry.identicalFailureStreak = 0;
        entry.lastToolSignature = null;
        entry.lastFailureCode = null;

        const reason = input.reason ?? "Human operator reset circuit breaker.";
        yield* recordTransitionEvent({
          policyId,
          threadId: input.threadId,
          prevState,
          nextState: "CLOSED",
          reason,
          actorId: input.actorId,
        });

        yield* auditSink
          .append({
            actorId: input.actorId,
            threadId: input.threadId,
            toolKind: "circuit_breaker_reset",
            decision: "allow",
            riskTier: "medium",
            target: `${input.scopeKind}:${input.scopeId} (${reason})`,
          })
          .pipe(
            Effect.mapError(
              (cause) =>
                new CircuitBreakerPersistenceError({
                  operation: "auditReset",
                  detail: String(cause),
                }),
            ),
          );

        return {
          state: "CLOSED",
          turnsUsed: 0,
          estimatedUsdUsed: 0,
          identicalFailureStreak: 0,
          warningTriggered: false,
          tripped: false,
          reason,
        } satisfies CircuitBreakerEvaluationResult;
      }),
    );
  });

  return CircuitBreakerService.of({ upsertPolicy, getState, recordSample, reset });
});

export const layer = Layer.effect(CircuitBreakerService, make);
