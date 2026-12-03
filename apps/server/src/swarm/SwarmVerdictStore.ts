import { SwarmVerdictRecord } from "@thesubject/contracts";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import {
  PersistenceDecodeError,
  PersistenceSqlError,
  toPersistenceSqlError,
} from "../persistence/Errors.ts";

export type SwarmVerdictStoreError = PersistenceSqlError | PersistenceDecodeError;

const DEFAULT_GET_ALL_LIMIT = 500;

const SwarmVerdictDbRow = Schema.Struct({
  workerId: Schema.String,
  round: Schema.Number,
  verdict: Schema.String,
  reviewerId: Schema.String,
  timestamp: Schema.String,
  reasoning: Schema.NullOr(Schema.String),
  wave: Schema.NullOr(Schema.String),
  modelTier: Schema.NullOr(Schema.String),
});
type SwarmVerdictDbRow = typeof SwarmVerdictDbRow.Type;

const WorkerRoundInput = Schema.Struct({
  workerId: Schema.String,
  round: Schema.Number,
});

const WorkerIdInput = Schema.Struct({
  workerId: Schema.String,
});

const GetAllInput = Schema.Struct({
  swarmSessionId: Schema.UndefinedOr(Schema.String),
  limit: Schema.Number,
});

const encodeVerdictRecord = Schema.encodeEffect(SwarmVerdictRecord);
const decodeVerdictRecord = Schema.decodeUnknownEffect(SwarmVerdictRecord);

function toVerdictStoreError(sqlOperation: string, decodeOperation: string) {
  return (cause: unknown): SwarmVerdictStoreError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause)
      : toPersistenceSqlError(sqlOperation)(cause);
}

function decodeVerdictDbRow(
  operation: string,
  row: SwarmVerdictDbRow,
): Effect.Effect<SwarmVerdictRecord, PersistenceDecodeError> {
  return decodeVerdictRecord({
    workerId: row.workerId,
    round: row.round,
    verdict: row.verdict,
    reviewerId: row.reviewerId,
    timestamp: row.timestamp,
    ...(row.reasoning !== null ? { reasoning: row.reasoning } : {}),
    ...(row.wave !== null ? { wave: row.wave } : {}),
    ...(row.modelTier !== null ? { modelTier: row.modelTier } : {}),
  }).pipe(Effect.mapError((cause) => PersistenceDecodeError.fromSchemaError(operation, cause)));
}

export class SwarmVerdictStore extends Context.Service<
  SwarmVerdictStore,
  {
    readonly upsert: (
      record: SwarmVerdictRecord,
    ) => Effect.Effect<SwarmVerdictRecord, SwarmVerdictStoreError>;
    readonly get: (
      workerId: string,
      round: number,
    ) => Effect.Effect<Option.Option<SwarmVerdictRecord>, SwarmVerdictStoreError>;
    readonly getByWorker: (
      workerId: string,
    ) => Effect.Effect<ReadonlyArray<SwarmVerdictRecord>, SwarmVerdictStoreError>;
    readonly getAll: (
      swarmSessionId?: string,
      limit?: number,
    ) => Effect.Effect<ReadonlyArray<SwarmVerdictRecord>, SwarmVerdictStoreError>;
  }
