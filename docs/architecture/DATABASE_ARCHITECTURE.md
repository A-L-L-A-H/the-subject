# DATABASE ARCHITECTURE — The Subject (Prompt 05)

> **Engine:** SQLite (`statev2.sqlite`) driven by `@thesubject/shared/nodeSqliteClient` (`readerWorker: true`, `writerWorker: true`)  
> **Verified Source:** `apps/server/src/persistence/Sqlite.ts`, `DatabaseMaintenance.ts`, `initializeV2Database.ts`, `Migrations/` (120 numbered + 11 `OrchestrationV2/` migrations).

---

## 1. Storage Engine Audit & Runtime PRAGMA Profile

Every host environment owns an isolated SQLite database at `${THESUBJECT_HOME}/statev2.sqlite` (legacy pre-0.1.0 `state.sqlite` detected via `initializeV2Database.ts`).

| Configuration / PRAGMA              | Verified Setting (`Sqlite.ts`)            | Engineering Rationale                                                                                                             |
| :---------------------------------- | :---------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| **`readerWorker` / `writerWorker`** | `true` / `true`                           | Moves blocking SQLite disk I/O off the main Bun/Node event loop so slow disks never stall WebSockets.                             |
| **`PRAGMA journal_mode`**           | `WAL`                                     | Concurrent non-blocking reads alongside single serialized writer.                                                                 |
| **`PRAGMA synchronous`**            | `NORMAL`                                  | Commits stay fast; fsync happens at WAL checkpoints (`checkpoint_fullfsync = ON` flushes macOS drive caches).                     |
| **`PRAGMA journal_size_limit`**     | `134217728` (128 MiB)                     | Bounds WAL file growth between passive checkpoints.                                                                               |
| **`PRAGMA busy_timeout`**           | `5000` (5s)                               | Coordinates transient multi-process reads/writes (CLI vs server) without premature `SQLITE_BUSY`.                                 |
| **`PRAGMA foreign_keys`**           | `ON`                                      | Enforces referential integrity across projection/domain tables.                                                                   |
| **`PRAGMA auto_vacuum`**            | `INCREMENTAL` (on new DBs)                | Supports online space reclamation; older DBs migrate to incremental mode via offline `VACUUM` in `DatabaseMaintenance.compact()`. |
| **`PRAGMA temp_store`**             | `MEMORY`                                  | Keeps sort spills and temp tables off disk.                                                                                       |
| **`sqlite_stat1` Purge**            | Deleted + `ANALYZE sqlite_schema` on boot | Prevents stale query-planner stats from triggering full scans after table growth (`Sqlite.ts:91-97`).                             |
| **Multi-Process Lock**              | `ServerOwnership.holdServerOwnershipLock` | Blocks CLI processes from mutating schema behind an active server (`ServerOwnsDatabaseError`).                                    |

**Observed Cleanup Item:** `Sqlite.ts:23` (`Use the \`t3\`...`) and `Sqlite.ts:118` (`"service.name": "subjectcode-server"`) retain minor legacy naming and should be renamed to `thesubject` during Wave 1 maintenance.

---

## 2. Normalization vs. Intentional Denormalization

- **Normalized Relational Tables (Strong Write Consistency):** Auth/security (`auth_sessions`, `auth_pairing_links`, `auth_connect_devices`, `peer_environment_links`, `layout_command_approvals`), durable automation (`workflow_runs`, `workflow_steps`, `workflow_waits`, `workflow_triggers`, `workflow_hooks`, `workflow_signals`), and Prompt 04 governance/lease tables (`worktree_runtime_leases` [`F1`], `intelligence_runtimes`, `circuit_breaker_policies` [`F6`], `guest_handoff_packs` [`F8`]).
- **Denormalized Projection Tables (O(1) UI Read Budgets):** `orchestration_v2_projection_threads`, `orchestration_v2_projection_runs`, `orchestration_v2_projection_turn_items`, `orchestration_v2_turn_item_positions`, `orchestration_v2_projection_thread_item_counts`, and `orchestration_v2_projection_turn_item_counts` maintain materialized ordinals, counts, and JSON payloads so cold thread opens and shell sync satisfy `transferBudgetV2` without expensive `COUNT(*)` or `JOIN` scans across thousands of historical events.
- **Side-by-Side Knowledge DB Split (`F9`):** High-volume FTS5 full-text indexes (`corpus_documents`, `corpus_fts`) live in an optional sibling `${THESUBJECT_HOME}/knowledge.sqlite` rather than inside `statev2.sqlite` so multi-megabyte workspace doc indexing never enlarges `statev2.sqlite-wal` or delays core transaction commits.
- **Externalized Append-Only Audit Sink (`F4`):** Cryptographic black-box logs write first to `${THESUBJECT_HOME}/audit/YYYY-MM.jsonl` outside agent write roots, with `audit_index` in `statev2.sqlite` serving strictly as a rebuildable filter index.

---

## 3. Indexing & Query Strategy

