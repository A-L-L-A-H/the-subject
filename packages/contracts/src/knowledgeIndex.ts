import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
  TurnId,
} from "./baseSchemas.ts";
import { ProvenanceCommitSha, ProvenanceRecordInput } from "./provenance.ts";

export const KNOWLEDGE_SEARCH_MAX_LIMIT = 100 as const;
export const KNOWLEDGE_SNIPPET_MAX_BYTES = 1024 as const;

export const KnowledgeDocumentId = TrimmedNonEmptyString.pipe(Schema.brand("KnowledgeDocumentId"));
export type KnowledgeDocumentId = typeof KnowledgeDocumentId.Type;

/** Where an indexed document came from: a repo path, thread, PR, or an implemented feature. */
export const KnowledgeDocumentSource = Schema.Literals([
  "file",
  "thread",
  "pull_request",
  "provenance",
  "note",
]);
export type KnowledgeDocumentSource = typeof KnowledgeDocumentSource.Type;

/**
 * The grounding a search hit carries back to whoever asked: the thread/turn that produced the
 * document, the commit it describes, its source location, and the provenance input that recorded
 * that commit's lineage. Anything unknown stays null rather than being dropped, so a caller can
 * always tell "no provenance recorded" from "provenance trimmed away".
 */
export const ProvenanceRef = Schema.Struct({
  source: KnowledgeDocumentSource,
  threadId: Schema.NullOr(ThreadId),
  turnId: Schema.NullOr(TurnId),
  commitSha: Schema.NullOr(ProvenanceCommitSha),
  sourceRef: Schema.NullOr(TrimmedNonEmptyString),
  recordedAt: Schema.NullOr(IsoDateTime),
  lineage: Schema.NullOr(ProvenanceRecordInput),
});
export type ProvenanceRef = typeof ProvenanceRef.Type;

/** The stored document. `content` is the full searchable body the FTS index matched on. */
export const KnowledgeDocument = Schema.Struct({
  id: KnowledgeDocumentId,
  projectId: ProjectId,
  sourceRef: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
  content: Schema.String,
  updatedAt: IsoDateTime,
});
export type KnowledgeDocument = typeof KnowledgeDocument.Type;

export const KnowledgeDocumentInput = Schema.Struct({
  id: KnowledgeDocumentId,
  projectId: ProjectId,
  sourceRef: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
  content: Schema.String,
  updatedAt: Schema.optionalKey(IsoDateTime),
  provenance: Schema.optionalKey(Schema.NullOr(ProvenanceRef)),
});
export type KnowledgeDocumentInput = typeof KnowledgeDocumentInput.Type;

export const KnowledgeSearchLimit = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: KNOWLEDGE_SEARCH_MAX_LIMIT }),
);
export type KnowledgeSearchLimit = typeof KnowledgeSearchLimit.Type;

export const KnowledgeSearchQuery = Schema.Struct({
  projectId: ProjectId,
  /** Raw user text. Punctuation is stripped before it reaches the FTS5 `MATCH` expression. */
  text: TrimmedNonEmptyString,
  limit: Schema.optionalKey(KnowledgeSearchLimit),
  /** Restricts hits to these document sources; omitted means every source. */
  sources: Schema.optionalKey(Schema.Array(KnowledgeDocumentSource)),
});
export type KnowledgeSearchQuery = typeof KnowledgeSearchQuery.Type;

export const KnowledgeSearchHit = Schema.Struct({
  document: KnowledgeDocument,
  /** FTS5 bm25 rank, lower (more negative) is a better match. */
  rank: Schema.Number,
  snippet: Schema.String,
  provenance: Schema.NullOr(ProvenanceRef),
});
export type KnowledgeSearchHit = typeof KnowledgeSearchHit.Type;

export const KnowledgeSearchResult = Schema.Struct({
  projectId: ProjectId,
  text: TrimmedNonEmptyString,
  hits: Schema.Array(KnowledgeSearchHit),
  total: NonNegativeInt,
  queryElapsedMs: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type KnowledgeSearchResult = typeof KnowledgeSearchResult.Type;

export const KnowledgeIndexStats = Schema.Struct({
  projectId: ProjectId,
  documentCount: NonNegativeInt,
  totalContentBytes: NonNegativeInt,
});
export type KnowledgeIndexStats = typeof KnowledgeIndexStats.Type;

export const KnowledgeProvenanceQuery = Schema.Struct({
  projectId: ProjectId,
  documentId: KnowledgeDocumentId,
});
export type KnowledgeProvenanceQuery = typeof KnowledgeProvenanceQuery.Type;

export const KnowledgeUpsertResult = Schema.Struct({
  document: KnowledgeDocument,
  provenance: Schema.NullOr(ProvenanceRef),
  /** Wall time the upsert took, index included; the incremental-indexing budget is < 20ms. */
  elapsedMs: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
  created: Schema.Boolean,
});
export type KnowledgeUpsertResult = typeof KnowledgeUpsertResult.Type;

export const KnowledgeIndexOperation = Schema.Literals([
  "upsertDocument",
  "search",
  "removeDocument",
  "getProvenance",
  "stats",
]);
export type KnowledgeIndexOperation = typeof KnowledgeIndexOperation.Type;

export const KNOWLEDGE_INDEX_MAX_DOCUMENT_BYTES = 1_048_576 as const;

/** The service's own message names the operation and limit that refused the call. */
export class KnowledgeIndexRequestError extends Schema.TaggedError<KnowledgeIndexRequestError>()(
  "KnowledgeIndexRequestError",
  { message: Schema.String },
) {}
