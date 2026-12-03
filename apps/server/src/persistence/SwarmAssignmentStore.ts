import {
  SwarmWorkerAssignment,
  SwarmWorkerRole,
  SwarmWorkerState,
  TrimmedNonEmptyString,
} from "@thesubject/contracts";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { PersistenceDecodeError, PersistenceSqlError } from "./Errors.ts";

export type SwarmAssignmentStoreError = PersistenceSqlError | PersistenceDecodeError;

const OwnerFilesJson = Schema.fromJsonString(Schema.Array(Schema.String));

const AssignmentRow = Schema.Struct({
  swarmSessionId: TrimmedNonEmptyString,
  workerId: TrimmedNonEmptyString,
  commandId: Schema.NullOr(TrimmedNonEmptyString),
  name: Schema.NullOr(TrimmedNonEmptyString),
  role: Schema.NullOr(SwarmWorkerRole),
  wave: Schema.NullOr(Schema.String),
  modelTier: Schema.NullOr(Schema.String),
  brief: Schema.NullOr(Schema.String),
  ownerFiles: Schema.NullOr(OwnerFilesJson),
  state: Schema.NullOr(SwarmWorkerState),
  remoteEnvironmentId: Schema.NullOr(TrimmedNonEmptyString),
  remoteThreadId: Schema.NullOr(TrimmedNonEmptyString),
  assignedAt: Schema.String,
  updatedAt: Schema.String,
});
type AssignmentRow = typeof AssignmentRow.Type;

const SessionKey = Schema.Struct({
  swarmSessionId: TrimmedNonEmptyString,
});

const WorkerKey = Schema.Struct({
  swarmSessionId: TrimmedNonEmptyString,
  workerId: TrimmedNonEmptyString,
});

const CommandKey = Schema.Struct({
  swarmSessionId: TrimmedNonEmptyString,
  commandId: TrimmedNonEmptyString,
});

const rowToAssignment = (row: AssignmentRow): SwarmWorkerAssignment => ({
  swarmSessionId: row.swarmSessionId,
  workerId: row.workerId,
  ...(row.commandId === null ? {} : { commandId: row.commandId }),
  ...(row.name === null ? {} : { name: row.name }),
  ...(row.role === null ? {} : { role: row.role }),
  ...(row.wave === null ? {} : { wave: row.wave }),
  ...(row.modelTier === null ? {} : { modelTier: row.modelTier }),
  ...(row.brief === null ? {} : { brief: row.brief }),
  ...(row.ownerFiles === null ? {} : { ownerFiles: row.ownerFiles }),
  ...(row.state === null ? {} : { state: row.state }),
  ...(row.remoteEnvironmentId === null ? {} : { remoteEnvironmentId: row.remoteEnvironmentId }),
  ...(row.remoteThreadId === null ? {} : { remoteThreadId: row.remoteThreadId }),
  assignedAt: row.assignedAt,
  updatedAt: row.updatedAt,
});

const toStoreError = (sqlOperation: string, decodeOperation: string) => {
  return (cause: unknown): SwarmAssignmentStoreError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause)
      : new PersistenceSqlError({ operation: sqlOperation, cause });
};

const ASSIGNMENT_COLUMNS = `
  swarm_session_id AS "swarmSessionId",
  worker_id AS "workerId",
  command_id AS "commandId",
  name AS "name",
  role AS "role",
  wave AS "wave",
  model_tier AS "modelTier",
  brief AS "brief",
  owner_files_json AS "ownerFiles",
  state AS "state",
  remote_environment_id AS "remoteEnvironmentId",
  remote_thread_id AS "remoteThreadId",
  assigned_at AS "assignedAt",
  updated_at AS "updatedAt"
`;

