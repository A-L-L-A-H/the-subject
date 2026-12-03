# MIGRATION STRATEGY — The Subject (Prompt 05)

> **Golden Rule:** Never perform destructive schema or state transitions without an isolated consistent backup (`VACUUM INTO`), copied staging fixture validation, explicit impact check, and tested rollback recovery plan.

---

## 1. Current Migration Infrastructure

- **Migration Runner (`apps/server/src/persistence/Migrations.ts`):** Tracks applied numbered migrations (`001`–`120`) and `OrchestrationV2/` migrations inside `statev2.sqlite`.
- **Single-Owner Boot Guard (`Sqlite.ts:54-65`):** CLI commands acquire `ServerOwnership.holdServerOwnershipLock(serverRuntimeStatePath)` prior to running pending migrations, failing safely with `ServerOwnsDatabaseError` if a server/desktop instance owns the DB.
- **V1 -> V2 Lineage (`initializeV2Database.ts`, `DatabaseMaintenance.ts`):** Never deletes `state.sqlite` automatically until `removeLegacyDatabase()` verifies zero unmigrated projects/threads (`LegacyDatabaseHasUnmigratedRecordsError`).

---

## 2. Phased Architecture & Schema Migration Waves

| Wave                                               | Scope & Changes                                                                                                                                                                                                                 | Compatibility Mode                                                                                                                      | Reversibility & Guardrails                                                                                                                      |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wave 1 (P0 Additive Core)**                      | Add `worktree_runtime_leases` (`F1`), `audit_index` (`F4`), `circuit_breaker_policies` & `circuit_breaker_events` (`F6`); rename `Sqlite.ts:118` `"subjectcode-server"` tag -> `"thesubject-server"`                            | **100% Additive** (zero column drops or renames on active V2 tables)                                                                    | Purely forward-compatible; previous server binary ignores unused tables cleanly or restores pre-Wave backup.                                    |
| **Wave 2 (P1 Intelligence & Client IA)**           | Add `intelligence_runtimes`, `intelligence_routing_policies`, `intelligence_routing_decisions` (`F2`); migrate browser `subjectcode:*` keys -> `thesubject:*`; consolidate 28 `_chat.settings.*.tsx` -> 7 hubs                  | **Dual-Read Client Adapter** (reads `subjectcode:*` fallback once, writes `thesubject:*`; route redirects from old `/settings/*` slugs) | Reversible via client downgrade while `subjectcode:*` fallback shim stays active across 1 release cycle.                                        |
| **Wave 3 (P2 Provenance & `F5` Automation Merge)** | Add `provenance_ledger` (`F3`); forward-migrate active `scheduled_tasks` rows into unified `workflow_triggers` + `workflow_runs` (`F5`) + `automation_runs` idempotency slots; upgrade `/guest` to `guest_handoff_packs` (`F8`) | **Shadow Table Read-Only Window** (`scheduled_tasks` retained frozen alongside new triggers)                                            | Rollback restores pre-Wave-3 `VACUUM INTO` snapshot or replays unmodified frozen `scheduled_tasks` rows.                                        |
| **Wave 4 (P3/P4 Deprecation & Cleanup)**           | Archive/drop deprecated `issue_tracker_*` tables, freeze & prune V1 `projection_*` / `orchestration_events` shadows after `DatabaseMaintenance.inspect` check, and initialize optional `knowledge.sqlite` (`F9`)                | **Pre-Drop Export & Verification Gate**                                                                                                 | Requires mandatory pre-drop JSON export + `VACUUM INTO` snapshot; `knowledge.sqlite` (`F9`) is disposable and rebuilds cleanly from repo files. |

---

## 3. Mandatory Pre-Migration Validation & Rollback Playbook

### Pre-Flight Checklist (Automated & Staging)

1. **Isolated Staging Test (`AGENTS.md` Rule):** Copy a representative production snapshot of `statev2.sqlite` (NEVER symlink, NEVER point at live `~/.subject/userdata`) into a temporary `THESUBJECT_HOME` and execute `Migrations.test.ts` + `PRAGMA integrity_check;` + `PRAGMA foreign_key_check;`.
2. **Event Decodability Check (`01_architecture.md`):** Verify all retained rows inside `orchestration_v2_events` decode against updated `packages/contracts` Effect Schemas before release.
3. **Wire Budget Check:** Run `transferBudgetV2.integration.test.ts` whenever projection columns change.

### Production / Local Upgrade Protocol

1. **Acquire Ownership & Backup:** Prior to destructive migrations (Wave 3 backfill or Wave 4 drops), automatically execute:
   `VACUUM INTO '${THESUBJECT_HOME}/backups/statev2.pre-m<version>-<timestamp>.sqlite'`
   after verifying free disk space (`DiskSpaceCheckError` check already built into `DatabaseMaintenance.ts`).
2. **Execute Transactional Migration:** Each SQLite migration runs atomically; on error, SQLite rolls back the transaction cleanly leaving schema at `version - 1`.
3. **Post-Migration Verification:** Run `PRAGMA foreign_key_check;` and verify projection head metadata.
4. **Rollback Trigger & Procedure:**
   - **If additive migration fails before commit:** Existing binary boots cleanly on unchanged snapshot.
   - **If post-upgrade regression occurs after Wave 3/4:** Stop The Subject server/desktop, restore the timestamped `statev2.pre-m*.sqlite` snapshot (removing mismatched `-wal`/`-shm`), or restart previous Desktop `.exe`/Docker tag against that clean snapshot. `THESUBJECT_HOME/audit/*.jsonl` stays intact across rollbacks because it is append-only outside the SQLite file.
