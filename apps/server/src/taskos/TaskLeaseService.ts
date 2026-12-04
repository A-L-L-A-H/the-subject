/**
 * TaskLeaseService - Effect-native atomic TTL lease management for TaskOS.
 *
 * Uses `Context.Service` + `Layer.effect`, `BEGIN IMMEDIATE` transactions,
 * `Effect.fn`, `DateTime`, and typed `Schema.TaggedError`.
 */
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const encodeJsonUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const nowIso = Effect.gen(function* () {
  return DateTime.formatIso(yield* DateTime.now);
});
const plusSec = (iso: string, ttlSec: number): string => {
  const millis = decodeDateTimeUtc(iso).epochMilliseconds;
  return DateTime.formatIso(DateTime.makeUnsafe(millis + ttlSec * 1000));
};

/** Pre-compiled decoder for DateTime UTC from ISO string (avoids inline Schema.compile in hot path). */
const decodeDateTimeUtc = Schema.decodeSync(Schema.DateTimeUtcFromString);

export class TaskLeaseError extends Schema.TaggedError<
  TaskLeaseError,
  { readonly brand: unique symbol }
>()("TaskLeaseError", {
  operation: Schema.String,
  reason: Schema.String,
  taskId: Schema.optional(Schema.String),
  agentId: Schema.optional(Schema.String),
  cause: Schema.optional(Schema.Unknown),
}) {}

/** Module-scope predicate to avoid inline Schema.compile in hot paths (lint: thesubject/no-inline-schema-compile). */
export const isTaskLeaseError = Schema.is(TaskLeaseError);

export interface LeaseInput {
  readonly taskId: string;
  readonly agentId: string;
  readonly agentRuntime: string;
  readonly sessionId: string;
  readonly ttlSec?: number | undefined;
  readonly metadata?: Readonly<Record<string, unknown>> | undefined;
}

export interface TaskLeaseServiceShape {
  readonly acquire: (input: LeaseInput) => Effect.Effect<LeaseRecord, TaskLeaseError>;
  readonly renew: (
    leaseId: string,
    agentId: string,
    ttlSec?: number | undefined,
  ) => Effect.Effect<LeaseRecord, TaskLeaseError>;
  readonly release: (
    leaseId: string,
    agentId: string,
  ) => Effect.Effect<LeaseRecord, TaskLeaseError>;
  readonly reap: (now?: DateTime.DateTime) => Effect.Effect<number, TaskLeaseError>;
  readonly get: (leaseId: string) => Effect.Effect<LeaseRecord | undefined, TaskLeaseError>;
  readonly activeForAgent: (
    agentId: string,
  ) => Effect.Effect<ReadonlyArray<LeaseRecord>, TaskLeaseError>;
  readonly install: Effect.Effect<void, TaskLeaseError>;
}

export interface LeaseRecord {
  readonly leaseId: string;
  readonly taskId: string;
  readonly agentId: string;
  readonly agentRuntime: string;
  readonly sessionId: string;
  readonly ttlSec: number;
  readonly status: string;
  readonly acquiredAt: string;
  readonly expiresAt: string;
  readonly renewedAt: string | undefined;
  readonly releasedAt: string | undefined;
  readonly metadata: Readonly<Record<string, unknown>>;
}

const rowToLease = (row: Record<string, unknown>): LeaseRecord => ({
  leaseId: String(row.lease_id ?? row.leaseId ?? ""),
  taskId: String(row.task_id ?? row.taskId ?? ""),
  agentId: String(row.agent_id ?? row.agentId ?? ""),
  agentRuntime: String(row.agent_runtime ?? row.agentRuntime ?? ""),
  sessionId: String(row.session_id ?? row.sessionId ?? ""),
  ttlSec: Number(row.ttl_sec ?? row.ttlSec ?? 900),
  status: String(row.status ?? "active"),
  acquiredAt: String(row.acquired_at ?? row.acquiredAt ?? ""),
  expiresAt: String(row.expires_at ?? row.expiresAt ?? ""),
  renewedAt: (row.renewed_at ?? row.renewedAt ?? undefined) as string | undefined,
  releasedAt: (row.released_at ?? row.releasedAt ?? undefined) as string | undefined,
  metadata: (typeof row.metadata === "string"
    ? JSON.parse(row.metadata)
    : (row.metadata ?? {})) as Record<string, unknown>,
});

const fail = (operation: string, reason: string, cause?: unknown) =>
  new TaskLeaseError({ operation, reason, cause: cause === undefined ? undefined : String(cause) });

/** Validate a TTL (default 900 seconds), bound to the contract range 60..3600. */
export const normalizeTtl = (ttlSec?: number | undefined): number => {
  const ttl = ttlSec ?? 900;
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 3600) {
    throw fail("ttl", "ttlSec must be an integer between 60 and 3600");
  }
  return ttl;
};

export const leaseKey = (scope: string, id: string): string =>
  `thesubject/taskos/lease/${scope}/${encodeURIComponent(id)}`;

