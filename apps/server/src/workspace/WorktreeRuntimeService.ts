// @effect-diagnostics nodeBuiltinImport:off -- net.createServer is required for loopback TCP port availability probing.
import * as NodeNet from "node:net";

import {
  WORKTREE_PORT_MAX,
  WORKTREE_PORT_MIN,
  type WorktreeLeaseStatus,
  type WorktreeProvisionInput,
  type WorktreeRuntimeLease,
} from "@thesubject/contracts";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Hex from "effect/encoding/Hex";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";

import * as ServerConfig from "../config.ts";

const DEFAULT_PORT_COUNT = 4;
const encoder = new TextEncoder();
const encodePidManifestJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.Int)));

export class WorktreeProtectedPathError extends Schema.TaggedError<WorktreeProtectedPathError>()(
  "WorktreeProtectedPathError",
  { path: Schema.String },
) {
  override get message(): string {
    return `Refusing to provision worktree runtime inside protected path: ${this.path}`;
  }
}

export class WorktreePortPoolExhaustedError extends Schema.TaggedError<WorktreePortPoolExhaustedError>()(
  "WorktreePortPoolExhaustedError",
  {},
) {
  override get message(): string {
    return `No contiguous free port block remains in ${WORKTREE_PORT_MIN}..${WORKTREE_PORT_MAX}.`;
  }
}

export class WorktreeEnvNotIgnoredError extends Schema.TaggedError<WorktreeEnvNotIgnoredError>()(
  "WorktreeEnvNotIgnoredError",
  { worktreePath: Schema.String },
) {
  override get message(): string {
    return `Refusing to hydrate .env.local in ${this.worktreePath} without .gitignore ignoring .env.local.`;
  }
}

export class WorktreeLeaseNotFoundError extends Schema.TaggedError<WorktreeLeaseNotFoundError>()(
  "WorktreeLeaseNotFoundError",
  { worktreeId: Schema.String },
) {
  override get message(): string {
    return `Worktree runtime lease not found: ${this.worktreeId}`;
  }
}

export class WorktreeRuntimePersistenceError extends Schema.TaggedError<WorktreeRuntimePersistenceError>()(
  "WorktreeRuntimePersistenceError",
  { operation: Schema.String, detail: Schema.String },
) {
  override get message(): string {
    return `Worktree runtime ${this.operation} failed: ${this.detail}`;
  }
}

export interface PortProber {
  readonly isBlockFree: (portBase: number, count: number) => Effect.Effect<boolean>;
}

export class WorktreePortProber extends Context.Service<WorktreePortProber, PortProber>()(
  "thesubject/workspace/WorktreeRuntimeService/WorktreePortProber",
) {}

