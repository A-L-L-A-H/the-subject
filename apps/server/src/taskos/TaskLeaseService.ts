/**
 * TaskLeaseService - Atomic TTL lease management for TaskOS.
 *
 * Ported from MIT mw-taskos lease-manager.ts using Effect-native patterns:
 * - `BEGIN IMMEDIATE` transactions for lock-free concurrent lease claims
 * - Deterministic keys: "thesubject/taskos/lease/*"
 * - Effect `DateTime` instead of `new Date()`
 * - Effect `Crypto` / WebCrypto for UUID generation
 * - TTL default 900 seconds (15 minutes)
 */

import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as DateTime from "effect/DateTime";
import * as Crypto from "effect/Crypto";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import * as Duration from "effect/Duration";
import * as Cause from "effect/Cause";

import {
  TaskOsLease,
  TaskOsLeaseStatus,
  TaskOsTask,
  TaskOsLeaseNotFoundError,
  TaskOsLeaseExpiredError,
  TaskOsLeaseConflictError,
  TaskOsTaskNotFoundError,
  Uuid,
  IsoDateTime,
  JsonValue,
} from "@thesubject/contracts";

/**
 * Service tag for TaskLeaseService
 */
export class TaskLeaseService extends Effect.Service<TaskLeaseService>()("TaskLeaseService", {
  effect: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    // ──────────────────────────────────────────────────────────────
    // Helpers
    // ──────────────────────────────────────────────────────────────

    const now = () => DateTime.nowUtc();
    const nowIso = () => DateTime.toIso(now());

    const generateLeaseId = () =>
      Effect.flatMap(Crypto.randomUuid, (uuid) => Schema.decodeUnknown(Uuid)(uuid));

    const generateAgentId = () =>
      Effect.flatMap(Crypto.randomUuid, (uuid) => Schema.decodeUnknown(Uuid)(uuid));

    const calculateExpiresAt = (ttlSec: number) =>
      Effect.map(now(), (dt) => DateTime.add(dt, Duration.seconds(ttlSec)));

    const calculateExpiresAtIso = (ttlSec: number) =>
      Effect.map(calculateExpiresAt(ttlSec), (dt) => DateTime.toIso(dt));

    const rowToLease = (row: {
      lease_id: string;
      task_id: string;
      agent_id: string;
      agent_runtime: string;
      session_id: string;
      ttl_sec: number;
      status: string;
      acquired_at: string;
      expires_at: string;
      renewed_at: string | null;
      released_at: string | null;
      metadata_json: string;
    }): TaskOsLease => ({
      leaseId: row.lease_id as Uuid,
      taskId: row.task_id as Uuid,
      agentId: row.agent_id as Uuid,
      agentRuntime: row.agent_runtime,
      sessionId: row.session_id,
      ttlSec: row.ttl_sec,
      status: row.status as TaskOsLeaseStatus,
      acquiredAt: row.acquired_at as IsoDateTime,
      expiresAt: row.expires_at as IsoDateTime,
      renewedAt: row.renewed_at ? (row.renewed_at as IsoDateTime) : undefined,
      releasedAt: row.released_at ? (row.released_at as IsoDateTime) : undefined,
      metadata: JSON.parse(row.metadata_json || "{}") as Record<string, JsonValue>,
    });

    // ──────────────────────────────────────────────────────────────
    // Core Operations
    // ──────────────────────────────────────────────────────────────

    /**
     * Acquire a lease on a task atomically using BEGIN IMMEDIATE.
     * Fails if task already has an active lease.
     */
    const acquire = (
      taskId: Uuid,
      agentRuntime: string,
      sessionId: string,
      options?: { ttlSec?: number; agentId?: Uuid; metadata?: Record<string, JsonValue> }
    ) =>
      Effect.gen(function* () {
        const ttlSec = options?.ttlSec ?? 900;
        const agentId = options?.agentId ?? yield* generateAgentId();
        const leaseId = yield* generateLeaseId();
        const acquiredAt = yield* nowIso();
        const expiresAt = yield* calculateExpiresAtIso(ttlSec);
        const metadata = options?.metadata ?? {};

        // Check task exists
        const taskExists = yield* sql`
          SELECT 1 FROM taskos_tasks WHERE task_id = ${taskId}
        `.pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.flatMap((exists) =>
            exists
              ? Effect.succeed(void 0)
              : Effect.fail(new TaskOsTaskNotFoundError({ taskId, waveId: "W1" }))
          )
        );
        yield* taskExists;

        // Atomic acquire with BEGIN IMMEDIATE
        const result = yield* sql`
          BEGIN IMMEDIATE TRANSACTION;
          
          -- Check for existing active lease
          SELECT lease_id, agent_id FROM taskos_leases 
          WHERE task_id = ${taskId} AND status = 'active';
          
          -- If no active lease, insert new one
          INSERT INTO taskos_leases (
            lease_id, task_id, agent_id, agent_runtime, session_id,
            ttl_sec, status, acquired_at, expires_at, metadata_json
          ) VALUES (
            ${leaseId}, ${taskId}, ${agentId}, ${agentRuntime}, ${sessionId},
            ${ttlSec}, 'active', ${acquiredAt}, ${expiresAt}, ${JSON.stringify(metadata)}
          );
          
          COMMIT;
        `.pipe(
          Effect.catchAll((error) =>
            Effect.gen(function* () {
              // Check if it's a unique constraint violation (active lease exists)
              const errorMsg = String(error);
              if (
                errorMsg.includes("UNIQUE constraint failed") &&
                errorMsg.includes("idx_taskos_leases_task_active")
              ) {
                const existing = yield* sql`
                  SELECT lease_id, agent_id FROM taskos_leases 
                  WHERE task_id = ${taskId} AND status = 'active'
                `;
                if (existing.length > 0) {
                  return yield* Effect.fail(
                    new TaskOsLeaseConflictError({
                      taskId,
                      existingLeaseId: existing[0].lease_id as Uuid,
                      existingAgentId: existing[0].agent_id as Uuid,
                    })
                  );
                }
              }
              return yield* Effect.fail(error);
            })
          )
        );

        // Fetch and return the created lease
        const lease = yield* sql`
          SELECT * FROM taskos_leases WHERE lease_id = ${leaseId}
        `.pipe(
          Effect.map((rows) => rows[0]),
          Effect.flatMap((row) =>
            row ? Effect.succeed(rowToLease(row)) : Effect.fail(new TaskOsLeaseNotFoundError({ leaseId, taskId }))
          )
        );

        // Emit episode for lease acquisition
        yield* sql`
          INSERT INTO taskos_episodes (
            episode_id, wave_id, task_id, agent_id, agent_runtime, session_id,
            kind, payload_json, timestamp, tags_json
          ) VALUES (
            ${yield* generateLeaseId()}, 
            (SELECT wave_id FROM taskos_tasks WHERE task_id = ${taskId}),
            ${taskId}, ${agentId}, ${agentRuntime}, ${sessionId},
            'lease_acquire',
            ${JSON.stringify({ leaseId, ttlSec })},
            ${acquiredAt},
            ${JSON.stringify(["lease", "acquire"])}
          )
        `;

        return lease;
      });

    /**
     * Renew an existing active lease by extending its TTL.
     * Only the lease holder can renew.
     */
    const renew = (
      leaseId: Uuid,
      agentId: Uuid,
      options?: { ttlSec?: number }
    ) =>
      Effect.gen(function* () {
        const ttlSec = options?.ttlSec ?? 900;
        const renewedAt = yield* nowIso();
        const expiresAt = yield* calculateExpiresAtIso(ttlSec);

        const result = yield* sql`
          BEGIN IMMEDIATE TRANSACTION;
          
          UPDATE taskos_leases 
          SET 
            ttl_sec = ${ttlSec},
            expires_at = ${expiresAt},
            renewed_at = ${renewedAt},
            status = 'renewed'
          WHERE lease_id = ${leaseId} 
            AND agent_id = ${agentId} 
            AND status = 'active';
          
          COMMIT;
        `.pipe(
          Effect.flatMap(() =>
            sql`
              SELECT * FROM taskos_leases WHERE lease_id = ${leaseId}
            `
          ),
          Effect.map((rows) => rows[0]),
          Effect.flatMap((row) =>
            row
              ? Effect.succeed(rowToLease(row))
              : Effect.fail(new TaskOsLeaseNotFoundError({ leaseId, taskId: "" as Uuid }))
          )
        );

        // Emit episode for lease renewal
        yield* sql`
          INSERT INTO taskos_episodes (
            episode_id, wave_id, task_id, agent_id, agent_runtime, session_id,
            kind, payload_json, timestamp, tags_json
          ) VALUES (
            ${yield* generateLeaseId()},
            (SELECT wave_id FROM taskos_tasks WHERE task_id = ${result.taskId}),
            ${result.taskId}, ${agentId},
            (SELECT agent_runtime FROM taskos_leases WHERE lease_id = ${leaseId}),
            (SELECT session_id FROM taskos_leases WHERE lease_id = ${leaseId}),
            'lease_renew',
            ${JSON.stringify({ leaseId, ttlSec })},
            ${renewedAt},
            ${JSON.stringify(["lease", "renew"])}
          )
        `;

        return result;
      });

    /**
     * Release a lease voluntarily.
     * Only the lease holder can release.
     */
    const release = (leaseId: Uuid, agentId: Uuid) =>
      Effect.gen(function* () {
        const releasedAt = yield* nowIso();

        const lease = yield* sql`
          SELECT * FROM taskos_leases WHERE lease_id = ${leaseId} AND agent_id = ${agentId}
        `.pipe(
          Effect.map((rows) => rows[0]),
          Effect.flatMap((row) =>
            row ? Effect.succeed(rowToLease(row)) : Effect.fail(new TaskOsLeaseNotFoundError({ leaseId, taskId: "" as Uuid }))
          )
        );

        yield* sql`
          BEGIN IMMEDIATE TRANSACTION;
          
          UPDATE taskos_leases 
          SET 
            status = 'released',
            released_at = ${releasedAt}
          WHERE lease_id = ${leaseId} AND agent_id = ${agentId};
          
          COMMIT;
        `;

        // Emit episode for lease release
        yield* sql`
          INSERT INTO taskos_episodes (
            episode_id, wave_id, task_id, agent_id, agent_runtime, session_id,
            kind, payload_json, timestamp, tags_json
          ) VALUES (
            ${yield* generateLeaseId()},
            (SELECT wave_id FROM taskos_tasks WHERE task_id = ${lease.taskId}),
            ${lease.taskId}, ${agentId}, ${lease.agentRuntime}, ${lease.sessionId},
            'lease_release',
            ${JSON.stringify({ leaseId })},
            ${releasedAt},
            ${JSON.stringify(["lease", "release"])}
          )
        `;

        return { ...lease, status: "released" as TaskOsLeaseStatus, releasedAt };
      });

    /**
     * Reap expired leases - mark them as expired and optionally release them.
     * Returns count of reaped leases.
     */
    const reap = (options?: { markExpiredOnly?: boolean }) =>
      Effect.gen(function* () {
        const markExpiredOnly = options?.markExpiredOnly ?? false;
        const nowIsoStr = yield* nowIso();

        if (markExpiredOnly) {
          const result = yield* sql`
            BEGIN IMMEDIATE TRANSACTION;
            
            UPDATE taskos_leases 
            SET status = 'expired'
            WHERE status = 'active' AND expires_at <= ${nowIsoStr};
            
            SELECT changes() as count;
            
            COMMIT;
          `;
          return result[0]?.count ?? 0;
        }

        // Full reap: expire and release
        const expiredLeases = yield* sql`
          SELECT lease_id, task_id, agent_id, agent_runtime, session_id
          FROM taskos_leases
          WHERE status = 'active' AND expires_at <= ${nowIsoStr}
        `;

        for (const lease of expiredLeases) {
          yield* sql`
            BEGIN IMMEDIATE TRANSACTION;
            
            UPDATE taskos_leases 
            SET status = 'expired'
            WHERE lease_id = ${lease.lease_id};
            
            INSERT INTO taskos_episodes (
              episode_id, wave_id, task_id, agent_id, agent_runtime, session_id,
              kind, payload_json, timestamp, tags_json
            ) VALUES (
              ${yield* generateLeaseId()},
              (SELECT wave_id FROM taskos_tasks WHERE task_id = ${lease.task_id}),
              ${lease.task_id}, ${lease.agent_id}, ${lease.agent_runtime}, ${lease.session_id},
              'lease_release',
              ${JSON.stringify({ leaseId: lease.lease_id, reason: "expired" })},
              ${nowIsoStr},
              ${JSON.stringify(["lease", "expired"])}
            );
            
            COMMIT;
          `;
        }

        return expiredLeases.length;
      });

    /**
     * Get active lease for a task (if any).
     */
    const getActiveLease = (taskId: Uuid) =>
      Effect.gen(function* () {
        const rows = yield* sql`
          SELECT * FROM taskos_leases 
          WHERE task_id = ${taskId} AND status = 'active'
        `;
        return rows.length > 0 ? Option.some(rowToLease(rows[0])) : Option.none();
      });

    /**
     * Get lease by ID.
     */
    const getById = (leaseId: Uuid) =>
      Effect.gen(function* () {
        const rows = yield* sql`
          SELECT * FROM taskos_leases WHERE lease_id = ${leaseId}
        `;
        return rows.length > 0 ? Option.some(rowToLease(rows[0])) : Option.none();
      });

    /**
     * Get all active leases for an agent.
     */
    const getActiveLeasesByAgent = (agentId: Uuid) =>
      Effect.gen(function* () {
        const rows = yield* sql`
          SELECT * FROM taskos_leases 
          WHERE agent_id = ${agentId} AND status = 'active'
          ORDER BY acquired_at DESC
        `;
        return rows.map(rowToLease);
      });

    /**
     * Get lease statistics.
     */
    const getStats = () =>
      Effect.gen(function* () {
        const [active, expired, released, renewed] = yield* Effect.all([
          sql`SELECT COUNT(*) as count FROM taskos_leases WHERE status = 'active'`,
          sql`SELECT COUNT(*) as count FROM taskos_leases WHERE status = 'expired'`,
          sql`SELECT COUNT(*) as count FROM taskos_leases WHERE status = 'released'`,
          sql`SELECT COUNT(*) as count FROM taskos_leases WHERE status = 'renewed'`,
        ]);
        return {
          active: active[0]?.count ?? 0,
          expired: expired[0]?.count ?? 0,
          released: released[0]?.count ?? 0,
          renewed: renewed[0]?.count ?? 0,
        };
      });

    // ──────────────────────────────────────────────────────────────
    // Service Return
    // ──────────────────────────────────────────────────────────────

    return {
      acquire,
      renew,
      release,
      reap,
      getActiveLease,
      getById,
      getActiveLeasesByAgent,
      getStats,
    } as const;
  }),
}) {}

/**
 * Layer for TaskLeaseService
 */
export const TaskLeaseServiceLive = TaskLeaseService.Default;