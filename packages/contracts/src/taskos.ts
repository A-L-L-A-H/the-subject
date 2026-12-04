import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { IsoDateTime, NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

const Uuid = Schema.String.check(Schema.isUUID());
const JsonValue = Schema.Json;

/**
 * TaskOS Wave identifiers - three waves W1, W2, W3
 */
export const TaskOsWaveId = Schema.Literals(["W1", "W2", "W3"]);
export type TaskOsWaveId = typeof TaskOsWaveId.Type;

/**
 * TaskOS Task status enum
 */
export const TaskOsTaskStatus = Schema.Literals([
  "pending",
  "claimed",
  "in_progress",
  "verifying",
  "completed",
  "failed",
  "cancelled",
]);
export type TaskOsTaskStatus = typeof TaskOsTaskStatus.Type;

/**
 * TaskOS Lease status enum
 */
export const TaskOsLeaseStatus = Schema.Literals(["active", "expired", "released", "renewed"]);
export type TaskOsLeaseStatus = typeof TaskOsLeaseStatus.Type;

/**
 * Proof verification step (14 steps total)
 */
export const ProofStepId = Schema.Literals([
  "step_01_spec_alignment",
  "step_02_contracts_valid",
  "step_03_types_compile",
  "step_04_unit_tests_pass",
  "step_05_integration_tests_pass",
  "step_06_lint_clean",
  "step_07_security_scan_pass",
  "step_08_performance_baseline",
  "step_09_docs_updated",
  "step_10_migration_valid",
  "step_11_rollback_tested",
  "step_12_canary_deployed",
  "step_13_smoke_tests_pass",
  "step_14_signoff_recorded",
]);
export type ProofStepId = typeof ProofStepId.Type;

export const ProofStepResult = Schema.Literals(["pass", "fail", "skip", "pending"]);
export type ProofStepResult = typeof ProofStepResult.Type;

/**
 * TaskOS Wave - top-level work container
 */
export const TaskOsWave = Schema.Struct({
  waveId: TaskOsWaveId,
  name: TrimmedNonEmptyString,
  description: Schema.optional(TrimmedNonEmptyString),
  specHash: Schema.String,
  startedAt: IsoDateTime,
  completedAt: Schema.optional(IsoDateTime),
  status: Schema.Literals(["planned", "active", "completed", "archived"]),
  metadata: Schema.Record(Schema.String, JsonValue),
});
export type TaskOsWave = typeof TaskOsWave.Type;

/**
 * TaskOS Task - atomic work unit within a wave
 */
export const TaskOsTask = Schema.Struct({
  taskId: Uuid,
  waveId: TaskOsWaveId,
  ordinal: PositiveInt,
  title: TrimmedNonEmptyString,
  description: Schema.optional(TrimmedNonEmptyString),
  specRef: TrimmedNonEmptyString,
  status: TaskOsTaskStatus,
  assignee: Schema.optional(Uuid),
  dependencies: Schema.Array(Uuid),
  estimatedDurationSec: Schema.optional(NonNegativeInt),
  actualDurationSec: Schema.optional(NonNegativeInt),
  createdAt: IsoDateTime,
  startedAt: Schema.optional(IsoDateTime),
  completedAt: Schema.optional(IsoDateTime),
  metadata: Schema.Record(Schema.String, JsonValue),
});
export type TaskOsTask = typeof TaskOsTask.Type;

/**
 * TaskOS Atomic Lease - agent claims a task for exclusive work
 * ttlSec defaults to 900 (15 minutes)
 */
export const TaskOsLease = Schema.Struct({
  leaseId: Uuid,
  taskId: Uuid,
  agentId: Uuid,
  agentRuntime: TrimmedNonEmptyString,
  sessionId: TrimmedNonEmptyString,
  ttlSec: Schema.Int.check(Schema.isBetween({ minimum: 60, maximum: 3600 })).pipe(
    Schema.withDecodingDefault(Effect.succeed(900)),
  ),
  status: TaskOsLeaseStatus,
  acquiredAt: IsoDateTime,
  expiresAt: IsoDateTime,
  renewedAt: Schema.optional(IsoDateTime),
  releasedAt: Schema.optional(IsoDateTime),
  metadata: Schema.Record(Schema.String, JsonValue),
});
export type TaskOsLease = typeof TaskOsLease.Type;

/**
 * Individual proof verification step record
 */
export const ProofStep = Schema.Struct({
  stepId: ProofStepId,
  ordinal: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 14 })),
  name: TrimmedNonEmptyString,
  description: Schema.optional(TrimmedNonEmptyString),
  result: ProofStepResult,
  evidence: Schema.optional(JsonValue),
  startedAt: Schema.optional(IsoDateTime),
  completedAt: Schema.optional(IsoDateTime),
  error: Schema.optional(TrimmedNonEmptyString),
});
export type ProofStep = typeof ProofStep.Type;

/**
 * 14-step Proof Verification Envelope
 */
