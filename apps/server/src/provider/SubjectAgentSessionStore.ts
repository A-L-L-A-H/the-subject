import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import {
  PersistenceDecodeError,
  PersistenceSqlError,
  toPersistenceSqlError,
} from "../persistence/Errors.ts";

export const SubjectAgentMessageRole = Schema.Literals([
  "system",
  "developer",
  "user",
  "assistant",
  "tool",
]);
export type SubjectAgentMessageRole = typeof SubjectAgentMessageRole.Type;

export class SubjectAgentThreadNotFoundError extends Schema.TaggedError<SubjectAgentThreadNotFoundError>()(
  "SubjectAgentThreadNotFoundError",
  {
    providerThreadId: Schema.String,
  },
) {
  override get message(): string {
    return `Built-in agent thread ${this.providerThreadId} was not found.`;
  }
}

const isSubjectAgentThreadNotFoundError = Schema.is(SubjectAgentThreadNotFoundError);

export type SubjectAgentSessionStoreError =
  | PersistenceSqlError
  | PersistenceDecodeError
  | SubjectAgentThreadNotFoundError;

export interface SubjectAgentThreadRecord {
  readonly providerThreadId: string;
  readonly appThreadId: string | null;
  readonly providerInstanceId: string;
  readonly cwd: string;
  readonly modelId: string;
  readonly forkedFromThreadId: string | null;
  readonly forkedUpToTurnOrdinal: number | null;
  readonly compactedSummary: string | null;
  readonly compactedUpToTurnOrdinal: number | null;
  readonly compactedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SubjectAgentStoredMessageInput {
  readonly role: SubjectAgentMessageRole;
  readonly contentJson: string;
  readonly tokenEstimate?: number;
}

export interface SubjectAgentStoredMessage {
  readonly id: number;
  readonly providerThreadId: string;
  readonly turnOrdinal: number;
  readonly seq: number;
  readonly role: SubjectAgentMessageRole;
  readonly contentJson: string;
  readonly tokenEstimate: number;
  readonly createdAt: string;
}

export interface SubjectAgentReadMessagesResult {
  readonly compactedSummary: string | null;
  readonly compactedUpToTurnOrdinal: number | null;
  readonly messages: ReadonlyArray<SubjectAgentStoredMessage>;
}

const ThreadRow = Schema.Struct({
  provider_thread_id: Schema.String,
  app_thread_id: Schema.NullOr(Schema.String),
  provider_instance_id: Schema.String,
  cwd: Schema.String,
  model_id: Schema.String,
  forked_from_thread_id: Schema.NullOr(Schema.String),
  forked_up_to_turn_ordinal: Schema.NullOr(Schema.Int),
  compacted_summary: Schema.NullOr(Schema.String),
  compacted_up_to_turn_ordinal: Schema.NullOr(Schema.Int),
  compacted_at: Schema.NullOr(Schema.String),
  created_at: Schema.String,
  updated_at: Schema.String,
});

const MessageRow = Schema.Struct({
  id: Schema.Int,
  provider_thread_id: Schema.String,
  turn_ordinal: Schema.Int,
  seq: Schema.Int,
  role: SubjectAgentMessageRole,
  content_json: Schema.String,
  token_estimate: Schema.Int,
  created_at: Schema.String,
});

const decodeThreadRow = Schema.decodeUnknownSync(ThreadRow);
const decodeMessageRow = Schema.decodeUnknownSync(MessageRow);

function toThreadRecord(raw: unknown): SubjectAgentThreadRecord {
  const row = decodeThreadRow(raw);
  return {
    providerThreadId: row.provider_thread_id,
    appThreadId: row.app_thread_id,
    providerInstanceId: row.provider_instance_id,
    cwd: row.cwd,
    modelId: row.model_id,
    forkedFromThreadId: row.forked_from_thread_id,
    forkedUpToTurnOrdinal: row.forked_up_to_turn_ordinal,
    compactedSummary: row.compacted_summary,
    compactedUpToTurnOrdinal: row.compacted_up_to_turn_ordinal,
    compactedAt: row.compacted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toStoredMessage(raw: unknown): SubjectAgentStoredMessage {
  const row = decodeMessageRow(raw);
  return {
    id: row.id,
    providerThreadId: row.provider_thread_id,
    turnOrdinal: row.turn_ordinal,
    seq: row.seq,
    role: row.role,
    contentJson: row.content_json,
    tokenEstimate: row.token_estimate,
    createdAt: row.created_at,
  };
}

function toStoreError(sqlOperation: string, decodeOperation: string) {
  return (cause: unknown): SubjectAgentSessionStoreError =>
    isSubjectAgentThreadNotFoundError(cause)
      ? cause
      : Schema.isSchemaError(cause)
        ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause)
        : toPersistenceSqlError(sqlOperation)(cause);
}

const MAX_FORK_LINEAGE_DEPTH = 64;

export class SubjectAgentSessionStore extends Context.Service<
  SubjectAgentSessionStore,
  {
    readonly ensureThread: (input: {
      readonly providerThreadId: string;
      readonly appThreadId?: string | null;
      readonly providerInstanceId: string;
      readonly cwd: string;
      readonly modelId: string;
    }) => Effect.Effect<SubjectAgentThreadRecord, SubjectAgentSessionStoreError>;
    readonly getThread: (
      providerThreadId: string,
    ) => Effect.Effect<SubjectAgentThreadRecord | null, SubjectAgentSessionStoreError>;
    readonly appendMessages: (input: {
      readonly providerThreadId: string;
      readonly turnOrdinal: number;
      readonly messages: ReadonlyArray<SubjectAgentStoredMessageInput>;
    }) => Effect.Effect<ReadonlyArray<SubjectAgentStoredMessage>, SubjectAgentSessionStoreError>;
    readonly readMessages: (input: {
      readonly providerThreadId: string;
      readonly upToTurnOrdinal?: number;
      readonly includeCompacted?: boolean;
    }) => Effect.Effect<SubjectAgentReadMessagesResult, SubjectAgentSessionStoreError>;
    readonly rollbackToTurnOrdinal: (input: {
      readonly providerThreadId: string;
      readonly targetTurnOrdinal: number;
    }) => Effect.Effect<void, SubjectAgentSessionStoreError>;
    readonly forkThread: (input: {
      readonly sourceProviderThreadId: string;
      readonly targetProviderThreadId: string;
      readonly targetAppThreadId?: string | null;
      readonly upToTurnOrdinal?: number;
    }) => Effect.Effect<SubjectAgentThreadRecord, SubjectAgentSessionStoreError>;
    readonly markCompacted: (input: {
      readonly providerThreadId: string;
      readonly upToTurnOrdinal: number;
      readonly summary: string;
    }) => Effect.Effect<void, SubjectAgentSessionStoreError>;
  }
>()("thesubject/provider/SubjectAgentSessionStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const selectThread = Effect.fnUntraced(function* (providerThreadId: string) {
    const rows = yield* sql`
      SELECT
        provider_thread_id,
        app_thread_id,
        provider_instance_id,
        cwd,
        model_id,
        forked_from_thread_id,
        forked_up_to_turn_ordinal,
        compacted_summary,
        compacted_up_to_turn_ordinal,
        compacted_at,
        created_at,
        updated_at
      FROM subject_agent_threads
      WHERE provider_thread_id = ${providerThreadId}
      LIMIT 1
    `;
    const first = rows[0];
    return first === undefined ? null : toThreadRecord(first);
  });

