import * as Schema from "effect/Schema";
import { IsoDateTime, NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const SwarmWaveId = Schema.Literals(["W1", "W2", "W3"]);
export type SwarmWaveId = typeof SwarmWaveId.Type;

export const SwarmWorkerRole = Schema.Literals([
  "coordinator",
  "research",
  "implementation",
  "review",
  "audit",
  "design",
  "test",
  "monitor",
  "general",
]);
export type SwarmWorkerRole = typeof SwarmWorkerRole.Type;

export const SwarmModelTier = Schema.Literals(["local", "tier-1", "tier-2", "tier-3", "tier-4"]);
export type SwarmModelTier = typeof SwarmModelTier.Type;

export const SwarmWorkerState = Schema.Literals([
  "idle",
  "queued",
  "starting",
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
]);
export type SwarmWorkerState = typeof SwarmWorkerState.Type;

export const SwarmReviewVerdict = Schema.Literals(["UNBROKEN", "REJECT", "BLOCKED"]);
export type SwarmReviewVerdict = typeof SwarmReviewVerdict.Type;

export const SwarmVerdictDecision = Schema.Literals([
  "approve",
  "reject",
  "request_changes",
  "UNBROKEN",
  "REJECT",
  "BLOCKED",
]);
export type SwarmVerdictDecision = typeof SwarmVerdictDecision.Type;

export const SwarmWorkerAssignment = Schema.Struct({
  swarmSessionId: TrimmedNonEmptyString,
  workerId: TrimmedNonEmptyString,
  commandId: Schema.optional(TrimmedNonEmptyString),
  name: Schema.optional(TrimmedNonEmptyString),
  role: Schema.optional(SwarmWorkerRole),
  wave: Schema.optional(Schema.String),
  modelTier: Schema.optional(Schema.String),
  brief: Schema.optional(Schema.String),
  ownerFiles: Schema.optional(Schema.Array(Schema.String)),
  state: Schema.optional(SwarmWorkerState),
  remoteEnvironmentId: Schema.optional(TrimmedNonEmptyString),
  remoteThreadId: Schema.optional(TrimmedNonEmptyString),
  assignedAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type SwarmWorkerAssignment = typeof SwarmWorkerAssignment.Type;

export const SwarmVerdictRecord = Schema.Struct({
  workerId: TrimmedNonEmptyString,
  round: NonNegativeInt,
  verdict: SwarmVerdictDecision,
  reviewerId: TrimmedNonEmptyString,
  timestamp: IsoDateTime,
  reasoning: Schema.optional(Schema.String),
  wave: Schema.optional(Schema.String),
  modelTier: Schema.optional(Schema.String),
});
export type SwarmVerdictRecord = typeof SwarmVerdictRecord.Type;

export const SwarmScopeViolationType = Schema.Literals(["outside_owner_files"]);
export type SwarmScopeViolationType = typeof SwarmScopeViolationType.Type;

export const SwarmScopeViolation = Schema.Struct({
  workerId: TrimmedNonEmptyString,
  filePath: TrimmedNonEmptyString,
  ownerFiles: Schema.Array(Schema.String),
  violationType: SwarmScopeViolationType,
  detectedAt: IsoDateTime,
  guardRunId: TrimmedNonEmptyString,
  swarmSessionId: Schema.optional(TrimmedNonEmptyString),
  wave: Schema.optional(Schema.String),
});
export type SwarmScopeViolation = typeof SwarmScopeViolation.Type;

export const SwarmViewMode = Schema.Literals(["swimlanes", "radar", "feed"]);
export type SwarmViewMode = typeof SwarmViewMode.Type;

export const SwarmWorkerCard = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  wave: SwarmWaveId,
  role: SwarmWorkerRole,
  modelTier: SwarmModelTier,
  state: SwarmWorkerState,
  ownerFiles: Schema.Array(Schema.String),
  reviewStatus: Schema.NullOr(SwarmReviewVerdict),
  reviewRounds: NonNegativeInt,
  brief: Schema.String,
  assignedAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type SwarmWorkerCard = typeof SwarmWorkerCard.Type;

export const SwarmWaveSwimlane = Schema.Struct({
  wave: SwarmWaveId,
  title: Schema.String,
  workers: Schema.Array(SwarmWorkerCard),
});
export type SwarmWaveSwimlane = typeof SwarmWaveSwimlane.Type;

export const SwarmOffloadTelemetry = Schema.Struct({
  groupLatencyMs: Schema.Number,
  neverStuckLatencyMs: Schema.Number,
  localRouterDiscoveries: NonNegativeInt,
  offloadRatioPercent: Schema.Number,
  tokenSavingsEstimate: NonNegativeInt,
  routerHealth: Schema.Literals(["healthy", "degraded", "down"]),
  lastUpdated: IsoDateTime,
});
export type SwarmOffloadTelemetry = typeof SwarmOffloadTelemetry.Type;

export const SwarmScopeNode = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  workerId: Schema.String,
  type: Schema.Literals(["file", "directory"]),
  violations: Schema.Boolean,
  dependencies: Schema.Array(Schema.String),
});
export type SwarmScopeNode = typeof SwarmScopeNode.Type;

export const SwarmScopeRadarData = Schema.Struct({
  nodes: Schema.Array(SwarmScopeNode),
  violations: Schema.Array(Schema.String),
});
export type SwarmScopeRadarData = typeof SwarmScopeRadarData.Type;

export const SwarmTelegraphicEntry = Schema.Struct({
  seq: NonNegativeInt,
  agent: Schema.String,
  status: SwarmWorkerState,
  delta: Schema.String,
  timestamp: IsoDateTime,
  fullDiff: Schema.optional(Schema.String),
  testOutput: Schema.optional(Schema.String),
  attackVectors: Schema.optional(Schema.Array(Schema.String)),
});
export type SwarmTelegraphicEntry = typeof SwarmTelegraphicEntry.Type;

export const SwarmGetStateInput = Schema.Struct({});
export type SwarmGetStateInput = typeof SwarmGetStateInput.Type;

export const SwarmGetStateResult = Schema.Struct({
  swimlanes: Schema.Array(SwarmWaveSwimlane),
  telemetry: SwarmOffloadTelemetry,
  scopeRadar: SwarmScopeRadarData,
  telegraphicEntries: Schema.Array(SwarmTelegraphicEntry),
  assignments: Schema.optional(Schema.Array(SwarmWorkerAssignment)),
  verdicts: Schema.optional(Schema.Array(SwarmVerdictRecord)),
  violations: Schema.optional(Schema.Array(SwarmScopeViolation)),
});
export type SwarmGetStateResult = typeof SwarmGetStateResult.Type;

export const SwarmReorderWorkerInput = Schema.Struct({
  workerId: TrimmedNonEmptyString,
  targetWave: SwarmWaveId,
  targetIndex: NonNegativeInt,
});
export type SwarmReorderWorkerInput = typeof SwarmReorderWorkerInput.Type;

export const SwarmReorderWorkerResult = SwarmGetStateResult;
export type SwarmReorderWorkerResult = typeof SwarmReorderWorkerResult.Type;
