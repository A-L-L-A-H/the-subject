import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";

import {
  KNOWLEDGE_INDEX_MAX_DOCUMENT_BYTES,
  KNOWLEDGE_SNIPPET_MAX_BYTES,
  KnowledgeDocumentId,
  type KnowledgeDocumentInput,
  type KnowledgeDocumentSource,
  KnowledgeDocumentInput as KnowledgeDocumentInputSchema,
  type KnowledgeIndexOperation,
  KnowledgeIndexOperation as KnowledgeIndexOperationSchema,
  type KnowledgeIndexStats,
  type KnowledgeProvenanceQuery,
  type KnowledgeSearchHit,
  KnowledgeSearchQuery as KnowledgeSearchQuerySchema,
  type KnowledgeSearchQuery,
  type KnowledgeSearchResult,
  type KnowledgeUpsertResult,
  type ProvenanceRef,
  ProvenanceRef as ProvenanceRefSchema,
  ProjectId,
  TrimmedNonEmptyString,
} from "@thesubject/contracts";

const DEFAULT_SEARCH_LIMIT = 20;
const MAX_FTS_TERMS = 16;
const SNIPPET_CONTEXT_CHARS = 16;

const decodeDocumentInput = Schema.decodeUnknownEffect(KnowledgeDocumentInputSchema);
const decodeSearchQuery = Schema.decodeUnknownEffect(KnowledgeSearchQuerySchema);
const decodeProjectId = Schema.decodeUnknownEffect(TrimmedNonEmptyString);

const encodeProvenanceRefJson = Schema.encodeEffect(Schema.fromJsonString(ProvenanceRefSchema));
const decodeProvenanceRefJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ProvenanceRefSchema),
);

export class KnowledgeIndexValidationError extends Schema.TaggedError<KnowledgeIndexValidationError>()(
  "KnowledgeIndexValidationError",
  {
    operation: KnowledgeIndexOperationSchema,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Invalid knowledge index ${this.operation} input.`;
  }
}

export class KnowledgeIndexPersistenceError extends Schema.TaggedError<KnowledgeIndexPersistenceError>()(
  "KnowledgeIndexPersistenceError",
  {
    operation: KnowledgeIndexOperationSchema,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Knowledge index ${this.operation} failed.`;
  }
}

export type KnowledgeIndexError =
  | KnowledgeIndexValidationError
  | KnowledgeIndexPersistenceError
  | SqlError.SqlError;

export class LocalKnowledgeIndexService extends Context.Service<
  LocalKnowledgeIndexService,
  {
    readonly upsertDocument: (
      input: KnowledgeDocumentInput,
    ) => Effect.Effect<KnowledgeUpsertResult, KnowledgeIndexError>;
    readonly search: (
      query: KnowledgeSearchQuery,
    ) => Effect.Effect<KnowledgeSearchResult, KnowledgeIndexError>;
    readonly removeDocument: (
      projectId: string,
      documentId: string,
    ) => Effect.Effect<boolean, KnowledgeIndexError>;
    readonly getProvenance: (
      query: KnowledgeProvenanceQuery,
    ) => Effect.Effect<ProvenanceRef | null, KnowledgeIndexError>;
    readonly stats: (
      projectId: ProjectId,
    ) => Effect.Effect<KnowledgeIndexStats, KnowledgeIndexError>;
  }
>()("thesubject/knowledge/LocalKnowledgeIndexService") {}

interface KnowledgeDocumentRow {
  readonly id: string;
  readonly project_id: string;
  readonly source_ref: string;
  readonly title: string;
  readonly content: string;
  readonly provenance_json: string | null;
  readonly updated_at: string;
}

interface KnowledgeSearchRow extends KnowledgeDocumentRow {
  readonly rank: number;
}

const sameProject = (left: string, right: string) => left === right;

const mapValidationError =
  (operation: KnowledgeIndexOperation) =>
  (cause: Schema.SchemaError): KnowledgeIndexValidationError =>
    new KnowledgeIndexValidationError({ operation, cause });

const mapPersistenceError =
  (operation: KnowledgeIndexOperation) =>
  (cause: SqlError.SqlError | Schema.SchemaError): KnowledgeIndexError =>
    new KnowledgeIndexPersistenceError({ operation, cause });

const utf8Bytes = (value: string) => Buffer.byteLength(value, "utf8");

const decodeStoredProvenance = Effect.fnUntraced(function* (
  row: KnowledgeDocumentRow,
  operation: KnowledgeIndexOperationSchema,
) {
  if (row.provenance_json === null) return null;
  return yield* decodeProvenanceRefJson(row.provenance_json).pipe(
    Effect.mapError(mapPersistenceError(operation)),
  );
});

