import * as Schema from "effect/Schema";
import { NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const WORKTREE_PORT_MIN = 31000 as const;
export const WORKTREE_PORT_MAX = 49000 as const;
export const AUDIT_QUERY_MAX_LIMIT = 200 as const;

export const PolicyToolKind = Schema.Literals(["shell", "fs_write", "fs_read", "mcp", "git_push"]);
export type PolicyToolKind = typeof PolicyToolKind.Type;

export const PolicyRiskTier = Schema.Literals(["low", "medium", "high", "critical"]);
export type PolicyRiskTier = typeof PolicyRiskTier.Type;

export const PolicyDecision = Schema.Literals(["allow", "deny", "escalate"]);
export type PolicyDecision = typeof PolicyDecision.Type;

export const RepoPolicyRule = Schema.Struct({
  id: TrimmedNonEmptyString,
  toolKind: PolicyToolKind,
  pattern: TrimmedNonEmptyString,
  decision: PolicyDecision,
  riskTier: Schema.optionalKey(PolicyRiskTier),
  reason: Schema.optionalKey(TrimmedNonEmptyString),
});
export type RepoPolicyRule = typeof RepoPolicyRule.Type;

export const RepoPolicyDocument = Schema.Struct({
  version: Schema.Literal(1),
  rules: Schema.Array(RepoPolicyRule),
});
export type RepoPolicyDocument = typeof RepoPolicyDocument.Type;

export const PolicyEvaluationInput = Schema.Struct({
  threadId: Schema.optionalKey(TrimmedNonEmptyString),
  actorId: TrimmedNonEmptyString,
  toolKind: PolicyToolKind,
  target: TrimmedNonEmptyString,
  workspaceRoot: Schema.optionalKey(TrimmedNonEmptyString),
  repoPolicyPath: Schema.optionalKey(TrimmedNonEmptyString),
  sessionGrants: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
});
export type PolicyEvaluationInput = typeof PolicyEvaluationInput.Type;

export const PolicyEvaluationResult = Schema.Struct({
  decision: PolicyDecision,
  riskTier: PolicyRiskTier,
  matchedRule: TrimmedNonEmptyString,
  reason: TrimmedNonEmptyString,
});
export type PolicyEvaluationResult = typeof PolicyEvaluationResult.Type;

export const AuditChainEntry = Schema.Struct({
  seq: PositiveInt,
  timestampIso: TrimmedNonEmptyString,
  actorId: TrimmedNonEmptyString,
  threadId: Schema.NullOr(TrimmedNonEmptyString),
  toolKind: TrimmedNonEmptyString,
  decision: PolicyDecision,
  riskTier: PolicyRiskTier,
  redactedTarget: TrimmedNonEmptyString,
  prevSha256: TrimmedNonEmptyString,
  entrySha256: TrimmedNonEmptyString,
});
export type AuditChainEntry = typeof AuditChainEntry.Type;

export const AuditQueryLimit = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: AUDIT_QUERY_MAX_LIMIT }),
);

export const AuditQueryInput = Schema.Struct({
  limit: Schema.optionalKey(AuditQueryLimit),
  offset: Schema.optionalKey(NonNegativeInt),
  threadId: Schema.optionalKey(TrimmedNonEmptyString),
  decision: Schema.optionalKey(PolicyDecision),
  riskTier: Schema.optionalKey(PolicyRiskTier),
});
export type AuditQueryInput = typeof AuditQueryInput.Type;

export const AuditQueryResult = Schema.Struct({
  entries: Schema.Array(AuditChainEntry),
  total: NonNegativeInt,
});
export type AuditQueryResult = typeof AuditQueryResult.Type;

export const AuditVerifyResult = Schema.Struct({
  valid: Schema.Boolean,
  checkedCount: NonNegativeInt,
  brokenAtSeq: Schema.NullOr(PositiveInt),
  reason: Schema.NullOr(TrimmedNonEmptyString),
});
export type AuditVerifyResult = typeof AuditVerifyResult.Type;

export const CircuitBreakerScopeKind = Schema.Literals(["thread", "workflow"]);
export type CircuitBreakerScopeKind = typeof CircuitBreakerScopeKind.Type;

export const CircuitBreakerState = Schema.Literals([
  "CLOSED",
  "WARNING_80PCT",
  "DEGRADED_LOCAL",
  "TRIPPED_PAUSED",
]);
export type CircuitBreakerState = typeof CircuitBreakerState.Type;

export const CircuitBreakerOnTripAction = Schema.Literals(["pause", "downgrade_local"]);
export type CircuitBreakerOnTripAction = typeof CircuitBreakerOnTripAction.Type;

