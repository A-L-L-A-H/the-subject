import * as Schema from "effect/Schema";

import { IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const WorldId = Schema.Literals([
  "moonwitness",
  "arsy",
  "human-pen",
  "sidra",
  "rocksoul-dx",
  "crayon",
  "sin-can",
  "mythos",
  "angel-with-shotgun",
]);
export type WorldId = typeof WorldId.Type;

export const ALL_WORLD_IDS: ReadonlyArray<WorldId> = WorldId.literals;

export const WorldCapability = Schema.Literals([
  "knowledge-explorer",
  "technology-center",
  "scriptorium",
  "knowledge-graph",
  "creative-workbench",
  "canon-explorer",
  "society-and-justice",
  "intent-routing",
  "universal-task-planning",
  "approval-gate",
]);
export type WorldCapability = typeof WorldCapability.Type;

export const WorldCategory = Schema.Literals([
  "knowledge",
  "technology",
  "scripture",
  "wisdom",
  "creative",
  "canon",
  "society",
]);
export type WorldCategory = typeof WorldCategory.Type;

export const WorldHomeSectionId = Schema.Literals([
  "knowledge-explorer",
  "technology-center",
  "scriptorium",
  "knowledge-graph",
  "creative-workbench",
  "canon-explorer",
  "society-and-justice",
]);
export type WorldHomeSectionId = typeof WorldHomeSectionId.Type;

export const WorldHomeSection = Schema.Struct({
  id: WorldHomeSectionId,
  label: TrimmedNonEmptyString,
  description: TrimmedNonEmptyString,
  capabilities: Schema.Array(WorldCapability),
});
export type WorldHomeSection = typeof WorldHomeSection.Type;

export const CanonExplorerConfig = Schema.Struct({
  defaultWorld: Schema.Literals(["crayon", "sin-can", "mythos"]),
  availableWorlds: Schema.NonEmptyArray(
    Schema.Literals(["crayon", "sin-can", "mythos"]),
  ),
  defaultLens: Schema.Literals(["textual", "historical", "doctrinal", "comparative"]),
  enableCrossWorldComparison: Schema.Boolean,
  maxPinnedSources: Schema.Number.pipe(Schema.int(), Schema.between(1, 100)),
});
export type CanonExplorerConfig = typeof CanonExplorerConfig.Type;

export const WorldDefinition = Schema.Struct({
  id: WorldId,
  name: TrimmedNonEmptyString,
  description: TrimmedNonEmptyString,
  category: WorldCategory,
  capabilities: Schema.NonEmptyArray(WorldCapability),
  homeSections: Schema.NonEmptyArray(WorldHomeSection),
  canonExplorer: Schema.optional(CanonExplorerConfig),
  requiresApprovalByDefault: Schema.Boolean,
});
export type WorldDefinition = typeof WorldDefinition.Type;

export const WorldHomeModel = Schema.Struct({
  world: WorldId,
  sections: Schema.NonEmptyArray(WorldHomeSection),
  canonExplorer: Schema.optional(CanonExplorerConfig),
});
export type WorldHomeModel = typeof WorldHomeModel.Type;

export const IntentRouteInput = Schema.Struct({
  utterance: TrimmedNonEmptyString,
  preferredWorld: Schema.optional(WorldId),
  maxCandidates: Schema.optional(Schema.Number.pipe(Schema.int(), Schema.between(1, 10))),
});
export type IntentRouteInput = typeof IntentRouteInput.Type;

export const IntentRouteResult = Schema.Struct({
  utterance: TrimmedNonEmptyString,
  targetWorld: WorldId,
  confidence: Schema.Number.pipe(Schema.between(0, 1)),
  rationale: TrimmedNonEmptyString,
  candidateWorlds: Schema.Array(WorldId),
  routedAt: IsoDateTime,
});
export type IntentRouteResult = typeof IntentRouteResult.Type;

export const UniversalTaskStepKind = Schema.Literals([
  "inspect",
  "retrieve",
  "analyze",
  "synthesize",
  "create",
  "review",
  "approve",
  "commit",
]);
export type UniversalTaskStepKind = typeof UniversalTaskStepKind.Type;

export const UniversalApprovalAction = Schema.Struct({
  id: TrimmedNonEmptyString,
  label: TrimmedNonEmptyString,
  kind: Schema.Literal("approve"),
  description: TrimmedNonEmptyString,
  required: Schema.Literal(true),
});
export type UniversalApprovalAction = typeof UniversalApprovalAction.Type;

export const UniversalTaskPlanStep = Schema.Struct({
  id: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
  description: TrimmedNonEmptyString,
  kind: UniversalTaskStepKind,
  world: WorldId,
  involvedWorlds: Schema.NonEmptyArray(WorldId),
  requiresApproval: Schema.Boolean,
  approvalAction: Schema.optional(UniversalApprovalAction),
  dependsOn: Schema.Array(TrimmedNonEmptyString),
  order: Schema.Number.pipe(Schema.int(), Schema.positive()),
});
export type UniversalTaskPlanStep = typeof UniversalTaskPlanStep.Type;

export const UniversalTaskPlan = Schema.Struct({
  id: TrimmedNonEmptyString,
  goal: TrimmedNonEmptyString,
  steps: Schema.NonEmptyArray(UniversalTaskPlanStep),
  involvedWorlds: Schema.NonEmptyArray(WorldId),
  requiresApproval: Schema.Boolean,
  approvalAction: Schema.optional(UniversalApprovalAction),
  createdAt: IsoDateTime,
});
export type UniversalTaskPlan = typeof UniversalTaskPlan.Type;

export const approvalActionForStep = (
  stepId: string,
  reason: string,
): UniversalApprovalAction => ({
  id: `approve:${stepId}`,
  label: `Approve ${stepId}`,
  kind: "approve",
  description: reason,
  required: true,
});
