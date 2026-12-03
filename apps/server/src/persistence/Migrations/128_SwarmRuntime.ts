import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS swarm_assignments (
      swarm_session_id TEXT NOT NULL,
      worker_id TEXT NOT NULL,
      command_id TEXT,
      name TEXT,
      role TEXT,
      wave TEXT,
      model_tier TEXT,
      brief TEXT,
      owner_files_json TEXT,
      state TEXT,
      remote_environment_id TEXT,
      remote_thread_id TEXT,
      assigned_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (swarm_session_id, worker_id)
    )
  `;

  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_swarm_assignments_session_command
    ON swarm_assignments(swarm_session_id, command_id)
    WHERE command_id IS NOT NULL
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_swarm_assignments_session_updated
    ON swarm_assignments(swarm_session_id, updated_at, worker_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_swarm_assignments_remote_child
    ON swarm_assignments(remote_environment_id, remote_thread_id)
    WHERE remote_environment_id IS NOT NULL AND remote_thread_id IS NOT NULL
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS swarm_verdicts (
      worker_id TEXT NOT NULL,
      round INTEGER NOT NULL CHECK (round >= 0),
      verdict TEXT NOT NULL CHECK (
        verdict IN ('approve', 'reject', 'request_changes', 'UNBROKEN', 'REJECT', 'BLOCKED')
      ),
      reviewer_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      reasoning TEXT,
      wave TEXT,
      model_tier TEXT,
      PRIMARY KEY (worker_id, round)
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_swarm_verdicts_worker_round
    ON swarm_verdicts(worker_id, round)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS swarm_violations (
      worker_id TEXT NOT NULL,
      file_path TEXT NOT NULL,
      owner_files_json TEXT NOT NULL,
      violation_type TEXT NOT NULL CHECK (violation_type IN ('outside_owner_files')),
      detected_at TEXT NOT NULL,
      guard_run_id TEXT NOT NULL,
      swarm_session_id TEXT,
      wave TEXT,
      PRIMARY KEY (worker_id, file_path, guard_run_id)
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_swarm_violations_worker_detected
    ON swarm_violations(worker_id, detected_at)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_swarm_violations_session_detected
    ON swarm_violations(swarm_session_id, detected_at)
    WHERE swarm_session_id IS NOT NULL
  `;
});
