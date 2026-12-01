import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS provenance_lineage (
      lineage_id TEXT PRIMARY KEY,
      commit_sha TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      turn_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      tool_call_ids_json TEXT NOT NULL DEFAULT '[]',
      mcp_servers_json TEXT NOT NULL DEFAULT '[]',
      audit_seq INTEGER CHECK (audit_seq IS NULL OR audit_seq >= 1),
      decision_summary TEXT,
      diff_summary TEXT,
      branch_name TEXT,
      created_at_iso TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS provenance_lineage_commit_sha_idx
    ON provenance_lineage(commit_sha, created_at_iso, lineage_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS provenance_lineage_thread_created_idx
    ON provenance_lineage(thread_id, created_at_iso)
  `;
});
