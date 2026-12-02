import {
  type NodeId,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
  type ProviderDriverKind,
  type ProviderSessionId,
  type ProviderThreadId,
  type ProviderTurnId,
  type RunId,
  type RuntimeMode,
  type RuntimeRequestId,
  type ThreadId,
} from "@thesubject/contracts";
import * as IdAllocator from "@thesubject/provider-core/server/IdAllocator";
import type * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

import type {
  SubjectAgentApprovalCheckInput,
  SubjectAgentPermissionDecision,
  SubjectAgentPermissionGate,
} from "./tools/types.ts";

const RUNTIME_MODE_RANK: Record<RuntimeMode, number> = {
  "approval-required": 0,
  "auto-accept-edits": 1,
  auto: 2,
  "full-access": 3,
};

export function clampRuntimeMode(
  requested: RuntimeMode,
  maxRuntimeMode: RuntimeMode | undefined,
): RuntimeMode {
  if (maxRuntimeMode === undefined) return requested;
  return RUNTIME_MODE_RANK[requested] > RUNTIME_MODE_RANK[maxRuntimeMode]
    ? maxRuntimeMode
    : requested;
}

const APPROVAL_OPTIONS: ReadonlyArray<ProviderApprovalOption> = [
  { decision: "accept", label: "Allow once" },
  { decision: "acceptForSession", label: "Allow for session" },
  { decision: "decline", label: "Decline" },
];

interface PendingApproval {
  readonly requestId: RuntimeRequestId;
  readonly approvalKey: string;
  readonly runtimeRequest: OrchestrationV2RuntimeRequest;
  readonly node: OrchestrationV2ExecutionNode;
  readonly turnItem: OrchestrationV2TurnItem;
  readonly deferred: Deferred.Deferred<SubjectAgentPermissionDecision>;
}

export interface SubjectAgentApprovalController {
  readonly createGate: (input: {
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly rootNodeId: NodeId;
    readonly providerThreadId: ProviderThreadId;
    readonly providerTurnId: ProviderTurnId;
    readonly runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy;
    readonly allocateOrdinal: () => number;
  }) => SubjectAgentPermissionGate;
  readonly respond: (
    input: ProviderAdapter.ProviderAdapterV2RuntimeRequestResponseInput,
  ) => Effect.Effect<boolean>;
  readonly cancelAll: (resolvedAt: DateTime.Utc) => Effect.Effect<void>;
  readonly pendingIds: () => ReadonlyArray<RuntimeRequestId>;
}