  const maxTurnOrdinalInLineage = Effect.fnUntraced(function* (
    rootThread: SubjectAgentThreadRecord,
  ) {
    let maxTurn = 0;
    let current: SubjectAgentThreadRecord | null = rootThread;
    let ceiling: number | null = null;
    const visited = new Set<string>();

    while (current !== null && visited.size < MAX_FORK_LINEAGE_DEPTH) {
      if (visited.has(current.providerThreadId)) break;
      visited.add(current.providerThreadId);

      const rows =
        ceiling === null
          ? yield* sql<{ readonly max_turn: number | null }>`
              SELECT MAX(turn_ordinal) AS max_turn
              FROM subject_agent_messages
              WHERE provider_thread_id = ${current.providerThreadId}
            `
          : yield* sql<{ readonly max_turn: number | null }>`
              SELECT MAX(turn_ordinal) AS max_turn
              FROM subject_agent_messages
              WHERE provider_thread_id = ${current.providerThreadId}
                AND turn_ordinal <= ${ceiling}
            `;
      const sliceMax = rows[0]?.max_turn;
      if (sliceMax !== null && sliceMax !== undefined && sliceMax > maxTurn) {
        maxTurn = sliceMax;
      }
      if (current.forkedFromThreadId === null) break;
      const nextCeiling: number | null =
        current.forkedUpToTurnOrdinal === null
          ? ceiling
          : ceiling === null
            ? current.forkedUpToTurnOrdinal
            : Math.min(ceiling, current.forkedUpToTurnOrdinal);
      ceiling = nextCeiling;
      current = yield* selectThread(current.forkedFromThreadId);
    }

    return maxTurn;
  });

