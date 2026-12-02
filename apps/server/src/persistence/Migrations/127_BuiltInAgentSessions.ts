import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS subject_agent_threads (
      provider_thread_id TEXT PRIMARY KEY,
      app_thread_id TEXT,
      provider_instance_id TEXT NOT NULL,
      cwd TEXT NOT NULL,
      model_id TEXT NOT NULL,
      forked_from_thread_id TEXT,
      forked_up_to_turn_ordinal INTEGER,
      compacted_summary TEXT,
      compacted_up_to_turn_ordinal INTEGER,
      compacted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_subject_agent_threads_app_thread
    ON subject_agent_threads(app_thread_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_subject_agent_threads_fork_parent
    ON subject_agent_threads(forked_from_thread_id, forked_up_to_turn_ordinal)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS subject_agent_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_thread_id TEXT NOT NULL,
      turn_ordinal INTEGER NOT NULL CHECK (turn_ordinal >= 0),
      seq INTEGER NOT NULL CHECK (seq >= 0),
      role TEXT NOT NULL CHECK (role IN ('system', 'developer', 'user', 'assistant', 'tool')),
      content_json TEXT NOT NULL,
      token_estimate INTEGER NOT NULL DEFAULT 0 CHECK (token_estimate >= 0),
      created_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_subject_agent_messages_thread_turn_seq
    ON subject_agent_messages(provider_thread_id, turn_ordinal, seq)
  `;
});