export class SwarmAssignmentStore extends Context.Service<
  SwarmAssignmentStore,
  {
    readonly upsert: (
      assignment: SwarmWorkerAssignment,
    ) => Effect.Effect<SwarmWorkerAssignment, SwarmAssignmentStoreError>;
    readonly get: (
      swarmSessionId: string,
      workerId: string,
    ) => Effect.Effect<Option.Option<SwarmWorkerAssignment>, SwarmAssignmentStoreError>;
    readonly getAll: (
      swarmSessionId: string,
    ) => Effect.Effect<ReadonlyArray<SwarmWorkerAssignment>, SwarmAssignmentStoreError>;
    readonly listAll: () => Effect.Effect<
      ReadonlyArray<SwarmWorkerAssignment>,
      SwarmAssignmentStoreError
    >;
    readonly updateWave: (input: {
      readonly swarmSessionId: string;
      readonly workerId: string;
      readonly wave: string;
      readonly updatedAt: string;
    }) => Effect.Effect<Option.Option<SwarmWorkerAssignment>, SwarmAssignmentStoreError>;
    readonly delete: (
      swarmSessionId: string,
      workerId: string,
    ) => Effect.Effect<void, SwarmAssignmentStoreError>;
    readonly deleteAll: (swarmSessionId: string) => Effect.Effect<void, SwarmAssignmentStoreError>;
  }