export const TaskOsProof = Schema.Struct({
  proofId: Uuid,
  taskId: Uuid,
  waveId: TaskOsWaveId,
  steps: Schema.Array(ProofStep).check(Schema.isBetweenLength(14, 14)),
  overallResult: Schema.Literals(["pass", "fail", "in_progress"]),
  startedAt: IsoDateTime,
  completedAt: Schema.optional(IsoDateTime),
  verifierAgentId: Schema.optional(Uuid),
  metadata: Schema.Record(Schema.String, JsonValue),
});
export type TaskOsProof = typeof TaskOsProof.Type;

/**
 * Episodic Memory - records of agent activity for recall
 */
export const TaskOsEpisode = Schema.Struct({
  episodeId: Uuid,
  waveId: TaskOsWaveId,
  taskId: Schema.optional(Uuid),
  agentId: Uuid,
  agentRuntime: TrimmedNonEmptyString,
  sessionId: TrimmedNonEmptyString,
  kind: Schema.Literals([
    "task_claim",
    "task_start",
    "task_complete",
    "task_fail",
    "lease_acquire",
    "lease_renew",
    "lease_release",
    "proof_step",
    "proof_complete",
    "observation",
    "decision",
    "error",
  ]),
  payload: JsonValue,
  vector: Schema.optional(Schema.Array(Schema.Number)),
  timestamp: IsoDateTime,
  tags: Schema.Array(TrimmedNonEmptyString),
  metadata: Schema.Record(Schema.String, JsonValue),
});
export type TaskOsEpisode = typeof TaskOsEpisode.Type;

/**
 * Knowledge Graph Node
 */
