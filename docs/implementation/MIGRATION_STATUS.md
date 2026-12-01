# Migration Status — Prompt 07

## 1. SQLite Schema Migration `#121`

SQLite Migration `#121` (introduced in Prompt 06) creates four persistent tables backing the Wave 1 governance services:

- `governance_audit_entries` — indexed redacted policy/tool events linked by `prev_sha256` and `entry_sha256`.
- `circuit_breaker_policies` — per-scope (`thread` / `workflow`) budget thresholds (`max_turns`, `max_estimated_usd`, `max_identical_failures`, `on_trip_action`).
- `circuit_breaker_events` — state transition log (`CLOSED`, `WARNING_80PCT`, `DEGRADED_LOCAL`, `TRIPPED_PAUSED`) including human reset provenance.
- `worktree_runtime_leases` — per-worktree ephemeral port ranges (`port_base`, `port_count` within `31000..49000`), `env_hash`, `pid_manifest_json`, and lease lifecycle status (`active`, `released`, `orphaned`).

## 2. Live Boot Dependency Fix (`apps/server/src/server.ts`)

- **Defect Found in Prompt 06 CI:** `apps/server/src/server.ts` did not provide `SqlitePersistence.layerConfig` to the composed governance service layer (`AuditSinkService`, `CircuitBreakerService`, `WorktreeRuntimeService`), throwing `Error: Service not found: effect/sql/SqlClient` on live server startup.
- **Fix Applied:** Added `Layer.provide(SqlitePersistence.layerConfig)` to the governance layer stack in [`apps/server/src/server.ts`](../../apps/server/src/server.ts).
- **Verification:** `apps/server/src/persistence/Migrations.test.ts` (`11 tests`), `apps/server/src/policy/governanceHttp.test.ts` (`1 test`), and live standalone server boot (`task-8981`: `READY=True BOOT_SEC=7.31`, `/health` & `/.well-known/thesubject/environment` `200`, `/api/governance/audit` unauthenticated `401`) all passed.
