import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * Migration 121: SubjectAccounts table
 * 
 * Adds subject_accounts table for self-owned password authentication.
 * Schema: id (PK), email (UNIQUE), passwordVerifier (scrypt), createdAt
 */

export const up = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql.run(`
    CREATE TABLE IF NOT EXISTS subject_accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      passwordVerifier TEXT NOT NULL,
      createdAt DATETIME NOT NULL DEFAULT (datetime('now'))
    )
  `);

  yield* sql.run(`
    CREATE INDEX IF NOT EXISTS idx_subject_accounts_email ON subject_accounts (email)
  `);
});

export const down = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql.run(`DROP TABLE IF EXISTS subject_accounts`);
});