  const collectLineageSlices = Effect.fnUntraced(function* (
    rootThread: SubjectAgentThreadRecord,
    upToTurnOrdinal: number | undefined,
  ) {
    const slices: Array<{
      readonly providerThreadId: string;
      readonly maxOrdinal: number | null;
      readonly minOrdinalExclusive: number | null;
    }> = [];
    let current: SubjectAgentThreadRecord | null = rootThread;
    let ceiling: number | null = upToTurnOrdinal ?? null;
    const visited = new Set<string>();

    while (current !== null && visited.size < MAX_FORK_LINEAGE_DEPTH) {
      if (visited.has(current.providerThreadId)) break;
      visited.add(current.providerThreadId);

      const minOrdinalExclusive =
        current.forkedFromThreadId !== null && current.forkedUpToTurnOrdinal !== null
          ? current.forkedUpToTurnOrdinal
          : null;
      slices.push({
        providerThreadId: current.providerThreadId,
        maxOrdinal: ceiling,
        minOrdinalExclusive,
      });

      if (current.forkedFromThreadId === null) break;
      ceiling =
        current.forkedUpToTurnOrdinal === null
          ? ceiling
          : ceiling === null
            ? current.forkedUpToTurnOrdinal
            : Math.min(ceiling, current.forkedUpToTurnOrdinal);
      current = yield* selectThread(current.forkedFromThreadId);
    }

    return slices.reverse();
  });

