import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS worktree_runtime_leases (
      worktree_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      port_base INTEGER NOT NULL CHECK (port_base BETWEEN 31000 AND 49000),
      port_count INTEGER NOT NULL DEFAULT 4 CHECK (port_count BETWEEN 1 AND 16),
      env_hash TEXT NOT NULL,
      pid_manifest_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL CHECK (status IN ('active', 'released', 'orphaned')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS worktree_runtime_leases_active_idx
    ON worktree_runtime_leases(status, port_base)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS circuit_breaker_policies (
      policy_id TEXT PRIMARY KEY,
      scope_kind TEXT NOT NULL CHECK (scope_kind IN ('thread', 'workflow')),
      scope_id TEXT NOT NULL,
      max_turns INTEGER NOT NULL CHECK (max_turns >= 1),
      max_estimated_usd REAL NOT NULL CHECK (max_estimated_usd > 0),
      max_identical_failures INTEGER NOT NULL CHECK (max_identical_failures >= 2),
      on_trip_action TEXT NOT NULL CHECK (on_trip_action IN ('pause', 'downgrade_local')),
      updated_at TEXT NOT NULL,
      UNIQUE (scope_kind, scope_id)
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS circuit_breaker_events (
      event_id TEXT PRIMARY KEY,
      policy_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      prev_state TEXT NOT NULL,
      next_state TEXT NOT NULL,
      reason TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS circuit_breaker_events_thread_idx
    ON circuit_breaker_events(thread_id, created_at)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS audit_index (
      seq INTEGER PRIMARY KEY,
      timestamp_iso TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      thread_id TEXT,
      tool_kind TEXT NOT NULL,
      decision TEXT NOT NULL,
      risk_tier TEXT NOT NULL,
      entry_sha256 TEXT NOT NULL UNIQUE,
      prev_sha256 TEXT NOT NULL,
      redacted_target TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS audit_index_thread_ts_idx
    ON audit_index(thread_id, timestamp_iso)
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS audit_index_decision_idx
    ON audit_index(decision, risk_tier, timestamp_iso)
  `;
});