export class TaskLeaseService extends Context.Service<TaskLeaseService, TaskLeaseServiceShape>()(
  "thesubject/taskos/TaskLeaseService",
) {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const install = Effect.gen(function* () {
    yield* sql`CREATE TABLE IF NOT EXISTS taskos_leases (
      lease_id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      agent_runtime TEXT NOT NULL,
      session_id TEXT NOT NULL,
      ttl_sec INTEGER NOT NULL DEFAULT 900,
      status TEXT NOT NULL,
      acquired_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      renewed_at TEXT,
      released_at TEXT,
      metadata TEXT NOT NULL DEFAULT '{}'
    )`;
    yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS taskos_leases_active_task
      ON taskos_leases(task_id) WHERE status = 'active'`;
    yield* sql`CREATE INDEX IF NOT EXISTS taskos_leases_agent
      ON taskos_leases(agent_id, status)`;
    yield* sql`CREATE INDEX IF NOT EXISTS taskos_leases_expires
      ON taskos_leases(status, expires_at)`;
  }).pipe(Effect.mapError((cause) => fail("install", "failed to initialize taskos_leases", cause)));
  yield* install;

  const parseTtl = (ttlSec?: number | undefined) =>
    Effect.try({
      try: () => normalizeTtl(ttlSec),
      catch: (cause) =>
        isTaskLeaseError(cause)
          ? cause
          : fail("ttl", "ttlSec must be an integer between 60 and 3600", cause),
    });

  const random = yield* SecureRandom.SecureRandom;
  const acquire = Effect.fn("TaskLeaseService.acquire")(function* (input: LeaseInput) {
    const ttlSec = yield* parseTtl(input.ttlSec);
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const acquiredAt = yield* nowIso;
          const expiresAt = plusSec(acquiredAt, ttlSec);
          const leaseId = yield* random.uuidV4();
          const rows = yield* sql`
          INSERT INTO taskos_leases (
            lease_id, task_id, agent_id, agent_runtime, session_id,
            ttl_sec, status, acquired_at, expires_at, renewed_at, released_at, metadata
          ) VALUES (
            ${leaseId}, ${input.taskId}, ${input.agentId}, ${input.agentRuntime}, ${input.sessionId},
            ${ttlSec}, 'active', ${acquiredAt}, ${expiresAt}, NULL, NULL,
            ${yield* encodeJsonUnknown(input.metadata ?? {})}
          ) RETURNING *`;
          const first = rows[0];
          if (!first) return yield* fail("acquire", "failed to insert lease");
          return rowToLease(first as Record<string, unknown>);
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isTaskLeaseError(cause) ? cause : fail("acquire", "failed to acquire lease", cause),
        ),
      );
  });

  const renew = Effect.fn("TaskLeaseService.renew")(function* (
    leaseId: string,
    agentId: string,
    ttlSec?: number | undefined,
  ) {
    const ttl = yield* parseTtl(ttlSec);
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const renewedAt = yield* nowIso;
          const expiresAt = plusSec(renewedAt, ttl);
          const rows = yield* sql`
          UPDATE taskos_leases
          SET status = 'renewed', ttl_sec = ${ttl}, expires_at = ${expiresAt}, renewed_at = ${renewedAt}
          WHERE lease_id = ${leaseId} AND agent_id = ${agentId} AND status IN ('active', 'renewed')
          RETURNING *`;
          const first = rows[0];
          if (!first) {
            return yield* fail("renew", "lease not found, not owned by agent, or not active");
          }
          return rowToLease(first as Record<string, unknown>);
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isTaskLeaseError(cause) ? cause : fail("renew", "failed to renew lease", cause),
        ),
      );
  });

  const release = Effect.fn("TaskLeaseService.release")(function* (
    leaseId: string,
    agentId: string,
  ) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const releasedAt = yield* nowIso;
          const rows = yield* sql`
          UPDATE taskos_leases
          SET status = 'released', released_at = ${releasedAt}
          WHERE lease_id = ${leaseId} AND agent_id = ${agentId} AND status IN ('active', 'renewed')
          RETURNING *`;
          const first = rows[0];
          if (!first) {
            return yield* fail("release", "lease not found, not owned by agent, or not active");
          }
          return rowToLease(first as Record<string, unknown>);
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isTaskLeaseError(cause) ? cause : fail("release", "failed to release lease", cause),
        ),
      );
  });

  const reap = Effect.fn("TaskLeaseService.reap")(function* (now?: DateTime.DateTime) {
    return yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const stamp = now ? DateTime.formatIso(now) : DateTime.formatIso(yield* DateTime.now);
          const rows = yield* sql`
          UPDATE taskos_leases
          SET status = 'expired'
          WHERE status IN ('active', 'renewed') AND expires_at <= ${stamp}
          RETURNING lease_id`;
          return rows.length;
        }),
      )
      .pipe(
        Effect.mapError((cause) =>
          isTaskLeaseError(cause) ? cause : fail("reap", "failed to reap leases", cause),
        ),
      );
  });

  const get = Effect.fn("TaskLeaseService.get")(function* (leaseId: string) {
    const rows = yield* sql`SELECT * FROM taskos_leases WHERE lease_id = ${leaseId} LIMIT 1`.pipe(
      Effect.mapError((cause) => fail("get", "failed to query lease", cause)),
    );
    const first = rows[0];
    return first ? rowToLease(first as Record<string, unknown>) : undefined;
  });

  const activeForAgent = Effect.fn("TaskLeaseService.activeForAgent")(function* (agentId: string) {
    const rows = yield* sql`
      SELECT * FROM taskos_leases
      WHERE agent_id = ${agentId} AND status IN ('active', 'renewed')
      ORDER BY acquired_at DESC`.pipe(
      Effect.mapError((cause) => fail("activeForAgent", "failed to query active leases", cause)),
    );
    return rows.map((row) => rowToLease(row as Record<string, unknown>));
  });

  return {
    acquire,
    renew,
    release,
    reap,
    get,
    activeForAgent,
    install,
  } satisfies TaskLeaseServiceShape;
});

export const layer: Layer.Layer<
  TaskLeaseService,
  TaskLeaseError,
  SecureRandom.SecureRandom | SqlClient.SqlClient
> = Layer.effect(TaskLeaseService, make);