| Access Pattern                               | Index / Design Mechanism                                                                                                | Source / Target Status             |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
| **Outbox Effect Claiming**                   | `orchestration_v2_effect_outbox_claim_idx (status, available_at, lease_expires_at, created_at)`                         | Existing (`Foundation.ts:119`)     |
| **Turn History Paging**                      | `orchestration_v2_turn_item_positions PRIMARY KEY (thread_id, turn_item_id), UNIQUE (thread_id, ordinal)`               | Existing (`Foundation.ts:127-129`) |
| **Turn-Start & Worktree Lookup**             | `100_TurnStartReadIndexes.ts`, `106_WorktreePathKeyIndex.ts`                                                            | Existing (`Migrations/`)           |
| **Workflow Idempotency & Wait Wake**         | `UNIQUE workflow_runs_key (workflow, idempotency_key)`, `workflow_waits_key (workflow, key)`                            | Existing (`110_Workflows.ts`)      |
| **Provider Instance Sequencing**             | `orchestration_v2_events_instance_sequence_idx (provider_instance_id, sequence)`                                        | Existing (`Foundation.ts:19`)      |
| **Active Port Block Collision Probe (`F1`)** | `worktree_runtime_leases_active_idx (status, port_base)` + `UNIQUE (worktree_id)`                                       | Target (`F1`)                      |
| **Fast Audit Trail Filtering (`F4`)**        | `audit_index_thread_ts_idx (thread_id, timestamp_iso)`, `audit_index_decision_idx (decision, risk_tier, timestamp_iso)` | Target (`F4`)                      |
| **Commit Provenance Lookup (`F3`)**          | `provenance_ledger_commit_idx (commit_sha)`, `provenance_ledger_thread_idx (thread_id, created_at)`                     | Target (`F3`)                      |

---

## 4. Transaction Boundaries & Concurrency Control

1. **Atomic EventSink Commit:** `EventSink.ts` executes within a single SQLite `BEGIN IMMEDIATE` / serialized writerWorker transaction containing: (a) command receipt insert (`orchestration_v2_command_receipts`), (b) event append (`orchestration_v2_events`), (c) projection upsert, and (d) outbox row insert (`orchestration_v2_effect_outbox`). Side-effect I/O is **strictly forbidden** inside this transaction.
2. **Serialized Per-Worktree Turn Lock:** Enforced in orchestrator command validation so two writers never mutate the same working tree simultaneously.
3. **Exclusive Offline Compaction (`DatabaseMaintenance.compact`):** Uses `PRAGMA busy_timeout = 0` + `PRAGMA main.locking_mode = EXCLUSIVE` + `BEGIN EXCLUSIVE` so compaction aborts cleanly with `DatabaseInUseError` if any server or desktop process holds the file open.

---

## 5. Multi-Environment Isolation Model

- **Zero Multi-Tenant Shared SaaS DB:** Each The Subject host instance runs a dedicated single-owner database under its own `THESUBJECT_HOME` (never shared across unrelated tenants, and never touching `~/.subject/userdata`).
- **Remote Peer & Guest Scoping:**
  - Linked remote servers (`peer_environment_links`) persist distinct `link_origin` metadata so remote requests cannot silently elevate local authority.
  - Ephemeral guest sharing (`guest_handoff_packs` `F8`) binds HMAC capability digests strictly to `(thread_id, commit_sha, scopes_json)`.
  - Cross-repo knowledge retrieval (`F9`) filters unconditionally by project-authorized `corpus_id` ACLs.

---

## 6. Backup, Restore, Retention, Privacy & Deletion Policy

| Data Class                                 | Retention & Archival Policy                                                                                                                                              | Backup & Restore Mechanism                                                                                                 | Deletion & Privacy Guarantee                                                                                   |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| **`orchestration_v2_events` & Receipts**   | Bounded replay window pruned safely during `DatabaseMaintenance.compact` (`prune-events`); projections remain intact (`01_architecture.md`)                              | Hot consistent snapshot via SQLite `VACUUM INTO '<backup-path>'` prior to schema migrations or `--heal` compaction         | Thread/Project delete removes associated projections and checkpoints atomically; optional export before delete |
| **Externalized Audit Logs (`F4`)**         | Monthly append-only segments (`audit/YYYY-MM.jsonl`), default retention configurable (min 90 days recommended)                                                           | Replicated cleanly via file backup; `audit_index` is deterministically rebuildable from JSONL (`thesubject audit reindex`) | `SecretCheck.ts` redacts keys/passwords BEFORE hashing/appending (`[REDACTED]`); zero raw secret storage       |
| **Auth Sessions & Pairing Links**          | `auth_pairing_links` hard-deleted on single redemption or `<= 10m` expiry (`scheduled`/`F7` sweeper); revoked `auth_sessions` retained briefly for audit ref then purged | Rebuilt cleanly by re-pairing (`thesubject pair`) on restore                                                               | Only token hashes stored at rest (never plaintext bearer/pairing secrets)                                      |
| **Guest Handoff Packs (`F8`)**             | Max TTL `<= 7 days` (`ManagedPolicy`); expired/revoked packs purged from active projection after retention grace                                                         | Included in `statev2.sqlite` snapshot                                                                                      | Revocation invalidates token immediately; diffs scrubbed via `SecretCheck` prior to pack creation              |
| **F9 Corpus Indexes (`knowledge.sqlite`)** | Derived/disposable local cache of opt-in repo files                                                                                                                      | Excluded from mandatory critical backups (`thesubject index` rebuilds cleanly from Git workspace)                          | `PurgeCorpus` drops `corpus_documents` & FTS index for a project immediately on opt-out/delete                 |
