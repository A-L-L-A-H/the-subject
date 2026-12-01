import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS knowledge_documents (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'note',
      provenance_json TEXT,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS knowledge_documents_project_source_ref_uq
    ON knowledge_documents(project_id, source_ref)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS knowledge_documents_project_updated_idx
    ON knowledge_documents(project_id, updated_at DESC, id)
  `;

  // `id` and `project_id` are UNINDEXED so a hit can be re-joined against the owning project
  // before its text is trusted; the FTS rowid mirrors knowledge_documents.rowid.
  yield* sql`
    CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_documents_fts USING fts5(
      title,
      content,
      id UNINDEXED,
      project_id UNINDEXED,
      tokenize = 'unicode61 remove_diacritics 2'
    )
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS knowledge_documents_fts_insert
    AFTER INSERT ON knowledge_documents BEGIN
      INSERT INTO knowledge_documents_fts(rowid, title, content, id, project_id)
      VALUES (new.rowid, new.title, new.content, new.id, new.project_id);
    END
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS knowledge_documents_fts_update
    AFTER UPDATE ON knowledge_documents BEGIN
      DELETE FROM knowledge_documents_fts WHERE rowid = old.rowid;
      INSERT INTO knowledge_documents_fts(rowid, title, content, id, project_id)
      VALUES (new.rowid, new.title, new.content, new.id, new.project_id);
    END
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS knowledge_documents_fts_delete
    AFTER DELETE ON knowledge_documents BEGIN
      DELETE FROM knowledge_documents_fts WHERE rowid = old.rowid;
    END
  `;
});
