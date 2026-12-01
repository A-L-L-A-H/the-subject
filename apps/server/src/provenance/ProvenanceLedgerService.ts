import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";

import {
  type ProvenanceCommitQueryResult,
  ProvenanceCommitSha,
  type ProvenanceLineageEntry,
  ProvenanceQueryLimit,
  ProvenanceRecordInput,
  TrimmedNonEmptyString,
} from "@thesubject/contracts";

const DEFAULT_THREAD_QUERY_LIMIT = 50;

const StringArrayJsonSchema = Schema.fromJsonString(Schema.Array(Schema.String));
const decodeRecordInput = Schema.decodeUnknownEffect(ProvenanceRecordInput);
const decodeCommitSha = Schema.decodeUnknownEffect(ProvenanceCommitSha);
const decodeThreadId = Schema.decodeUnknownEffect(TrimmedNonEmptyString);
const decodeQueryLimit = Schema.decodeUnknownEffect(ProvenanceQueryLimit);
const encodeStringArrayJson = Schema.encodeEffect(StringArrayJsonSchema);
const decodeStringArrayJson = Schema.decodeUnknownEffect(StringArrayJsonSchema);

const ProvenanceOperation = Schema.Literals(["recordLineage", "queryByCommitSha", "queryByThread"]);
type ProvenanceOperation = typeof ProvenanceOperation.Type;

export class ProvenanceValidationError extends Schema.TaggedError<ProvenanceValidationError>()(
  "ProvenanceValidationError",
  {
    operation: ProvenanceOperation,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Invalid provenance ${this.operation} input.`;
  }
}

export class ProvenancePersistenceError extends Schema.TaggedError<ProvenancePersistenceError>()(
  "ProvenancePersistenceError",
  {
    operation: ProvenanceOperation,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Provenance ledger ${this.operation} failed.`;
  }
}

export type ProvenanceLedgerError = ProvenanceValidationError | ProvenancePersistenceError;

export class ProvenanceLedgerService extends Context.Service<
  ProvenanceLedgerService,
  {
    readonly recordLineage: (
      input: ProvenanceRecordInput,
    ) => Effect.Effect<ProvenanceLineageEntry, ProvenanceLedgerError>;
    readonly queryByCommitSha: (
      commitSha: string,
    ) => Effect.Effect<ProvenanceCommitQueryResult, ProvenanceLedgerError>;
    readonly queryByThread: (
      threadId: string,
      limit?: number,
    ) => Effect.Effect<ReadonlyArray<ProvenanceLineageEntry>, ProvenanceLedgerError>;
  }
>()("thesubject/provenance/ProvenanceLedgerService") {}

interface ProvenanceLineageRow {
  readonly lineage_id: string;
  readonly commit_sha: string;
  readonly thread_id: string;
  readonly turn_id: string;
  readonly session_id: string;
  readonly actor_id: string;
  readonly provider: string | null;
  readonly model: string | null;
  readonly tool_call_ids_json: string;
  readonly mcp_servers_json: string;
  readonly audit_seq: number | null;
  readonly decision_summary: string | null;
  readonly diff_summary: string | null;
  readonly branch_name: string | null;
  readonly created_at_iso: string;
}

const dedupePreserveOrder = <T>(values: ReadonlyArray<T>): ReadonlyArray<T> => {
  const seen = new Set<T>();
  const out: Array<T> = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
};

const mapPersistenceError =
  (operation: ProvenanceOperation) =>
  (cause: SqlError.SqlError | Schema.SchemaError): ProvenancePersistenceError =>
    new ProvenancePersistenceError({ operation, cause });

const mapValidationError =
  (operation: ProvenanceOperation) =>
  (cause: Schema.SchemaError): ProvenanceValidationError =>
    new ProvenanceValidationError({ operation, cause });