>()("thesubject/persistence/SwarmAssignmentStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const encodeOwnerFiles = Schema.encodeEffect(OwnerFilesJson);
  const decodeAssignment = Schema.decodeUnknownEffect(SwarmWorkerAssignment);

  const findByWorker = SqlSchema.findOneOption({
    Request: WorkerKey,
    Result: AssignmentRow,
    execute: ({ swarmSessionId, workerId }) => sql`
      SELECT ${sql.literal(ASSIGNMENT_COLUMNS)}
      FROM swarm_assignments
      WHERE swarm_session_id = ${swarmSessionId} AND worker_id = ${workerId}
    `,
  });

  const findByCommand = SqlSchema.findOneOption({
    Request: CommandKey,
    Result: AssignmentRow,
    execute: ({ swarmSessionId, commandId }) => sql`
      SELECT ${sql.literal(ASSIGNMENT_COLUMNS)}
      FROM swarm_assignments
      WHERE swarm_session_id = ${swarmSessionId} AND command_id = ${commandId}
    `,
  });

  const findAllBySession = SqlSchema.findAll({
    Request: SessionKey,
    Result: AssignmentRow,
    execute: ({ swarmSessionId }) => sql`
      SELECT ${sql.literal(ASSIGNMENT_COLUMNS)}
      FROM swarm_assignments
      WHERE swarm_session_id = ${swarmSessionId}
      ORDER BY assigned_at ASC, worker_id ASC
    `,
  });

  const findAllRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: AssignmentRow,
    execute: () => sql`
      SELECT ${sql.literal(ASSIGNMENT_COLUMNS)}
      FROM swarm_assignments
      ORDER BY assigned_at ASC, worker_id ASC
    `,
  });

  return SwarmAssignmentStore.of({
    upsert: Effect.fn("SwarmAssignmentStore.upsert")(function* (assignment) {
      const normalized = yield* decodeAssignment(assignment).pipe(
        Effect.mapError((cause) =>
          PersistenceDecodeError.fromSchemaError("SwarmWorkerAssignment", cause),
        ),
      );
      const ownerFilesJson =
        normalized.ownerFiles === undefined
          ? null
          : yield* encodeOwnerFiles(normalized.ownerFiles).pipe(
              Effect.mapError((cause) =>
                PersistenceDecodeError.fromSchemaError("SwarmWorkerAssignment.ownerFiles", cause),
              ),
            );

      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            if (normalized.commandId !== undefined) {
              const existingByCommand = yield* findByCommand({
                swarmSessionId: normalized.swarmSessionId,
                commandId: normalized.commandId,
              });
              if (Option.isSome(existingByCommand)) {
                return rowToAssignment(existingByCommand.value);
              }
            }

            const existingByWorker = yield* findByWorker({
              swarmSessionId: normalized.swarmSessionId,
              workerId: normalized.workerId,
            });
            if (Option.isSome(existingByWorker)) {
              return rowToAssignment(existingByWorker.value);
            }

            yield* sql`
              INSERT INTO swarm_assignments (
                swarm_session_id,
                worker_id,
                command_id,
                name,
                role,
                wave,
                model_tier,
                brief,
                owner_files_json,
                state,
                remote_environment_id,
                remote_thread_id,
                assigned_at,
                updated_at
              )
              VALUES (
                ${normalized.swarmSessionId},
                ${normalized.workerId},
                ${normalized.commandId ?? null},
                ${normalized.name ?? null},
                ${normalized.role ?? null},
                ${normalized.wave ?? null},
                ${normalized.modelTier ?? null},
                ${normalized.brief ?? null},
                ${ownerFilesJson},
                ${normalized.state ?? null},
                ${normalized.remoteEnvironmentId ?? null},
                ${normalized.remoteThreadId ?? null},
                ${normalized.assignedAt},
                ${normalized.updatedAt}
              )
            `;

            const inserted = yield* findByWorker({
              swarmSessionId: normalized.swarmSessionId,
              workerId: normalized.workerId,
            });
            return Option.isSome(inserted) ? rowToAssignment(inserted.value) : normalized;
          }),
        )
        .pipe(Effect.mapError(toStoreError("upsertSwarmAssignment", "SwarmWorkerAssignment")));
    }),

    get: Effect.fn("SwarmAssignmentStore.get")(function (swarmSessionId, workerId) {
      return findByWorker({ swarmSessionId, workerId }).pipe(
        NodeSqliteClient.readOnly,
        Effect.map(Option.map(rowToAssignment)),
        Effect.mapError(toStoreError("getSwarmAssignment", "SwarmWorkerAssignment")),
      );
    }),

    getAll: Effect.fn("SwarmAssignmentStore.getAll")(function (swarmSessionId) {
      return findAllBySession({ swarmSessionId }).pipe(
        NodeSqliteClient.readOnly,
        Effect.map((rows) => rows.map(rowToAssignment)),
        Effect.mapError(toStoreError("getAllSwarmAssignments", "SwarmWorkerAssignment")),
      );
    }),

    listAll: Effect.fn("SwarmAssignmentStore.listAll")(function () {
      return findAllRows(undefined).pipe(
        NodeSqliteClient.readOnly,
        Effect.map((rows) => rows.map(rowToAssignment)),
        Effect.mapError(toStoreError("listAllSwarmAssignments", "SwarmWorkerAssignment")),
      );
    }),

    updateWave: Effect.fn("SwarmAssignmentStore.updateWave")(function* ({
      swarmSessionId,
      workerId,
      wave,
      updatedAt,
    }) {
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* sql`
              UPDATE swarm_assignments
              SET wave = ${wave}, updated_at = ${updatedAt}
              WHERE swarm_session_id = ${swarmSessionId} AND worker_id = ${workerId}
            `;
            const row = yield* findByWorker({ swarmSessionId, workerId });
            return Option.map(row, rowToAssignment);
          }),
        )
        .pipe(Effect.mapError(toStoreError("updateSwarmAssignmentWave", "SwarmWorkerAssignment")));
    }),

    delete: Effect.fn("SwarmAssignmentStore.delete")(function (swarmSessionId, workerId) {
      return sql`
        DELETE FROM swarm_assignments
        WHERE swarm_session_id = ${swarmSessionId} AND worker_id = ${workerId}
      `.pipe(
        Effect.asVoid,
        Effect.mapError(
          (cause) => new PersistenceSqlError({ operation: "deleteSwarmAssignment", cause }),
        ),
      );
    }),

    deleteAll: Effect.fn("SwarmAssignmentStore.deleteAll")(function (swarmSessionId) {
      return sql`
        DELETE FROM swarm_assignments
        WHERE swarm_session_id = ${swarmSessionId}
      `.pipe(
        Effect.asVoid,
        Effect.mapError(
          (cause) => new PersistenceSqlError({ operation: "deleteAllSwarmAssignments", cause }),
        ),
      );
    }),
  });
});

export const layer = Layer.effect(SwarmAssignmentStore, make);
