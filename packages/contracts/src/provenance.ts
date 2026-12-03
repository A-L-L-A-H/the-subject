import * as Schema from "effect/Schema";
import { PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const PROVENANCE_QUERY_MAX_LIMIT = 200 as const;

export const ProvenanceCommitSha = TrimmedNonEmptyString.check(
  Schema.isPattern(/^[0-9a-f]{7,64}$/i),
);
export type ProvenanceCommitSha = typeof ProvenanceCommitSha.Type;

export const ProvenanceQueryLimit = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: PROVENANCE_QUERY_MAX_LIMIT }),
);

export const ProvenanceRecordInput = Schema.Struct({
  lineageId: Schema.optionalKey(TrimmedNonEmptyString),
  commitSha: ProvenanceCommitSha,
  threadId: TrimmedNonEmptyString,
  turnId: TrimmedNonEmptyString,
  sessionId: TrimmedNonEmptyString,
  actorId: TrimmedNonEmptyString,
  provider: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  model: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  toolCallIds: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  mcpServers: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  auditSeq: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  decisionSummary: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  diffSummary: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  branchName: Schema.optionalKey(Schema.NullOr(TrimmedNonEmptyString)),
  createdAtIso: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ProvenanceRecordInput = typeof ProvenanceRecordInput.Type;

export const ProvenanceLineageEntry = Schema.Struct({
  lineageId: TrimmedNonEmptyString,
  commitSha: ProvenanceCommitSha,
  threadId: TrimmedNonEmptyString,
  turnId: TrimmedNonEmptyString,
  sessionId: TrimmedNonEmptyString,
  actorId: TrimmedNonEmptyString,
  provider: Schema.NullOr(TrimmedNonEmptyString),
  model: Schema.NullOr(TrimmedNonEmptyString),
  toolCallIds: Schema.Array(TrimmedNonEmptyString),
  mcpServers: Schema.Array(TrimmedNonEmptyString),
  auditSeq: Schema.NullOr(PositiveInt),
  decisionSummary: Schema.NullOr(TrimmedNonEmptyString),
  diffSummary: Schema.NullOr(TrimmedNonEmptyString),
  branchName: Schema.NullOr(TrimmedNonEmptyString),
  createdAtIso: TrimmedNonEmptyString,
});
export type ProvenanceLineageEntry = typeof ProvenanceLineageEntry.Type;

export const ProvenanceCommitQueryResult = Schema.Struct({
  commitSha: ProvenanceCommitSha,
  found: Schema.Boolean,
  entries: Schema.Array(ProvenanceLineageEntry),
  threadIds: Schema.Array(TrimmedNonEmptyString),
  sessionIds: Schema.Array(TrimmedNonEmptyString),
  turnIds: Schema.Array(TrimmedNonEmptyString),
  actorIds: Schema.Array(TrimmedNonEmptyString),
  toolCallIds: Schema.Array(TrimmedNonEmptyString),
  mcpServers: Schema.Array(TrimmedNonEmptyString),
  auditSeqs: Schema.Array(PositiveInt),
  queryElapsedMs: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type ProvenanceCommitQueryResult = typeof ProvenanceCommitQueryResult.Type;

export const ProvenanceByThreadInput = Schema.Struct({
  threadId: TrimmedNonEmptyString,
  limit: Schema.optional(ProvenanceQueryLimit),
});
export type ProvenanceByThreadInput = typeof ProvenanceByThreadInput.Type;

/** The service's own message names the operation that refused the call. */
export class ProvenanceRequestError extends Schema.TaggedError<ProvenanceRequestError>()(
  "ProvenanceRequestError",
  { message: Schema.String },
) {}
