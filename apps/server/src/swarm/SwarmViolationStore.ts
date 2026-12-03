import { SwarmScopeViolation } from "@thesubject/contracts";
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

export type SwarmViolationStoreError = PersistenceSqlError | PersistenceDecodeError;

const DEFAULT_GET_ALL_LIMIT = 500;

const OwnerFilesJson = Schema.fromJsonString(Schema.Array(Schema.String));

const SwarmViolationDbRow = Schema.Struct({
  workerId: Schema.String,
  filePath: Schema.String,
  ownerFiles: OwnerFilesJson,
  violationType: Schema.String,
  detectedAt: Schema.String,
  guardRunId: Schema.String,
  swarmSessionId: Schema.NullOr(Schema.String),
  wave: Schema.NullOr(Schema.String),
});
type SwarmViolationDbRow = typeof SwarmViolationDbRow.Type;

const ViolationKeyInput = Schema.Struct({
  workerId: Schema.String,
  filePath: Schema.String,
  guardRunId: Schema.String,
});

const WorkerIdInput = Schema.Struct({
  workerId: Schema.String,
});

const GetAllInput = Schema.Struct({
  swarmSessionId: Schema.UndefinedOr(Schema.String),
  limit: Schema.Number,
});

const encodeViolation = Schema.encodeEffect(SwarmScopeViolation);
const decodeViolation = Schema.decodeUnknownEffect(SwarmScopeViolation);
const encodeOwnerFilesJson = Schema.encodeEffect(OwnerFilesJson);

function toViolationStoreError(sqlOperation: string, decodeOperation: string) {
  return (cause: unknown): SwarmViolationStoreError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause)
      : toPersistenceSqlError(sqlOperation)(cause);
}

function decodeViolationDbRow(
  operation: string,
  row: SwarmViolationDbRow,
): Effect.Effect<SwarmScopeViolation, PersistenceDecodeError> {
  return decodeViolation({
    workerId: row.workerId,
    filePath: row.filePath,
    ownerFiles: row.ownerFiles,
    violationType: row.violationType,
    detectedAt: row.detectedAt,
    guardRunId: row.guardRunId,
    ...(row.swarmSessionId !== null ? { swarmSessionId: row.swarmSessionId } : {}),
    ...(row.wave !== null ? { wave: row.wave } : {}),
  }).pipe(Effect.mapError((cause) => PersistenceDecodeError.fromSchemaError(operation, cause)));
}

export class SwarmViolationStore extends Context.Service<
  SwarmViolationStore,
  {
    readonly upsert: (
      violation: SwarmScopeViolation,
    ) => Effect.Effect<SwarmScopeViolation, SwarmViolationStoreError>;
    readonly get: (
      workerId: string,
      filePath: string,
      guardRunId: string,
    ) => Effect.Effect<Option.Option<SwarmScopeViolation>, SwarmViolationStoreError>;
    readonly getByWorker: (
      workerId: string,
    ) => Effect.Effect<ReadonlyArray<SwarmScopeViolation>, SwarmViolationStoreError>;
    readonly getAll: (
      swarmSessionId?: string,
      limit?: number,
    ) => Effect.Effect<ReadonlyArray<SwarmScopeViolation>, SwarmViolationStoreError>;
  }