export const makeSubjectAgentApprovalController = Effect.fn("SubjectAgentApprovalController.make")(
  function* (input: {
    readonly driver: ProviderDriverKind;
    readonly providerSessionId: ProviderSessionId;
    readonly emitEvent: (event: ProviderAdapter.ProviderAdapterV2Event) => Effect.Effect<void>;
  }): Effect.fn.Return<SubjectAgentApprovalController, never, IdAllocator.IdAllocatorV2> {
    const idAllocator = yield* IdAllocator.IdAllocatorV2;
    const sessionApprovals = new Set<string>();
    const pendingApprovals = new Map<string, PendingApproval>();

    const settlePending = Effect.fnUntraced(function* (
      pending: PendingApproval,
      status: "resolved" | "cancelled",
      decision: ProviderApprovalDecision | undefined,
      feedback: string | undefined,
      resolvedAt: DateTime.Utc,
      resolution: SubjectAgentPermissionDecision,
    ) {
      pendingApprovals.delete(String(pending.requestId));
      const itemStatus = status === "cancelled" ? "cancelled" : "completed";
      yield* input.emitEvent({
        type: "runtime_request.updated",
        driver: input.driver,
        threadId: pending.node.threadId,
        runtimeRequest: {
          ...pending.runtimeRequest,
          status,
          resolvedAt,
          ...(decision === undefined ? {} : { decision }),
          ...(feedback === undefined ? {} : { feedback }),
        },
      });
      yield* input.emitEvent({
        type: "node.updated",
        driver: input.driver,
        node: {
          ...pending.node,
          status: itemStatus,
          completedAt: resolvedAt,
        },
      });
      yield* input.emitEvent({
        type: "turn_item.updated",
        driver: input.driver,
        turnItem: {
          ...pending.turnItem,
          status: itemStatus,
          completedAt: resolvedAt,
          updatedAt: resolvedAt,
        },
      });
      yield* Deferred.succeed(pending.deferred, resolution);
    });

    return {
      createGate: (gateInput) => {
        const effectiveMode = clampRuntimeMode(
          gateInput.runtimePolicy.runtimeMode,
          gateInput.runtimePolicy.maxRuntimeMode,
        );
        const isPlanMode = gateInput.runtimePolicy.interactionMode === "plan";

        return {
          authorize: Effect.fn("SubjectAgentPermissionGate.authorize")(function* (
            check: SubjectAgentApprovalCheckInput,
          ) {
            if (isPlanMode) {
              if (
                check.category === "read" ||
                check.category === "plan" ||
                check.category === "subagent"
              ) {
                return { allowed: true } as const;
              }
              return {
                allowed: false as const,
                reason: `Tool "${check.toolName}" is blocked in Plan mode. Only read-only tools and submit_plan are allowed in Plan mode.`,
              };
            }

            if (
              check.category === "read" ||
              check.category === "plan" ||
              check.category === "subagent"
            ) {
              return { allowed: true } as const;
            }

            if (effectiveMode === "full-access" || effectiveMode === "auto") {
              return { allowed: true } as const;
            }

            if (effectiveMode === "auto-accept-edits" && check.category === "write") {
              return { allowed: true } as const;
            }

            if (sessionApprovals.has(check.approvalKey)) {
              return { allowed: true } as const;
            }

            const createdAt = yield* DateTime.now;
            const requestId = yield* idAllocator.allocate
              .runtimeRequest({
                driver: input.driver,
                providerTurnId: gateInput.providerTurnId,
                nativeRequestId: `${gateInput.providerTurnId}:${check.approvalKey}:${gateInput.allocateOrdinal()}`,
              })
              .pipe(Effect.orDie);
            const nodeId = idAllocator.derive.approvalNode({ requestId });
            const turnItemId = idAllocator.derive.approvalTurnItem({ requestId });
            const nativeRef = {
              driver: input.driver,
              nativeId: String(requestId),
              strength: "strong" as const,
            };

            const runtimeRequest: OrchestrationV2RuntimeRequest = {
              id: requestId,
              nodeId,
              providerTurnId: gateInput.providerTurnId,
              nativeRequestRef: nativeRef,
              kind: check.requestKind,
              status: "pending",
              responseCapability: {
                type: "live",
                providerSessionId: input.providerSessionId,
                supportsFeedback: true,
              },
              createdAt,
              resolvedAt: null,
            };

            const node: OrchestrationV2ExecutionNode = {
              id: nodeId,
              threadId: gateInput.threadId,
              runId: gateInput.runId,
              parentNodeId: gateInput.rootNodeId,
              rootNodeId: gateInput.rootNodeId,
              kind: "approval_request",
              status: "waiting",
              countsForRun: false,
              providerThreadId: gateInput.providerThreadId,
              providerTurnId: gateInput.providerTurnId,
              nativeItemRef: nativeRef,
              runtimeRequestId: requestId,
              checkpointScopeId: null,
              startedAt: createdAt,
              completedAt: null,
            };

            const turnItem: OrchestrationV2TurnItem = {
              id: turnItemId,
              threadId: gateInput.threadId,
              runId: gateInput.runId,
              nodeId,
              providerThreadId: gateInput.providerThreadId,
              providerTurnId: gateInput.providerTurnId,
              nativeItemRef: nativeRef,
              parentItemId: null,
              ordinal: gateInput.allocateOrdinal(),
              status: "waiting",
              title: check.title,
              startedAt: createdAt,
              completedAt: null,
              updatedAt: createdAt,
              type: "approval_request",
              requestId,
              requestKind: check.requestKind,
              prompt: check.prompt,
              options: [...APPROVAL_OPTIONS],
            };

            const deferred = yield* Deferred.make<SubjectAgentPermissionDecision>();
            const pending: PendingApproval = {
              requestId,
              approvalKey: check.approvalKey,
              runtimeRequest,
              node,
              turnItem,
              deferred,
            };
            pendingApprovals.set(String(requestId), pending);

            yield* input.emitEvent({
              type: "runtime_request.updated",
              driver: input.driver,
              threadId: gateInput.threadId,
              runtimeRequest,
            });
            yield* input.emitEvent({
              type: "node.updated",
              driver: input.driver,
              node,
            });
            yield* input.emitEvent({
              type: "turn_item.updated",
              driver: input.driver,
              turnItem,
            });

            return yield* Deferred.await(deferred);
          }),
        };
      },

      respond: Effect.fn("SubjectAgentApprovalController.respond")(function* (responseInput) {
        const pending = pendingApprovals.get(String(responseInput.requestId));
        if (pending === undefined) return false;

        const resolvedAt = yield* DateTime.now;
        const decision = responseInput.decision ?? "decline";
        const feedback = responseInput.feedback?.trim();
        const accepted =
          decision === "accept" || decision === "acceptForSession" || decision === "acceptAlways";
        if (decision === "acceptForSession" || decision === "acceptAlways") {
          sessionApprovals.add(pending.approvalKey);
        }

        const status = decision === "cancel" ? "cancelled" : "resolved";
        const resolution: SubjectAgentPermissionDecision = accepted
          ? { allowed: true }
          : {
              allowed: false,
              reason:
                feedback && feedback.length > 0
                  ? `Action declined by user: ${feedback}`
                  : "Action declined by user.",
            };

        yield* settlePending(pending, status, decision, feedback, resolvedAt, resolution);
        return true;
      }),

      cancelAll: Effect.fn("SubjectAgentApprovalController.cancelAll")(function* (resolvedAt) {
        const pending = Array.from(pendingApprovals.values());
        for (const entry of pending) {
          yield* settlePending(entry, "cancelled", "cancel", undefined, resolvedAt, {
            allowed: false,
            reason: "Turn interrupted before approval was granted.",
          });
        }
      }),

      pendingIds: () => Array.from(pendingApprovals.values(), (entry) => entry.requestId),
    };
  },
);