// Per-row JSON decoding shares the enclosing query or record span.
const hydrateRow = Effect.fnUntraced(function* (
  row: ProvenanceLineageRow,
  operation: ProvenanceOperation,
) {
  const toolCallIds = yield* decodeStringArrayJson(row.tool_call_ids_json).pipe(
    Effect.mapError(mapPersistenceError(operation)),
  );
  const mcpServers = yield* decodeStringArrayJson(row.mcp_servers_json).pipe(
    Effect.mapError(mapPersistenceError(operation)),
  );
  return {
    lineageId: row.lineage_id,
    commitSha: row.commit_sha,
    threadId: row.thread_id,
    turnId: row.turn_id,
    sessionId: row.session_id,
    actorId: row.actor_id,
    provider: row.provider,
    model: row.model,
    toolCallIds,
    mcpServers,
    auditSeq: row.audit_seq,
    decisionSummary: row.decision_summary,
    diffSummary: row.diff_summary,
    branchName: row.branch_name,
    createdAtIso: row.created_at_iso,
  } satisfies ProvenanceLineageEntry;
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;

  const recordLineage = Effect.fn("ProvenanceLedgerService.recordLineage")(function* (
    input: ProvenanceRecordInput,
  ) {
    const parsed = yield* decodeRecordInput(input).pipe(
      Effect.mapError(mapValidationError("recordLineage")),
    );
    const lineageId = parsed.lineageId ?? (yield* random.uuidV4());
    const commitSha = parsed.commitSha.toLowerCase();
    const createdAtIso = parsed.createdAtIso ?? DateTime.formatIso(yield* DateTime.now);
    const toolCallIds = dedupePreserveOrder(parsed.toolCallIds ?? []);
    const mcpServers = dedupePreserveOrder(parsed.mcpServers ?? []);
    const toolCallIdsJson = yield* encodeStringArrayJson(toolCallIds).pipe(
      Effect.mapError(mapPersistenceError("recordLineage")),
    );
    const mcpServersJson = yield* encodeStringArrayJson(mcpServers).pipe(
      Effect.mapError(mapPersistenceError("recordLineage")),
    );

    const insertedRows = yield* sql<ProvenanceLineageRow>`
      INSERT INTO provenance_lineage (
        lineage_id, commit_sha, thread_id, turn_id, session_id, actor_id,
        provider, model, tool_call_ids_json, mcp_servers_json, audit_seq,
        decision_summary, diff_summary, branch_name, created_at_iso
      ) VALUES (
        ${lineageId},
        ${commitSha},
        ${parsed.threadId},
        ${parsed.turnId},
        ${parsed.sessionId},
        ${parsed.actorId},
        ${parsed.provider ?? null},
        ${parsed.model ?? null},
        ${toolCallIdsJson},
        ${mcpServersJson},
        ${parsed.auditSeq ?? null},
        ${parsed.decisionSummary ?? null},
        ${parsed.diffSummary ?? null},
        ${parsed.branchName ?? null},
        ${createdAtIso}
      )
      ON CONFLICT(lineage_id) DO NOTHING
      RETURNING
        lineage_id, commit_sha, thread_id, turn_id, session_id, actor_id,
        provider, model, tool_call_ids_json, mcp_servers_json, audit_seq,
        decision_summary, diff_summary, branch_name, created_at_iso
    `.pipe(Effect.mapError(mapPersistenceError("recordLineage")));

    const inserted = insertedRows[0];
    if (inserted !== undefined) {
      return yield* hydrateRow(inserted, "recordLineage");
    }

    const existingRows = yield* sql<ProvenanceLineageRow>`
      SELECT
        lineage_id, commit_sha, thread_id, turn_id, session_id, actor_id,
        provider, model, tool_call_ids_json, mcp_servers_json, audit_seq,
        decision_summary, diff_summary, branch_name, created_at_iso
      FROM provenance_lineage
      WHERE lineage_id = ${lineageId}
      LIMIT 1
    `.pipe(Effect.mapError(mapPersistenceError("recordLineage")));

    const existing = existingRows[0];
    if (existing === undefined) {
      return yield* new ProvenancePersistenceError({
        operation: "recordLineage",
        cause: new Error(`Provenance lineage row missing after conflict: ${lineageId}`),
      });
    }
    return yield* hydrateRow(existing, "recordLineage");
  });

  const queryByCommitSha = Effect.fn("ProvenanceLedgerService.queryByCommitSha")(function* (
    commitSha: string,
  ) {
    const validatedSha = yield* decodeCommitSha(commitSha).pipe(
      Effect.mapError(mapValidationError("queryByCommitSha")),
    );
    const normalizedSha = validatedSha.toLowerCase();
    const startedAt = performance.now();

    const rows = yield* sql<ProvenanceLineageRow>`
      SELECT
        lineage_id, commit_sha, thread_id, turn_id, session_id, actor_id,
        provider, model, tool_call_ids_json, mcp_servers_json, audit_seq,
        decision_summary, diff_summary, branch_name, created_at_iso
      FROM provenance_lineage
      WHERE commit_sha = ${normalizedSha}
      ORDER BY created_at_iso ASC, lineage_id ASC
    `.pipe(Effect.mapError(mapPersistenceError("queryByCommitSha")));

    const entries = yield* Effect.forEach(rows, (row) => hydrateRow(row, "queryByCommitSha"));
    const queryElapsedMs = Math.max(0, Number((performance.now() - startedAt).toFixed(3)));

    return {
      commitSha: normalizedSha,
      found: entries.length > 0,
      entries,
      threadIds: dedupePreserveOrder(entries.map((entry) => entry.threadId)),
      sessionIds: dedupePreserveOrder(entries.map((entry) => entry.sessionId)),
      turnIds: dedupePreserveOrder(entries.map((entry) => entry.turnId)),
      actorIds: dedupePreserveOrder(entries.map((entry) => entry.actorId)),
      toolCallIds: dedupePreserveOrder(entries.flatMap((entry) => entry.toolCallIds)),
      mcpServers: dedupePreserveOrder(entries.flatMap((entry) => entry.mcpServers)),
      auditSeqs: dedupePreserveOrder(
        entries.flatMap((entry) => (entry.auditSeq === null ? [] : [entry.auditSeq])),
      ),
      queryElapsedMs,
    } satisfies ProvenanceCommitQueryResult;
  });

  const queryByThread = Effect.fn("ProvenanceLedgerService.queryByThread")(function* (
    threadId: string,
    limit?: number,
  ) {
    const validatedThreadId = yield* decodeThreadId(threadId).pipe(
      Effect.mapError(mapValidationError("queryByThread")),
    );
    const effectiveLimit =
      limit === undefined
        ? DEFAULT_THREAD_QUERY_LIMIT
        : yield* decodeQueryLimit(limit).pipe(Effect.mapError(mapValidationError("queryByThread")));

    const rows = yield* sql<ProvenanceLineageRow>`
      SELECT
        lineage_id, commit_sha, thread_id, turn_id, session_id, actor_id,
        provider, model, tool_call_ids_json, mcp_servers_json, audit_seq,
        decision_summary, diff_summary, branch_name, created_at_iso
      FROM provenance_lineage
      WHERE thread_id = ${validatedThreadId}
      ORDER BY created_at_iso DESC, lineage_id DESC
      LIMIT ${effectiveLimit}
    `.pipe(Effect.mapError(mapPersistenceError("queryByThread")));

    return yield* Effect.forEach(rows, (row) => hydrateRow(row, "queryByThread"));
  });

  return ProvenanceLedgerService.of({
    recordLineage,
    queryByCommitSha,
    queryByThread,
  });
});

export const layer = Layer.effect(ProvenanceLedgerService, make);