export const CircuitBreakerPolicyInput = Schema.Struct({
  scopeKind: CircuitBreakerScopeKind,
  scopeId: TrimmedNonEmptyString,
  maxTurns: PositiveInt,
  maxEstimatedUsd: Schema.Number.check(Schema.isGreaterThan(0)),
  maxIdenticalFailures: Schema.Int.check(Schema.isGreaterThanOrEqualTo(2)),
  onTripAction: CircuitBreakerOnTripAction,
});
export type CircuitBreakerPolicyInput = typeof CircuitBreakerPolicyInput.Type;

export const CircuitBreakerPolicy = Schema.Struct({
  policyId: TrimmedNonEmptyString,
  scopeKind: CircuitBreakerScopeKind,
  scopeId: TrimmedNonEmptyString,
  maxTurns: PositiveInt,
  maxEstimatedUsd: Schema.Number.check(Schema.isGreaterThan(0)),
  maxIdenticalFailures: Schema.Int.check(Schema.isGreaterThanOrEqualTo(2)),
  onTripAction: CircuitBreakerOnTripAction,
  updatedAt: TrimmedNonEmptyString,
});
export type CircuitBreakerPolicy = typeof CircuitBreakerPolicy.Type;

export const CircuitBreakerUsageSample = Schema.Struct({
  scopeKind: CircuitBreakerScopeKind,
  scopeId: TrimmedNonEmptyString,
  threadId: TrimmedNonEmptyString,
  estimatedUsd: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThanOrEqualTo(0))),
  promptChars: Schema.optionalKey(NonNegativeInt),
  completionChars: Schema.optionalKey(NonNegativeInt),
  toolSignature: Schema.optionalKey(TrimmedNonEmptyString),
  failureCode: Schema.optionalKey(TrimmedNonEmptyString),
  hasHealthyLocalRuntime: Schema.optionalKey(Schema.Boolean),
});
export type CircuitBreakerUsageSample = typeof CircuitBreakerUsageSample.Type;

export const CircuitBreakerEvent = Schema.Struct({
  eventId: TrimmedNonEmptyString,
  policyId: TrimmedNonEmptyString,
  threadId: TrimmedNonEmptyString,
  prevState: CircuitBreakerState,
  nextState: CircuitBreakerState,
  reason: TrimmedNonEmptyString,
  actorId: TrimmedNonEmptyString,
  createdAt: TrimmedNonEmptyString,
});
export type CircuitBreakerEvent = typeof CircuitBreakerEvent.Type;

export const CircuitBreakerEvaluationResult = Schema.Struct({
  state: CircuitBreakerState,
  turnsUsed: NonNegativeInt,
  estimatedUsdUsed: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
  identicalFailureStreak: NonNegativeInt,
  warningTriggered: Schema.Boolean,
  tripped: Schema.Boolean,
  reason: Schema.NullOr(TrimmedNonEmptyString),
});
export type CircuitBreakerEvaluationResult = typeof CircuitBreakerEvaluationResult.Type;

export const CircuitBreakerActorType = Schema.Literals(["user", "agent", "workflow"]);
export type CircuitBreakerActorType = typeof CircuitBreakerActorType.Type;

export const CircuitBreakerResetInput = Schema.Struct({
  scopeKind: CircuitBreakerScopeKind,
  scopeId: TrimmedNonEmptyString,
  threadId: TrimmedNonEmptyString,
  actorId: TrimmedNonEmptyString,
  actorType: CircuitBreakerActorType,
  reason: Schema.optionalKey(TrimmedNonEmptyString),
});
export type CircuitBreakerResetInput = typeof CircuitBreakerResetInput.Type;

export const WorktreeLeaseStatus = Schema.Literals(["active", "released", "orphaned"]);
export type WorktreeLeaseStatus = typeof WorktreeLeaseStatus.Type;

export const WorktreePortBase = Schema.Int.check(
  Schema.isBetween({ minimum: WORKTREE_PORT_MIN, maximum: WORKTREE_PORT_MAX }),
);

export const WorktreePortCount = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 16 }));

export const WorktreeRuntimeLease = Schema.Struct({
  worktreeId: TrimmedNonEmptyString,
  threadId: TrimmedNonEmptyString,
  portBase: WorktreePortBase,
  portCount: WorktreePortCount,
  envHash: TrimmedNonEmptyString,
  pidManifestJson: Schema.String,
  status: WorktreeLeaseStatus,
  createdAt: TrimmedNonEmptyString,
  updatedAt: TrimmedNonEmptyString,
});
export type WorktreeRuntimeLease = typeof WorktreeRuntimeLease.Type;

export const WorktreeProvisionInput = Schema.Struct({
  worktreeId: TrimmedNonEmptyString,
  threadId: TrimmedNonEmptyString,
  worktreePath: TrimmedNonEmptyString,
  portCount: Schema.optionalKey(WorktreePortCount),
  envTemplatePath: Schema.optionalKey(TrimmedNonEmptyString),
  pidManifest: Schema.optionalKey(Schema.Array(PositiveInt)),
});
export type WorktreeProvisionInput = typeof WorktreeProvisionInput.Type;
