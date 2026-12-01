import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS durable_automation_runs (
      run_id TEXT PRIMARY KEY,
      schedule_id TEXT,
      workflow_id TEXT,
      idempotency_key TEXT NOT NULL,
      trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('schedule', 'workflow', 'webhook', 'manual')),
      status TEXT NOT NULL CHECK (
        status IN ('queued', 'running', 'blocked_policy', 'blocked_breaker', 'completed', 'failed')
      ),
      actor_id TEXT NOT NULL,
      thread_id TEXT,
      tool_kind TEXT NOT NULL CHECK (tool_kind IN ('shell', 'fs_write', 'fs_read', 'mcp', 'git_push')),
      target TEXT NOT NULL,
      routing_policy_json TEXT NOT NULL,
      routing_decision_json TEXT,
      policy_decision_json TEXT,
      breaker_state TEXT CHECK (
        breaker_state IS NULL OR breaker_state IN ('CLOSED', 'WARNING_80PCT', 'DEGRADED_LOCAL', 'TRIPPED_PAUSED')
      ),
      error_message TEXT,
      attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
      created_at_iso TEXT NOT NULL,
      updated_at_iso TEXT NOT NULL,
      completed_at_iso TEXT,
      UNIQUE (idempotency_key)
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS durable_automation_runs_status_updated_idx
    ON durable_automation_runs(status, updated_at_iso)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS durable_automation_runs_schedule_idx
    ON durable_automation_runs(schedule_id, created_at_iso)
  `;
});