>()("thesubject/swarm/SwarmVerdictStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const insertIfAbsentRow = SqlSchema.void({
    Request: SwarmVerdictRecord,
    execute: (record) =>
      sql`
        INSERT INTO swarm_verdicts (
          worker_id,
          round,
          verdict,
          reviewer_id,
          timestamp,
          reasoning,
          wave,
          model_tier
        )
        VALUES (
          ${record.workerId},
          ${record.round},
          ${record.verdict},
          ${record.reviewerId},
          ${record.timestamp},
          ${record.reasoning ?? null},
          ${record.wave ?? null},
          ${record.modelTier ?? null}
        )
        ON CONFLICT (worker_id, round) DO NOTHING
      `,
  });

  const findOneRow = SqlSchema.findOneOption({
    Request: WorkerRoundInput,
    Result: SwarmVerdictDbRow,
    execute: ({ workerId, round }) =>
      sql`
        SELECT
          worker_id AS "workerId",
          round AS "round",
          verdict AS "verdict",
          reviewer_id AS "reviewerId",
          timestamp AS "timestamp",
          reasoning AS "reasoning",
          wave AS "wave",
          model_tier AS "modelTier"
        FROM swarm_verdicts
        WHERE worker_id = ${workerId} AND round = ${round}
      `,
  });

  const findRowsByWorker = SqlSchema.findAll({
    Request: WorkerIdInput,
    Result: SwarmVerdictDbRow,
    execute: ({ workerId }) =>
      sql`
        SELECT
          worker_id AS "workerId",
          round AS "round",
          verdict AS "verdict",
          reviewer_id AS "reviewerId",
          timestamp AS "timestamp",
          reasoning AS "reasoning",
          wave AS "wave",
          model_tier AS "modelTier"
        FROM swarm_verdicts
        WHERE worker_id = ${workerId}
        ORDER BY round ASC
      `,
  });

  const findAllRows = SqlSchema.findAll({
    Request: GetAllInput,
    Result: SwarmVerdictDbRow,
    execute: ({ swarmSessionId, limit }) =>
      swarmSessionId === undefined
        ? sql`
            SELECT
              worker_id AS "workerId",
              round AS "round",
              verdict AS "verdict",
              reviewer_id AS "reviewerId",
              timestamp AS "timestamp",
              reasoning AS "reasoning",
              wave AS "wave",
              model_tier AS "modelTier"
            FROM swarm_verdicts
            ORDER BY timestamp DESC, worker_id ASC, round ASC
            LIMIT ${limit}
          `
        : sql`
            SELECT
              v.worker_id AS "workerId",
              v.round AS "round",
              v.verdict AS "verdict",
              v.reviewer_id AS "reviewerId",
              v.timestamp AS "timestamp",
              v.reasoning AS "reasoning",
              v.wave AS "wave",
              v.model_tier AS "modelTier"
            FROM swarm_verdicts AS v
            INNER JOIN swarm_assignments AS a
              ON a.worker_id = v.worker_id
            WHERE a.swarm_session_id = ${swarmSessionId}
            ORDER BY v.timestamp DESC, v.worker_id ASC, v.round ASC
            LIMIT ${limit}
          `,
  });

  const upsert: SwarmVerdictStore["Service"]["upsert"] = Effect.fn("SwarmVerdictStore.upsert")(
    function* (record) {
      const encoded = yield* encodeVerdictRecord(record).pipe(
        Effect.mapError((cause) =>
          PersistenceDecodeError.fromSchemaError("SwarmVerdictStore.upsert:encode", cause),
        ),
      );
      yield* insertIfAbsentRow(encoded).pipe(
        Effect.mapError(
          toVerdictStoreError("SwarmVerdictStore.upsert:insert", "SwarmVerdictStore.upsert:encode"),
        ),
      );
      const stored = yield* findOneRow({
        workerId: encoded.workerId,
        round: encoded.round,
      }).pipe(
        Effect.mapError(
          toVerdictStoreError("SwarmVerdictStore.upsert:select", "SwarmVerdictStore.upsert:decode"),
        ),
      );
      if (Option.isNone(stored)) {
        return yield* new PersistenceSqlError({
          operation: "SwarmVerdictStore.upsert:select",
          detail: "Persisted verdict row missing after insert",
        });
      }
      return yield* decodeVerdictDbRow("SwarmVerdictStore.upsert:decode", stored.value);
    },
  );

  const get: SwarmVerdictStore["Service"]["get"] = Effect.fn("SwarmVerdictStore.get")(
    function* (workerId, round) {
      const rowOption = yield* findOneRow({ workerId, round }).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(
          toVerdictStoreError("SwarmVerdictStore.get:query", "SwarmVerdictStore.get:decode"),
        ),
      );
      return yield* Option.match(rowOption, {
        onNone: () => Effect.succeedNone,
        onSome: (row) =>
          decodeVerdictDbRow("SwarmVerdictStore.get:decode", row).pipe(Effect.asSome),
      });
    },
  );

  const getByWorker: SwarmVerdictStore["Service"]["getByWorker"] = Effect.fn(
    "SwarmVerdictStore.getByWorker",
  )(function* (workerId) {
    const rows = yield* findRowsByWorker({ workerId }).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toVerdictStoreError(
          "SwarmVerdictStore.getByWorker:query",
          "SwarmVerdictStore.getByWorker:decode",
        ),
      ),
    );
    return yield* Effect.forEach(rows, (row) =>
      decodeVerdictDbRow("SwarmVerdictStore.getByWorker:decode", row),
    );
  });

  const getAll: SwarmVerdictStore["Service"]["getAll"] = Effect.fn("SwarmVerdictStore.getAll")(
    function* (swarmSessionId, limit = DEFAULT_GET_ALL_LIMIT) {
      const normalizedLimit = Math.max(1, Math.min(limit, DEFAULT_GET_ALL_LIMIT));
      const rows = yield* findAllRows({ swarmSessionId, limit: normalizedLimit }).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(
          toVerdictStoreError("SwarmVerdictStore.getAll:query", "SwarmVerdictStore.getAll:decode"),
        ),
      );
      return yield* Effect.forEach(rows, (row) =>
        decodeVerdictDbRow("SwarmVerdictStore.getAll:decode", row),
      );
    },
  );

  return SwarmVerdictStore.of({ upsert, get, getByWorker, getAll });
});

export const layer = Layer.effect(SwarmVerdictStore, make);