// FTS5 treats `"`, `*`, `:`, `^` and the boolean keywords as syntax, so untrusted text is reduced
// to double-quoted terms and joined with OR; anything else would either throw at MATCH time or
// let a query steer into another column's index.
const toMatchExpression = (text: string): string => {
  const terms = text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  const seen = new Set<string>();
  const quoted: Array<string> = [];
  for (const term of terms) {
    if (seen.has(term)) continue;
    seen.add(term);
    quoted.push(`"${term}"`);
    if (quoted.length === MAX_FTS_TERMS) break;
  }
  return quoted.join(" OR ");
};

const toSnippet = (content: string, text: string): string => {
  const terms = (text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).filter(
    (term, index, all) => all.indexOf(term) === index,
  );
  const haystack = content.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const found = haystack.indexOf(term);
    if (found !== -1 && (at === -1 || found < at)) at = found;
  }
  const start = Math.max(0, at === -1 ? 0 : at - SNIPPET_CONTEXT_CHARS);
  const end = Math.min(content.length, start + KNOWLEDGE_SNIPPET_MAX_BYTES);
  const slice = content.slice(start, end);
  return `${start > 0 ? "…" : ""}${slice}${end < content.length ? "…" : ""}`;
};

const toDocument = (row: KnowledgeDocumentRow) => ({
  id: KnowledgeDocumentId.make(row.id),
  projectId: ProjectId.make(row.project_id),
  sourceRef: row.source_ref,
  title: row.title,
  content: row.content,
  updatedAt: row.updated_at,
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const upsertDocument = Effect.fn("LocalKnowledgeIndexService.upsertDocument")(function* (
    input: KnowledgeDocumentInput,
  ) {
    const startedAt = performance.now();
    const parsed = yield* decodeDocumentInput(input).pipe(
      Effect.mapError(mapValidationError("upsertDocument")),
    );
    const contentSize = utf8Bytes(parsed.content) + utf8Bytes(parsed.title);
    if (contentSize > KNOWLEDGE_INDEX_MAX_DOCUMENT_BYTES) {
      return yield* new KnowledgeIndexValidationError({
        operation: "upsertDocument",
        cause: new Error(
          `Knowledge document ${parsed.id} is ${contentSize} bytes; the limit is ${KNOWLEDGE_INDEX_MAX_DOCUMENT_BYTES}.`,
        ),
      });
    }

    const requestedUpdatedAt = parsed.updatedAt ?? DateTime.formatIso(yield* DateTime.now);
    const provenanceJson =
      parsed.provenance === null || parsed.provenance === undefined
        ? null
        : yield* encodeProvenanceRefJson(parsed.provenance).pipe(
            Effect.mapError(mapPersistenceError("upsertDocument")),
          );

    const outcome = yield* sql.withTransaction(
      Effect.gen(function* () {
        // MAX() keeps the stamp monotonic when the clock stalls (or resolution is coarse) and two
        // updates of one document land in the same tick, which `ORDER BY updated_at` would tie.
        const previous = yield* sql<{ readonly previous_updated_at: string | null }>`
          SELECT updated_at AS previous_updated_at FROM knowledge_documents WHERE id = ${parsed.id} LIMIT 1
        `.pipe(Effect.mapError(mapPersistenceError("upsertDocument")));
        const previousUpdatedAt = previous[0]?.previous_updated_at ?? null;
        const updatedAt = yield* sql<{ readonly stamped: string }>`
          SELECT MAX(${requestedUpdatedAt}, ${previousUpdatedAt}) AS stamped
        `.pipe(
          Effect.mapError(mapPersistenceError("upsertDocument")),
          Effect.map((rows) => rows[0]?.stamped ?? requestedUpdatedAt),
        );

        const existing = yield* sql<{ readonly id: string; readonly project_id: string }>`
          SELECT id, project_id FROM knowledge_documents WHERE id = ${parsed.id} LIMIT 1
        `.pipe(Effect.mapError(mapPersistenceError("upsertDocument")));
        const owner = existing[0];
        if (owner !== undefined && !sameProject(owner.project_id, parsed.projectId)) {
          return yield* new KnowledgeIndexPersistenceError({
            operation: "upsertDocument",
            cause: new Error(
              `Knowledge document ${parsed.id} belongs to another project; cross-project writes are refused.`,
            ),
          });
        }

        // The FTS table is trigger-maintained, so this single statement reindexes the document.
        yield* sql`
          INSERT INTO knowledge_documents (
            id, project_id, source_ref, title, content, provenance_json, updated_at
          ) VALUES (
            ${parsed.id},
            ${parsed.projectId},
            ${parsed.sourceRef},
            ${parsed.title},
            ${parsed.content},
            ${provenanceJson},
            ${updatedAt}
          )
          ON CONFLICT(id) DO UPDATE SET
            source_ref = excluded.source_ref,
            title = excluded.title,
            content = excluded.content,
            provenance_json = excluded.provenance_json,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError(mapPersistenceError("upsertDocument")));

        return { created: owner === undefined, updatedAt };
      }),
    );

    return {
      document: {
        id: parsed.id,
        projectId: parsed.projectId,
        sourceRef: parsed.sourceRef,
        title: parsed.title,
        content: parsed.content,
        updatedAt: outcome.updatedAt,
      },
      provenance: parsed.provenance ?? null,
      elapsedMs: Math.max(0, Number((performance.now() - startedAt).toFixed(3))),
      created: outcome.created,
    } satisfies KnowledgeUpsertResult;
  });

  const search = Effect.fn("LocalKnowledgeIndexService.search")(function* (
    query: KnowledgeSearchQuery,
  ) {
    const startedAt = performance.now();
    const parsed = yield* decodeSearchQuery(query).pipe(
      Effect.mapError(mapValidationError("search")),
    );
    const limit = parsed.limit ?? DEFAULT_SEARCH_LIMIT;
    const matchExpression = toMatchExpression(parsed.text);
    if (matchExpression.length === 0) {
      return {
        projectId: parsed.projectId,
        text: parsed.text,
        hits: [],
        total: 0,
        queryElapsedMs: 0,
      } satisfies KnowledgeSearchResult;
    }

    const sources = parsed.sources;
    const sourceFilter =
      sources === undefined || sources.length === 0
        ? sql``
        : sql`AND d.source IN (${sql.csv(sources as ReadonlyArray<KnowledgeDocumentSource>)})`;

    const rows = yield* sql<KnowledgeSearchRow>`
      SELECT
        d.id, d.project_id, d.source_ref, d.title, d.content,
        d.provenance_json, d.updated_at,
        bm25(knowledge_documents_fts, 4.0, 1.0) AS rank
      FROM knowledge_documents_fts
      JOIN knowledge_documents d ON d.rowid = knowledge_documents_fts.rowid
      WHERE knowledge_documents_fts MATCH ${matchExpression}
        AND d.project_id = ${parsed.projectId}
        ${sourceFilter}
      ORDER BY rank ASC, d.updated_at DESC, d.id ASC
      LIMIT ${limit}
    `.pipe(Effect.mapError(mapPersistenceError("search")));

    const hits = yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        if (!sameProject(row.project_id, parsed.projectId)) {
          return yield* new KnowledgeIndexPersistenceError({
            operation: "search",
            cause: new Error(`Knowledge hit ${row.id} escaped the project filter.`),
          });
        }
        return {
          document: toDocument(row),
          rank: row.rank,
          snippet: toSnippet(row.content, parsed.text),
          provenance: yield* decodeStoredProvenance(row, "search"),
        } satisfies KnowledgeSearchHit;
      }),
    );

    return {
      projectId: parsed.projectId,
      text: parsed.text,
      hits,
      total: hits.length,
      queryElapsedMs: Math.max(0, Number((performance.now() - startedAt).toFixed(3))),
    } satisfies KnowledgeSearchResult;
  });

  const removeDocument = Effect.fn("LocalKnowledgeIndexService.removeDocument")(function* (
    projectId: string,
    documentId: string,
  ) {
    const validatedProjectId = yield* decodeProjectId(projectId).pipe(
      Effect.mapError(mapValidationError("removeDocument")),
    );
    const removed = yield* sql<{ readonly id: string }>`
      DELETE FROM knowledge_documents
      WHERE id = ${documentId} AND project_id = ${validatedProjectId}
      RETURNING id
    `.pipe(Effect.mapError(mapPersistenceError("removeDocument")));
    return removed.length > 0;
  });

  const getProvenance = Effect.fn("LocalKnowledgeIndexService.getProvenance")(function* (
    query: KnowledgeProvenanceQuery,
  ) {
    const rows = yield* sql<KnowledgeDocumentRow>`
      SELECT id, project_id, source_ref, title, content, provenance_json, updated_at
      FROM knowledge_documents
      WHERE id = ${query.documentId} AND project_id = ${query.projectId}
      LIMIT 1
    `.pipe(Effect.mapError(mapPersistenceError("getProvenance")));
    const row = rows[0];
    if (row === undefined) return null;
    return yield* decodeStoredProvenance(row, "getProvenance");
  });

  const stats = Effect.fn("LocalKnowledgeIndexService.stats")(function* (projectId: ProjectId) {
    const validatedProjectId = yield* decodeProjectId(projectId).pipe(
      Effect.mapError(mapValidationError("stats")),
    );
    const rows = yield* sql<{ readonly document_count: number; readonly content_bytes: number }>`
      SELECT
        COUNT(*) AS document_count,
        COALESCE(SUM(LENGTH(CAST(content AS BLOB))), 0) AS content_bytes
      FROM knowledge_documents
      WHERE project_id = ${validatedProjectId}
    `.pipe(Effect.mapError(mapPersistenceError("stats")));
    return {
      projectId: validatedProjectId,
      documentCount: rows[0]?.document_count ?? 0,
      totalContentBytes: rows[0]?.content_bytes ?? 0,
    } as KnowledgeIndexStats;
  });

  return LocalKnowledgeIndexService.of({
    upsertDocument,
    search,
    removeDocument,
    getProvenance,
    stats,
  });
});

export const layer = Layer.effect(LocalKnowledgeIndexService, make);