  return SubjectAgentSessionStore.of({
    ensureThread: Effect.fn("SubjectAgentSessionStore.ensureThread")(function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              INSERT INTO subject_agent_threads (
                provider_thread_id,
                app_thread_id,
                provider_instance_id,
                cwd,
                model_id,
                created_at,
                updated_at
              )
              VALUES (
                ${input.providerThreadId},
                ${input.appThreadId ?? null},
                ${input.providerInstanceId},
                ${input.cwd},
                ${input.modelId},
                ${now},
                ${now}
              )
              ON CONFLICT (provider_thread_id)
              DO UPDATE SET
                app_thread_id = COALESCE(excluded.app_thread_id, subject_agent_threads.app_thread_id),
                cwd = excluded.cwd,
                model_id = excluded.model_id,
                updated_at = excluded.updated_at
            `;
            const record = yield* selectThread(input.providerThreadId);
            if (record === null) {
              return yield* new SubjectAgentThreadNotFoundError({
                providerThreadId: input.providerThreadId,
              });
            }
            return record;
          }),
        )
        .pipe(Effect.mapError(toStoreError("ensureThread", "SubjectAgentThreadRecord")));
    }),

    getThread: Effect.fn("SubjectAgentSessionStore.getThread")(function (providerThreadId) {
      return selectThread(providerThreadId).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(toStoreError("getThread", "SubjectAgentThreadRecord")),
      );
    }),

    appendMessages: Effect.fn("SubjectAgentSessionStore.appendMessages")(function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const thread = yield* selectThread(input.providerThreadId);
            if (thread === null) {
              return yield* new SubjectAgentThreadNotFoundError({
                providerThreadId: input.providerThreadId,
              });
            }
            if (input.messages.length === 0) {
              return [];
            }

            const maxRows = yield* sql<{ readonly max_seq: number | null }>`
              SELECT MAX(seq) AS max_seq
              FROM subject_agent_messages
              WHERE provider_thread_id = ${input.providerThreadId}
                AND turn_ordinal = ${input.turnOrdinal}
            `;
            let nextSeq = (maxRows[0]?.max_seq ?? -1) + 1;
            const inserted: Array<SubjectAgentStoredMessage> = [];

            for (const message of input.messages) {
              const seq = nextSeq++;
              const tokenEstimate = Math.max(0, Math.trunc(message.tokenEstimate ?? 0));
              const rows = yield* sql`
                INSERT INTO subject_agent_messages (
                  provider_thread_id,
                  turn_ordinal,
                  seq,
                  role,
                  content_json,
                  token_estimate,
                  created_at
                )
                VALUES (
                  ${input.providerThreadId},
                  ${input.turnOrdinal},
                  ${seq},
                  ${message.role},
                  ${message.contentJson},
                  ${tokenEstimate},
                  ${now}
                )
                RETURNING
                  id,
                  provider_thread_id,
                  turn_ordinal,
                  seq,
                  role,
                  content_json,
                  token_estimate,
                  created_at
              `;
              inserted.push(toStoredMessage(rows[0]));
            }

            yield* sql`
              UPDATE subject_agent_threads
              SET updated_at = ${now}
              WHERE provider_thread_id = ${input.providerThreadId}
            `;

            return inserted;
          }),
        )
        .pipe(Effect.mapError(toStoreError("appendMessages", "SubjectAgentStoredMessage")));
    }),

    readMessages: Effect.fn("SubjectAgentSessionStore.readMessages")(function* (input) {
      return yield* Effect.gen(function* () {
        const thread = yield* selectThread(input.providerThreadId);
        if (thread === null) {
          return {
            compactedSummary: null,
            compactedUpToTurnOrdinal: null,
            messages: [],
          };
        }

        const includeCompacted = input.includeCompacted === true;
        const compactedFloor =
          !includeCompacted && thread.compactedUpToTurnOrdinal !== null
            ? thread.compactedUpToTurnOrdinal
            : null;
        const slices = yield* collectLineageSlices(thread, input.upToTurnOrdinal);
        const messages: Array<SubjectAgentStoredMessage> = [];

        for (const slice of slices) {
          const minExclusive =
            compactedFloor !== null && slice.minOrdinalExclusive !== null
              ? Math.max(compactedFloor, slice.minOrdinalExclusive)
              : (compactedFloor ?? slice.minOrdinalExclusive);
          const rows =
            slice.maxOrdinal !== null && minExclusive !== null
              ? yield* sql`
                  SELECT
                    id,
                    provider_thread_id,
                    turn_ordinal,
                    seq,
                    role,
                    content_json,
                    token_estimate,
                    created_at
                  FROM subject_agent_messages
                  WHERE provider_thread_id = ${slice.providerThreadId}
                    AND turn_ordinal > ${minExclusive}
                    AND turn_ordinal <= ${slice.maxOrdinal}
                  ORDER BY turn_ordinal ASC, seq ASC
                `
              : slice.maxOrdinal !== null
                ? yield* sql`
                    SELECT
                      id,
                      provider_thread_id,
                      turn_ordinal,
                      seq,
                      role,
                      content_json,
                      token_estimate,
                      created_at
                    FROM subject_agent_messages
                    WHERE provider_thread_id = ${slice.providerThreadId}
                      AND turn_ordinal <= ${slice.maxOrdinal}
                    ORDER BY turn_ordinal ASC, seq ASC
                  `
                : minExclusive !== null
                  ? yield* sql`
                      SELECT
                        id,
                        provider_thread_id,
                        turn_ordinal,
                        seq,
                        role,
                        content_json,
                        token_estimate,
                        created_at
                      FROM subject_agent_messages
                      WHERE provider_thread_id = ${slice.providerThreadId}
                        AND turn_ordinal > ${minExclusive}
                      ORDER BY turn_ordinal ASC, seq ASC
                    `
                  : yield* sql`
                      SELECT
                        id,
                        provider_thread_id,
                        turn_ordinal,
                        seq,
                        role,
                        content_json,
                        token_estimate,
                        created_at
                      FROM subject_agent_messages
                      WHERE provider_thread_id = ${slice.providerThreadId}
                      ORDER BY turn_ordinal ASC, seq ASC
                    `;
          for (const row of rows) {
            messages.push(toStoredMessage(row));
          }
        }

        messages.sort((left, right) =>
          left.turnOrdinal !== right.turnOrdinal
            ? left.turnOrdinal - right.turnOrdinal
            : left.seq - right.seq,
        );

        return {
          compactedSummary: includeCompacted ? null : thread.compactedSummary,
          compactedUpToTurnOrdinal: includeCompacted ? null : thread.compactedUpToTurnOrdinal,
          messages,
        };
      }).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(toStoreError("readMessages", "SubjectAgentStoredMessage")),
      );
    }),

    rollbackToTurnOrdinal: Effect.fn("SubjectAgentSessionStore.rollbackToTurnOrdinal")(
      function* (input) {
        const now = DateTime.formatIso(yield* DateTime.now);
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const thread = yield* selectThread(input.providerThreadId);
              if (thread === null) return;

              // Preserve O(1) forked children that still point to turns above targetTurnOrdinal.
              const children = yield* sql`
              SELECT
                provider_thread_id,
                app_thread_id,
                provider_instance_id,
                cwd,
                model_id,
                forked_from_thread_id,
                forked_up_to_turn_ordinal,
                compacted_summary,
                compacted_up_to_turn_ordinal,
                compacted_at,
                created_at,
                updated_at
              FROM subject_agent_threads
              WHERE forked_from_thread_id = ${input.providerThreadId}
                AND (forked_up_to_turn_ordinal IS NULL OR forked_up_to_turn_ordinal > ${input.targetTurnOrdinal})
            `;
              for (const rawChild of children) {
                const child = toThreadRecord(rawChild);
                const rowsToPreserve =
                  child.forkedUpToTurnOrdinal !== null
                    ? yield* sql`
                      SELECT turn_ordinal, seq, role, content_json, token_estimate, created_at
                      FROM subject_agent_messages
                      WHERE provider_thread_id = ${input.providerThreadId}
                        AND turn_ordinal > ${input.targetTurnOrdinal}
                        AND turn_ordinal <= ${child.forkedUpToTurnOrdinal}
                      ORDER BY turn_ordinal ASC, seq ASC
                    `
                    : yield* sql`
                      SELECT turn_ordinal, seq, role, content_json, token_estimate, created_at
                      FROM subject_agent_messages
                      WHERE provider_thread_id = ${input.providerThreadId}
                        AND turn_ordinal > ${input.targetTurnOrdinal}
                      ORDER BY turn_ordinal ASC, seq ASC
                    `;
                for (const rawRow of rowsToPreserve) {
                  const row = rawRow as {
                    readonly turn_ordinal: number;
                    readonly seq: number;
                    readonly role: string;
                    readonly content_json: string;
                    readonly token_estimate: number;
                    readonly created_at: string;
                  };
                  yield* sql`
                  INSERT OR IGNORE INTO subject_agent_messages (
                    provider_thread_id,
                    turn_ordinal,
                    seq,
                    role,
                    content_json,
                    token_estimate,
                    created_at
                  )
                  VALUES (
                    ${child.providerThreadId},
                    ${row.turn_ordinal},
                    ${row.seq},
                    ${row.role},
                    ${row.content_json},
                    ${row.token_estimate},
                    ${row.created_at}
                  )
                `;
                }
                yield* sql`
                UPDATE subject_agent_threads
                SET forked_up_to_turn_ordinal = ${input.targetTurnOrdinal},
                    updated_at = ${now}
                WHERE provider_thread_id = ${child.providerThreadId}
              `;
              }

              yield* sql`
              DELETE FROM subject_agent_messages
              WHERE provider_thread_id = ${input.providerThreadId}
                AND turn_ordinal > ${input.targetTurnOrdinal}
            `;

              const clampForkCeiling =
                thread.forkedFromThreadId !== null &&
                (thread.forkedUpToTurnOrdinal === null ||
                  thread.forkedUpToTurnOrdinal > input.targetTurnOrdinal);
              const clearCompaction =
                thread.compactedUpToTurnOrdinal !== null &&
                thread.compactedUpToTurnOrdinal > input.targetTurnOrdinal;

              yield* sql`
              UPDATE subject_agent_threads
              SET forked_up_to_turn_ordinal = ${clampForkCeiling ? input.targetTurnOrdinal : thread.forkedUpToTurnOrdinal},
                  compacted_summary = ${clearCompaction ? null : thread.compactedSummary},
                  compacted_up_to_turn_ordinal = ${clearCompaction ? null : thread.compactedUpToTurnOrdinal},
                  compacted_at = ${clearCompaction ? null : thread.compactedAt},
                  updated_at = ${now}
              WHERE provider_thread_id = ${input.providerThreadId}
            `;
            }),
          )
          .pipe(Effect.mapError(toStoreError("rollbackToTurnOrdinal", "SubjectAgentThreadRecord")));
      },
    ),

    forkThread: Effect.fn("SubjectAgentSessionStore.forkThread")(function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const source = yield* selectThread(input.sourceProviderThreadId);
            if (source === null) {
              return yield* new SubjectAgentThreadNotFoundError({
                providerThreadId: input.sourceProviderThreadId,
              });
            }

            const upToTurnOrdinal =
              input.upToTurnOrdinal ?? (yield* maxTurnOrdinalInLineage(source));
            const inheritCompaction =
              source.compactedSummary !== null &&
              source.compactedUpToTurnOrdinal !== null &&
              source.compactedUpToTurnOrdinal <= upToTurnOrdinal;

            // O(1) fork: insert a single lineage row referencing source up to the fork turn ordinal.
            yield* sql`
              INSERT INTO subject_agent_threads (
                provider_thread_id,
                app_thread_id,
                provider_instance_id,
                cwd,
                model_id,
                forked_from_thread_id,
                forked_up_to_turn_ordinal,
                compacted_summary,
                compacted_up_to_turn_ordinal,
                compacted_at,
                created_at,
                updated_at
              )
              VALUES (
                ${input.targetProviderThreadId},
                ${input.targetAppThreadId ?? null},
                ${source.providerInstanceId},
                ${source.cwd},
                ${source.modelId},
                ${source.providerThreadId},
                ${upToTurnOrdinal},
                ${inheritCompaction ? source.compactedSummary : null},
                ${inheritCompaction ? source.compactedUpToTurnOrdinal : null},
                ${inheritCompaction ? source.compactedAt : null},
                ${now},
                ${now}
              )
            `;

            const forked = yield* selectThread(input.targetProviderThreadId);
            if (forked === null) {
              return yield* new SubjectAgentThreadNotFoundError({
                providerThreadId: input.targetProviderThreadId,
              });
            }
            return forked;
          }),
        )
        .pipe(Effect.mapError(toStoreError("forkThread", "SubjectAgentThreadRecord")));
    }),

    markCompacted: Effect.fn("SubjectAgentSessionStore.markCompacted")(function* (input) {
      const now = DateTime.formatIso(yield* DateTime.now);
      yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const thread = yield* selectThread(input.providerThreadId);
            if (thread === null) {
              return yield* new SubjectAgentThreadNotFoundError({
                providerThreadId: input.providerThreadId,
              });
            }
            yield* sql`
              UPDATE subject_agent_threads
              SET compacted_summary = ${input.summary},
                  compacted_up_to_turn_ordinal = ${input.upToTurnOrdinal},
                  compacted_at = ${now},
                  updated_at = ${now}
              WHERE provider_thread_id = ${input.providerThreadId}
            `;
          }),
        )
        .pipe(Effect.mapError(toStoreError("markCompacted", "SubjectAgentThreadRecord")));
    }),
  });
});

export const layer = Layer.effect(SubjectAgentSessionStore, make);
