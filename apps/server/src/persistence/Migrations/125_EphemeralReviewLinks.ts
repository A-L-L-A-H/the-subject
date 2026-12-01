import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS ephemeral_review_links (
      link_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      thread_ref TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('read-only', 'comment-only')),
      credential_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS ephemeral_review_links_expiry_idx
    ON ephemeral_review_links(expires_at)
  `;
});