const probeSingleLoopbackPort = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = NodeNet.createServer();
    server.once("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });

export const layerLivePortProber = Layer.succeed(WorktreePortProber, {
  isBlockFree: Effect.fn("WorktreePortProber.isBlockFree")((portBase, count) =>
    Effect.promise(async () => {
      for (let offset = 0; offset < count; offset++) {
        if (!(await probeSingleLoopbackPort(portBase + offset))) {
          return false;
        }
      }
      return true;
    }),
  ),
});

const isEnvLocalIgnored = (gitignoreText: string): boolean =>
  gitignoreText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some(
      (line) =>
        !line.startsWith("#") && (line === ".env.local" || line === ".env.*" || line === ".env*"),
    );

export class WorktreeRuntimeService extends Context.Service<
  WorktreeRuntimeService,
  {
    readonly provision: (
      input: WorktreeProvisionInput,
    ) => Effect.Effect<
      WorktreeRuntimeLease,
      | WorktreeProtectedPathError
      | WorktreePortPoolExhaustedError
      | WorktreeEnvNotIgnoredError
      | WorktreeRuntimePersistenceError
    >;
    readonly release: (
      worktreeId: string,
    ) => Effect.Effect<
      WorktreeRuntimeLease,
      WorktreeLeaseNotFoundError | WorktreeRuntimePersistenceError
    >;
    readonly listLeases: (
      status?: WorktreeLeaseStatus,
    ) => Effect.Effect<ReadonlyArray<WorktreeRuntimeLease>, WorktreeRuntimePersistenceError>;
  }
>()("thesubject/workspace/WorktreeRuntimeService") {}

const rowToLease = (row: {
  readonly worktree_id: string;
  readonly thread_id: string;
  readonly port_base: number;
  readonly port_count: number;
  readonly env_hash: string;
  readonly pid_manifest_json: string;
  readonly status: WorktreeLeaseStatus;
  readonly created_at: string;
  readonly updated_at: string;
}): WorktreeRuntimeLease => ({
  worktreeId: row.worktree_id,
  threadId: row.thread_id,
  portBase: row.port_base,
  portCount: row.port_count,
  envHash: row.env_hash,
  pidManifestJson: row.pid_manifest_json,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const digestService = yield* Digest.Digest;
  const portProberOption = yield* Effect.serviceOption(WorktreePortProber);
  const mutex = yield* Semaphore.make(1);

  const auditDirNorm = path.resolve(config.stateDir, "audit").replace(/\\/g, "/").toLowerCase();

  const checkProtectedPath = (targetPath: string) => {
    const norm = targetPath.replace(/\\/g, "/").toLowerCase();
    if (
      norm.includes(".t3/userdata") ||
      norm.includes(".subject/userdata") ||
      norm.includes(auditDirNorm)
    ) {
      return Effect.fail(new WorktreeProtectedPathError({ path: targetPath }));
    }
    return Effect.void;
  };

  const isBlockFree = (portBase: number, count: number): Effect.Effect<boolean> =>
    portProberOption._tag === "Some"
      ? portProberOption.value.isBlockFree(portBase, count)
      : Effect.promise(async () => {
          for (let offset = 0; offset < count; offset++) {
            if (!(await probeSingleLoopbackPort(portBase + offset))) return false;
          }
          return true;
        });

  const provision = Effect.fn("WorktreeRuntimeService.provision")(function* (
    input: WorktreeProvisionInput,
  ) {
    yield* checkProtectedPath(input.worktreePath);

    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const existingRows = yield* sql<{
          readonly worktree_id: string;
          readonly thread_id: string;
          readonly port_base: number;
          readonly port_count: number;
          readonly env_hash: string;
          readonly pid_manifest_json: string;
          readonly status: WorktreeLeaseStatus;
          readonly created_at: string;
          readonly updated_at: string;
        }>`
          SELECT worktree_id, thread_id, port_base, port_count, env_hash,
                 pid_manifest_json, status, created_at, updated_at
          FROM worktree_runtime_leases
          WHERE worktree_id = ${input.worktreeId} AND status = 'active'
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new WorktreeRuntimePersistenceError({
                operation: "findExisting",
                detail: String(cause),
              }),
          ),
        );
        if (existingRows[0] !== undefined) {
          return rowToLease(existingRows[0]);
        }

        const portCount = input.portCount ?? DEFAULT_PORT_COUNT;
        const activeRows = yield* sql<{ readonly port_base: number; readonly port_count: number }>`
          SELECT port_base, port_count
          FROM worktree_runtime_leases
          WHERE status = 'active'
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new WorktreeRuntimePersistenceError({
                operation: "listActive",
                detail: String(cause),
              }),
          ),
        );

        let chosenBase: number | null = null;
        for (
          let candidate = WORKTREE_PORT_MIN;
          candidate + portCount - 1 <= WORKTREE_PORT_MAX;
          candidate += portCount
        ) {
          const overlaps = activeRows.some(
            (row) =>
              candidate < row.port_base + row.port_count && candidate + portCount > row.port_base,
          );
          if (overlaps) continue;
          if (yield* isBlockFree(candidate, portCount)) {
            chosenBase = candidate;
            break;
          }
        }
        if (chosenBase === null) {
          return yield* new WorktreePortPoolExhaustedError({});
        }

        let envBody = `THESUBJECT_WORKTREE_ID=${input.worktreeId}\nTHESUBJECT_PORT_BASE=${chosenBase}\nPORT=${chosenBase}\nVITE_PORT=${chosenBase + 1}\nAPI_PORT=${chosenBase + 2}\n`;
        if (input.envTemplatePath !== undefined) {
          const gitignorePath = path.join(input.worktreePath, ".gitignore");
          const hasIgnore = yield* fs.exists(gitignorePath).pipe(
            Effect.mapError(
              (cause) =>
                new WorktreeRuntimePersistenceError({
                  operation: "checkGitignore",
                  detail: String(cause),
                }),
            ),
          );
          const gitignoreContent = hasIgnore
            ? yield* fs.readFileString(gitignorePath).pipe(
                Effect.mapError(
                  (cause) =>
                    new WorktreeRuntimePersistenceError({
                      operation: "readGitignore",
                      detail: String(cause),
                    }),
                ),
              )
            : "";
          if (!isEnvLocalIgnored(gitignoreContent)) {
            return yield* new WorktreeEnvNotIgnoredError({ worktreePath: input.worktreePath });
          }
          const templateRaw = yield* fs.readFileString(input.envTemplatePath).pipe(
            Effect.mapError(
              (cause) =>
                new WorktreeRuntimePersistenceError({
                  operation: "readEnvTemplate",
                  detail: String(cause),
                }),
            ),
          );
          envBody = `${templateRaw.trimEnd()}\n${envBody}`;
          yield* fs.writeFileString(path.join(input.worktreePath, ".env.local"), envBody).pipe(
            Effect.mapError(
              (cause) =>
                new WorktreeRuntimePersistenceError({
                  operation: "writeEnvLocal",
                  detail: String(cause),
                }),
            ),
          );
        }

        const envHashBytes = yield* digestService
          .digest(Digest.sha256, encoder.encode(envBody))
          .pipe(
            Effect.mapError(
              (cause) =>
                new WorktreeRuntimePersistenceError({
                  operation: "hashEnv",
                  detail: String(cause),
                }),
            ),
          );
        const envHash = Hex.encode(envHashBytes);
        const nowIso = DateTime.formatIso(yield* DateTime.now);
        const pidManifestJson = yield* encodePidManifestJson(input.pidManifest ?? []).pipe(
          Effect.mapError(
            (cause) =>
              new WorktreeRuntimePersistenceError({
                operation: "encodePidManifest",
                detail: String(cause),
              }),
          ),
        );

        yield* sql`
          INSERT INTO worktree_runtime_leases (
            worktree_id, thread_id, port_base, port_count, env_hash,
            pid_manifest_json, status, created_at, updated_at
          ) VALUES (
            ${input.worktreeId},
            ${input.threadId},
            ${chosenBase},
            ${portCount},
            ${envHash},
            ${pidManifestJson},
            'active',
            ${nowIso},
            ${nowIso}
          )
          ON CONFLICT(worktree_id) DO UPDATE SET
            thread_id = excluded.thread_id,
            port_base = excluded.port_base,
            port_count = excluded.port_count,
            env_hash = excluded.env_hash,
            pid_manifest_json = excluded.pid_manifest_json,
            status = 'active',
            updated_at = excluded.updated_at
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new WorktreeRuntimePersistenceError({
                operation: "insertLease",
                detail: String(cause),
              }),
          ),
        );

        return {
          worktreeId: input.worktreeId,
          threadId: input.threadId,
          portBase: chosenBase,
          portCount,
          envHash,
          pidManifestJson,
          status: "active",
          createdAt: nowIso,
          updatedAt: nowIso,
        } satisfies WorktreeRuntimeLease;
      }),
    );
  });

  const release = Effect.fn("WorktreeRuntimeService.release")(function* (worktreeId: string) {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const updatedAt = DateTime.formatIso(yield* DateTime.now);
        yield* sql`
          UPDATE worktree_runtime_leases
          SET status = 'released', updated_at = ${updatedAt}
          WHERE worktree_id = ${worktreeId}
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new WorktreeRuntimePersistenceError({
                operation: "releaseLease",
                detail: String(cause),
              }),
          ),
        );
        const rows = yield* sql<{
          readonly worktree_id: string;
          readonly thread_id: string;
          readonly port_base: number;
          readonly port_count: number;
          readonly env_hash: string;
          readonly pid_manifest_json: string;
          readonly status: WorktreeLeaseStatus;
          readonly created_at: string;
          readonly updated_at: string;
        }>`
          SELECT worktree_id, thread_id, port_base, port_count, env_hash,
                 pid_manifest_json, status, created_at, updated_at
          FROM worktree_runtime_leases
          WHERE worktree_id = ${worktreeId}
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new WorktreeRuntimePersistenceError({
                operation: "fetchReleased",
                detail: String(cause),
              }),
          ),
        );
        if (rows[0] === undefined) {
          return yield* new WorktreeLeaseNotFoundError({ worktreeId });
        }
        return rowToLease(rows[0]);
      }),
    );
  });

  const listLeases = Effect.fn("WorktreeRuntimeService.listLeases")(
    function* (status?: WorktreeLeaseStatus) {
      const rows =
        status === undefined
          ? yield* sql<{
              readonly worktree_id: string;
              readonly thread_id: string;
              readonly port_base: number;
              readonly port_count: number;
              readonly env_hash: string;
              readonly pid_manifest_json: string;
              readonly status: WorktreeLeaseStatus;
              readonly created_at: string;
              readonly updated_at: string;
            }>`
              SELECT worktree_id, thread_id, port_base, port_count, env_hash,
                     pid_manifest_json, status, created_at, updated_at
              FROM worktree_runtime_leases
              ORDER BY updated_at DESC
              LIMIT 200
            `
          : yield* sql<{
              readonly worktree_id: string;
              readonly thread_id: string;
              readonly port_base: number;
              readonly port_count: number;
              readonly env_hash: string;
              readonly pid_manifest_json: string;
              readonly status: WorktreeLeaseStatus;
              readonly created_at: string;
              readonly updated_at: string;
            }>`
              SELECT worktree_id, thread_id, port_base, port_count, env_hash,
                     pid_manifest_json, status, created_at, updated_at
              FROM worktree_runtime_leases
              WHERE status = ${status}
              ORDER BY updated_at DESC
              LIMIT 200
            `;
      return rows.map(rowToLease);
    },
    Effect.mapError(
      (cause: SqlError.SqlError) =>
        new WorktreeRuntimePersistenceError({ operation: "listLeases", detail: String(cause) }),
    ),
  );

  return WorktreeRuntimeService.of({ provision, release, listLeases });
});

export const layer = Layer.effect(WorktreeRuntimeService, make);