export const TaskOsKgNode = Schema.Struct({
  nodeId: Uuid,
  waveId: TaskOsWaveId,
  type: Schema.Literals([
    "task",
    "wave",
    "agent",
    "spec",
    "proof",
    "episode",
    "concept",
    "artifact",
    "decision",
    "error",
  ]),
  label: TrimmedNonEmptyString,
  properties: Schema.Record(Schema.String, JsonValue),
  embedding: Schema.optional(Schema.Array(Schema.Number)),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TaskOsKgNode = typeof TaskOsKgNode.Type;

/**
 * Knowledge Graph Edge
 */
export const TaskOsKgEdge = Schema.Struct({
  edgeId: Uuid,
  waveId: TaskOsWaveId,
  sourceNodeId: Uuid,
  targetNodeId: Uuid,
  type: Schema.Literals([
    "depends_on",
    "contains",
    "produced_by",
    "verifies",
    "references",
    "causes",
    "related_to",
    "part_of",
    "derived_from",
    "blocks",
  ]),
  properties: Schema.Record(Schema.String, JsonValue),
  weight: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  createdAt: IsoDateTime,
});
export type TaskOsKgEdge = typeof TaskOsKgEdge.Type;

/**
 * Hybrid Recall Query - combines vector similarity + graph traversal + FTS
 */
export const TaskOsRecallQuery = Schema.Struct({
  queryId: Uuid,
  waveId: Schema.optional(TaskOsWaveId),
  textQuery: Schema.optional(TrimmedNonEmptyString),
  vectorQuery: Schema.optional(Schema.Array(Schema.Number)),
  graphSeeds: Schema.optional(Schema.Array(Uuid)),
  filters: Schema.optional(
    Schema.Struct({
      kinds: Schema.optional(Schema.Array(TaskOsEpisode.fields.kind)),
      nodeTypes: Schema.optional(Schema.Array(TaskOsKgNode.fields.type)),
      edgeTypes: Schema.optional(Schema.Array(TaskOsKgEdge.fields.type)),
      agentIds: Schema.optional(Schema.Array(Uuid)),
      timeRange: Schema.optional(
        Schema.Struct({
          start: IsoDateTime,
          end: IsoDateTime,
        }),
      ),
      tags: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
    }),
  ),
  limits: Schema.Struct({
    maxEpisodes: NonNegativeInt.pipe(Schema.withDecodingDefault(Effect.succeed(50))),
    maxNodes: NonNegativeInt.pipe(Schema.withDecodingDefault(Effect.succeed(50))),
    maxEdges: NonNegativeInt.pipe(Schema.withDecodingDefault(Effect.succeed(100))),
    vectorTopK: PositiveInt.pipe(Schema.withDecodingDefault(Effect.succeed(10))),
  }),
  includeVectors: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
});
export type TaskOsRecallQuery = typeof TaskOsRecallQuery.Type;

/**
 * Hybrid Recall Result
 */
export const TaskOsRecallResult = Schema.Struct({
  queryId: Uuid,
  episodes: Schema.Array(TaskOsEpisode),
  nodes: Schema.Array(TaskOsKgNode),
  edges: Schema.Array(TaskOsKgEdge),
  scores: Schema.Record(Schema.String, Schema.Number),
  totalHits: NonNegativeInt,
  tookMs: NonNegativeInt,
});
export type TaskOsRecallResult = typeof TaskOsRecallResult.Type;

/**
 * DAG Frontier - tracks ready-to-execute tasks in dependency graph
 */
export const TaskOsDagFrontier = Schema.Struct({
  waveId: TaskOsWaveId,
  readyTaskIds: Schema.Array(Uuid),
  blockedTaskIds: Schema.Array(Uuid),
  completedTaskIds: Schema.Array(Uuid),
  failedTaskIds: Schema.Array(Uuid),
  updatedAt: IsoDateTime,
  version: PositiveInt,
});
export type TaskOsDagFrontier = typeof TaskOsDagFrontier.Type;

/**
 * Tagged Errors for TaskOS operations
 */
export class TaskOsError extends Schema.TaggedError<TaskOsError>()("TaskOsError", {
  message: TrimmedNonEmptyString,
  cause: Schema.optional(JsonValue),
}) {}

export class TaskOsWaveNotFoundError extends Schema.TaggedError<TaskOsWaveNotFoundError>()(
  "TaskOsWaveNotFoundError",
  {
    waveId: TaskOsWaveId,
  },
) {}

export class TaskOsTaskNotFoundError extends Schema.TaggedError<TaskOsTaskNotFoundError>()(
  "TaskOsTaskNotFoundError",
  {
    taskId: Uuid,
    waveId: TaskOsWaveId,
  },
) {}

export class TaskOsLeaseNotFoundError extends Schema.TaggedError<TaskOsLeaseNotFoundError>()(
  "TaskOsLeaseNotFoundError",
  {
    leaseId: Uuid,
    taskId: Uuid,
  },
) {}

export class TaskOsLeaseExpiredError extends Schema.TaggedError<TaskOsLeaseExpiredError>()(
  "TaskOsLeaseExpiredError",
  {
    leaseId: Uuid,
    taskId: Uuid,
    expiredAt: IsoDateTime,
  },
) {}

export class TaskOsLeaseConflictError extends Schema.TaggedError<TaskOsLeaseConflictError>()(
  "TaskOsLeaseConflictError",
  {
    taskId: Uuid,
    existingLeaseId: Uuid,
    existingAgentId: Uuid,
  },
) {}

export class TaskOsProofNotFoundError extends Schema.TaggedError<TaskOsProofNotFoundError>()(
  "TaskOsProofNotFoundError",
  {
    proofId: Uuid,
    taskId: Uuid,
  },
) {}

export class TaskOsProofVerificationFailedError extends Schema.TaggedError<TaskOsProofVerificationFailedError>()(
  "TaskOsProofVerificationFailedError",
  {
    proofId: Uuid,
    failedStep: ProofStepId,
    reason: TrimmedNonEmptyString,
  },
) {}

export class TaskOsEpisodeNotFoundError extends Schema.TaggedError<TaskOsEpisodeNotFoundError>()(
  "TaskOsEpisodeNotFoundError",
  {
    episodeId: Uuid,
  },
) {}

export class TaskOsKgNodeNotFoundError extends Schema.TaggedError<TaskOsKgNodeNotFoundError>()(
  "TaskOsKgNodeNotFoundError",
  {
    nodeId: Uuid,
  },
) {}

export class TaskOsKgEdgeNotFoundError extends Schema.TaggedError<TaskOsKgEdgeNotFoundError>()(
  "TaskOsKgEdgeNotFoundError",
  {
    edgeId: Uuid,
  },
) {}

export class TaskOsRecallQueryError extends Schema.TaggedError<TaskOsRecallQueryError>()(
  "TaskOsRecallQueryError",
  {
    queryId: Uuid,
    reason: TrimmedNonEmptyString,
  },
) {}

export class TaskOsDagCycleError extends Schema.TaggedError<TaskOsDagCycleError>()(
  "TaskOsDagCycleError",
  {
    waveId: TaskOsWaveId,
    cycle: Schema.Array(Uuid),
  },
) {}

export class TaskOsConcurrencyError extends Schema.TaggedError<TaskOsConcurrencyError>()(
  "TaskOsConcurrencyError",
  {
    resource: TrimmedNonEmptyString,
    expectedVersion: PositiveInt,
    actualVersion: PositiveInt,
  },
) {}

/**
 * Union of all TaskOS tagged errors for exhaustive matching
 */
export const TaskOsErrors = Schema.Union([
  TaskOsError,
  TaskOsWaveNotFoundError,
  TaskOsTaskNotFoundError,
  TaskOsLeaseNotFoundError,
  TaskOsLeaseExpiredError,
  TaskOsLeaseConflictError,
  TaskOsProofNotFoundError,
  TaskOsProofVerificationFailedError,
  TaskOsEpisodeNotFoundError,
  TaskOsKgNodeNotFoundError,
  TaskOsKgEdgeNotFoundError,
  TaskOsRecallQueryError,
  TaskOsDagCycleError,
  TaskOsConcurrencyError,
]);
export type TaskOsErrors = typeof TaskOsErrors.Type;