>()("thesubject/swarm/SwarmViolationStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const findOneRow = SqlSchema.findOneOption({
    Request: ViolationKeyInput,
    Result: SwarmViolationDbRow,
    execute: ({ workerId, filePath, guardRunId }) =>
      sql`
        SELECT
          worker_id AS "workerId",
          file_path AS "filePath",
          owner_files_json AS "ownerFiles",
          violation_type AS "violationType",
          detected_at AS "detectedAt",
          guard_run_id AS "guardRunId",
          swarm_session_id AS "swarmSessionId",
          wave AS "wave"
        FROM swarm_violations
        WHERE worker_id = ${workerId}
          AND file_path = ${filePath}
          AND guard_run_id = ${guardRunId}
      `,
  });

  const findRowsByWorker = SqlSchema.findAll({
    Request: WorkerIdInput,
    Result: SwarmViolationDbRow,
    execute: ({ workerId }) =>
      sql`
        SELECT
          worker_id AS "workerId",
          file_path AS "filePath",
          owner_files_json AS "ownerFiles",
          violation_type AS "violationType",
          detected_at AS "detectedAt",
          guard_run_id AS "guardRunId",
          swarm_session_id AS "swarmSessionId",
          wave AS "wave"
        FROM swarm_violations
        WHERE worker_id = ${workerId}
        ORDER BY detected_at DESC, file_path ASC, guard_run_id ASC
      `,
  });

  const findAllRows = SqlSchema.findAll({
    Request: GetAllInput,
    Result: SwarmViolationDbRow,
    execute: ({ swarmSessionId, limit }) =>
      swarmSessionId === undefined
        ? sql`
            SELECT
              worker_id AS "workerId",
              file_path AS "filePath",
              owner_files_json AS "ownerFiles",
              violation_type AS "violationType",
              detected_at AS "detectedAt",
              guard_run_id AS "guardRunId",
              swarm_session_id AS "swarmSessionId",
              wave AS "wave"
            FROM swarm_violations
            ORDER BY detected_at DESC, worker_id ASC, file_path ASC, guard_run_id ASC
            LIMIT ${limit}
          `
        : sql`
            SELECT
              worker_id AS "workerId",
              file_path AS "filePath",
              owner_files_json AS "ownerFiles",
              violation_type AS "violationType",
              detected_at AS "detectedAt",
              guard_run_id AS "guardRunId",
              swarm_session_id AS "swarmSessionId",
              wave AS "wave"
            FROM swarm_violations
            WHERE swarm_session_id = ${swarmSessionId}
            ORDER BY detected_at DESC, worker_id ASC, file_path ASC, guard_run_id ASC
            LIMIT ${limit}
          `,
  });

  const upsert: SwarmViolationStore["Service"]["upsert"] = Effect.fn("SwarmViolationStore.upsert")(
    function* (violation) {
      const encoded = yield* encodeViolation(violation).pipe(
        Effect.mapError((cause) =>
          PersistenceDecodeError.fromSchemaError("SwarmViolationStore.upsert:encode", cause),
        ),
      );
      const ownerFilesJson = yield* encodeOwnerFilesJson(encoded.ownerFiles).pipe(
        Effect.mapError((cause) =>
          PersistenceDecodeError.fromSchemaError(
            "SwarmViolationStore.upsert:encodeOwnerFiles",
            cause,
          ),
        ),
      );
      yield* sql`
        INSERT INTO swarm_violations (
          worker_id,
          file_path,
          owner_files_json,
          violation_type,
          detected_at,
          guard_run_id,
          swarm_session_id,
          wave
        )
        VALUES (
          ${encoded.workerId},
          ${encoded.filePath},
          ${ownerFilesJson},
          ${encoded.violationType},
          ${encoded.detectedAt},
          ${encoded.guardRunId},
          ${encoded.swarmSessionId ?? null},
          ${encoded.wave ?? null}
        )
        ON CONFLICT (worker_id, file_path, guard_run_id) DO NOTHING
      `.pipe(Effect.mapError(toPersistenceSqlError("SwarmViolationStore.upsert:insert")));

      const stored = yield* findOneRow({
        workerId: encoded.workerId,
        filePath: encoded.filePath,
        guardRunId: encoded.guardRunId,
      }).pipe(
        Effect.mapError(
          toViolationStoreError(
            "SwarmViolationStore.upsert:select",
            "SwarmViolationStore.upsert:decode",
          ),
        ),
      );
      if (Option.isNone(stored)) {
        return yield* new PersistenceSqlError({
          operation: "SwarmViolationStore.upsert:select",
          detail: "Persisted violation row missing after insert",
        });
      }
      return yield* decodeViolationDbRow("SwarmViolationStore.upsert:decode", stored.value);
    },
  );

  const get: SwarmViolationStore["Service"]["get"] = Effect.fn("SwarmViolationStore.get")(
    function* (workerId, filePath, guardRunId) {
      const rowOption = yield* findOneRow({ workerId, filePath, guardRunId }).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(
          toViolationStoreError("SwarmViolationStore.get:query", "SwarmViolationStore.get:decode"),
        ),
      );
      return yield* Option.match(rowOption, {
        onNone: () => Effect.succeedNone,
        onSome: (row) =>
          decodeViolationDbRow("SwarmViolationStore.get:decode", row).pipe(Effect.asSome),
      });
    },
  );

  const getByWorker: SwarmViolationStore["Service"]["getByWorker"] = Effect.fn(
    "SwarmViolationStore.getByWorker",
  )(function* (workerId) {
    const rows = yield* findRowsByWorker({ workerId }).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toViolationStoreError(
          "SwarmViolationStore.getByWorker:query",
          "SwarmViolationStore.getByWorker:decode",
        ),
      ),
    );
    return yield* Effect.forEach(rows, (row) =>
      decodeViolationDbRow("SwarmViolationStore.getByWorker:decode", row),
    );
  });

  const getAll: SwarmViolationStore["Service"]["getAll"] = Effect.fn("SwarmViolationStore.getAll")(
    function* (swarmSessionId, limit = DEFAULT_GET_ALL_LIMIT) {
      const normalizedLimit = Math.max(1, Math.min(limit, DEFAULT_GET_ALL_LIMIT));
      const rows = yield* findAllRows({ swarmSessionId, limit: normalizedLimit }).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(
          toViolationStoreError(
            "SwarmViolationStore.getAll:query",
            "SwarmViolationStore.getAll:decode",
          ),
        ),
      );
      return yield* Effect.forEach(rows, (row) =>
        decodeViolationDbRow("SwarmViolationStore.getAll:decode", row),
      );
    },
  );

  return SwarmViolationStore.of({ upsert, get, getByWorker, getAll });
});

export const layer = Layer.effect(SwarmViolationStore, make);
