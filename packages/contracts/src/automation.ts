import * as Schema from "effect/Schema";
import { IsoDateTime, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import {
  CircuitBreakerScopeKind,
  CircuitBreakerState,
  PolicyEvaluationResult,
  PolicyToolKind,
} from "./governance.ts";

export const AutomationTriggerKind = Schema.Literals(["schedule", "workflow", "webhook", "manual"]);
export type AutomationTriggerKind = typeof AutomationTriggerKind.Type;

export const AutomationRunStatus = Schema.Literals([
  "queued",
  "running",
  "blocked_policy",
  "blocked_breaker",
  "completed",
  "failed",
]);
export type AutomationRunStatus = typeof AutomationRunStatus.Type;

export const AutomationRoutingLocality = Schema.Literals(["local", "remote", "hybrid"]);
export type AutomationRoutingLocality = typeof AutomationRoutingLocality.Type;

export const AutomationRoutingMode = Schema.Literals([
  "local-first",
  "local-only",
  "hybrid",
  "remote-first",
  "remote-only",
  "airgapped",
]);
export type AutomationRoutingMode = typeof AutomationRoutingMode.Type;

export const AutomationTurnKind = Schema.Literals(["primary", "auxiliary"]);
export type AutomationTurnKind = typeof AutomationTurnKind.Type;

export const AutomationRuntimeHealthStatus = Schema.Struct({
  healthy: Schema.Boolean,
  latencyMs: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))),
});
export type AutomationRuntimeHealthStatus = typeof AutomationRuntimeHealthStatus.Type;

export const AutomationRoutingPolicy = Schema.Struct({
  preferLocal: Schema.Boolean,
  locality: AutomationRoutingLocality,
  fallbackOrder: Schema.Array(TrimmedNonEmptyString),
  maxLatencyMs: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))),
  airgapped: Schema.optionalKey(Schema.Boolean),
  routingMode: Schema.optionalKey(AutomationRoutingMode),
  runtimeHealth: Schema.optionalKey(
    Schema.Record(TrimmedNonEmptyString, AutomationRuntimeHealthStatus),
  ),
  turnKind: Schema.optionalKey(AutomationTurnKind),
});
export type AutomationRoutingPolicy = typeof AutomationRoutingPolicy.Type;

export const AutomationRoutingDecision = Schema.Struct({
  runtimeId: TrimmedNonEmptyString,
  locality: AutomationRoutingLocality,
  reason: TrimmedNonEmptyString,
  airgapped: Schema.optionalKey(Schema.Boolean),
  fallbackUsed: Schema.optionalKey(Schema.Boolean),
  latencyMs: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))),
});
export type AutomationRoutingDecision = typeof AutomationRoutingDecision.Type;

export const AutomationDispatchInput = Schema.Struct({
  scheduleId: Schema.optionalKey(TrimmedNonEmptyString),
  workflowId: Schema.optionalKey(TrimmedNonEmptyString),
  idempotencyKey: TrimmedNonEmptyString,
  triggerKind: AutomationTriggerKind,
  actorId: TrimmedNonEmptyString,
  threadId: Schema.optionalKey(TrimmedNonEmptyString),
  toolKind: PolicyToolKind,
  target: TrimmedNonEmptyString,
  workspaceRoot: Schema.optionalKey(TrimmedNonEmptyString),
  repoPolicyPath: Schema.optionalKey(TrimmedNonEmptyString),
  sessionGrants: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  breakerScopeKind: Schema.optionalKey(CircuitBreakerScopeKind),
  breakerScopeId: Schema.optionalKey(TrimmedNonEmptyString),
  routingPolicy: AutomationRoutingPolicy,
});
export type AutomationDispatchInput = typeof AutomationDispatchInput.Type;

export const AutomationRunRecord = Schema.Struct({
  runId: TrimmedNonEmptyString,
  scheduleId: Schema.NullOr(TrimmedNonEmptyString),
  workflowId: Schema.NullOr(TrimmedNonEmptyString),
  idempotencyKey: TrimmedNonEmptyString,
  triggerKind: AutomationTriggerKind,
  status: AutomationRunStatus,
  actorId: TrimmedNonEmptyString,
  threadId: Schema.NullOr(TrimmedNonEmptyString),
  toolKind: PolicyToolKind,
  target: TrimmedNonEmptyString,
  routingPolicy: AutomationRoutingPolicy,
  routingDecision: Schema.NullOr(AutomationRoutingDecision),
  policyDecision: Schema.NullOr(PolicyEvaluationResult),
  breakerState: Schema.NullOr(CircuitBreakerState),
  errorMessage: Schema.NullOr(Schema.String),
  attemptCount: PositiveInt,
  createdAtIso: IsoDateTime,
  updatedAtIso: IsoDateTime,
  completedAtIso: Schema.NullOr(IsoDateTime),
});
export type AutomationRunRecord = typeof AutomationRunRecord.Type;

export const AutomationDispatchResult = Schema.Struct({
  runId: TrimmedNonEmptyString,
  deduplicated: Schema.Boolean,
  status: AutomationRunStatus,
  routingDecision: Schema.NullOr(AutomationRoutingDecision),
  policyDecision: Schema.NullOr(PolicyEvaluationResult),
  breakerState: Schema.NullOr(CircuitBreakerState),
  run: AutomationRunRecord,
});
export type AutomationDispatchResult = typeof AutomationDispatchResult.Type;
