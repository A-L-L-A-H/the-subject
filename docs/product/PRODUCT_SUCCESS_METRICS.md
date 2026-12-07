# PRODUCT SUCCESS METRICS — The Subject (Prompt 04)

> **Purpose:** Define concrete, instrumentable KPIs, reliability SLOs, security invariants, and low-maintenance targets aligned with `apps/server/src/{observability,resourceTelemetry,usage,diagnostics}` and `docs/internals/16_performance-regressions.md`.  
> **Epistemic Discipline:** Verified repository baselines are separated explicitly from post-implementation target KPIs/SLOs.

---

## 1. Verified Current Baselines (Observed in Repository)

| Baseline Metric                                 | Observed Value                                                                                 | Evidence Source                                                                        |
| :---------------------------------------------- | :--------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| **Cold Server `/health` Boot Time (Bun 1.4.5)** | `4.28s` (`200 OK`)                                                                             | Commit `877f49c7` fixing `HeapAttribution.ts` to O(1) `process.memoryUsage().heapUsed` |
| **Desktop Side-by-Side Coexistence**            | Isolated (`%APPDATA%\thesubject`, `.thesubject`, `thesubject://`, `\\.\pipe\thesubject-app-*`) | Commit `e367daeb`, verified alongside running `The Subject (Beta).exe`                     |
| **Server Domain Surface**                       | 45 directories in `apps/server/src/`                                                           | Direct repository enumeration                                                          |
| **Web Settings Route Sprawl**                   | 28 separate `_chat.settings.*.tsx` routes (of 48 total routes)                                 | `apps/web/src/routes/` enumeration                                                     |
| **Shared Intelligence Substrate**               | 1 volatile in-memory registry (`createIntelligenceRegistry`)                                   | `packages/intelligence/src/index.ts`                                                   |

---

## 2. Product Value & UX Targets

| KPI                                                                    | Target SLO                                               | Feature Tied | Instrumentation Hook                                        |
| :--------------------------------------------------------------------- | :------------------------------------------------------- | :----------- | :---------------------------------------------------------- |
| **Parallel Worktree Port/Env Collision Rate**                          | `< 1%` of provisioned worktrees                          | `F1`         | `worktree_runtime_leases` conflict / rollback counter       |
| **Worktree Provisioning Latency (excl. custom npm install)**           | `<= 2.0s` median                                         | `F1`         | `OrchestrationMilestones.ts` span (`worktree.provision.ms`) |
| **Auxiliary Task Local Offload Ratio** (when local runtime configured) | `>= 80%` of title/summary/triage tasks                   | `F2`         | `intelligence_routing_decisions` (`locality = "local"`)     |
| **Provenance Coverage Rate** (opt-in projects)                         | `>= 98%` of agent-authored commits                       | `F3`         | `provenance_ledger` vs checkpoint commit ratio              |
| **Settings Discovery Consolidation**                                   | `28 -> 7` hubs (`75%` route reduction)                   | Settings IA  | Route count & mobile navigation depth audit                 |
| **Runaway Loop Contained Rate**                                        | `100%` of 3x identical failing tool loops paused cleanly | `F6`         | `circuit_breaker_events` (`reason = "identical_loop"`)      |

---

## 3. Reliability, Performance & Multi-Surface SLOs

| SLO                                  | Target                                             | Feature / Module                                   | Verification Method                                      |
| :----------------------------------- | :------------------------------------------------- | :------------------------------------------------- | :------------------------------------------------------- |
| **Cold Server `/health` Boot**       | `<= 5.0s` (protect `4.28s` baseline)               | `apps/server/src/observability/HeapAttribution.ts` | Release smoke check on `ubuntu-latest` & Bun binary      |
| **Event Loop Lag (Idle / Indexing)** | `< 20ms` p95                                       | `EventLoopMonitor.ts`, `F9`                        | Periodic non-blocking sampling in `observability`        |
| **WebSocket Snapshot Frame Budget**  | Strictly bounded per `boundedSnapshotTransport.ts` | `orchestration-v2`                                 | Wire-budget assertions (`16_performance-regressions.md`) |
| **Worktree Teardown Completion**     | `<= 5.0s` for tracked PIDs + port lease free       | `F1`, `process`                                    | Integration test & teardown duration metric              |
| **Automation Slot Accuracy**         | `< 0.1%` duplicate or silently dropped runs        | `F5`                                               | `automation_runs` idempotency audit                      |
| **Side-by-Side Isolation Integrity** | `100%` zero writes to `~/.subject/userdata`        | `apps/desktop`, `F7`                               | Static guard test + Windows side-by-side boot test       |

---

## 4. Security & Governance Metrics

| Governance KPI                                 | Target                                                 | Feature          | Verification Hook                              |
| :--------------------------------------------- | :----------------------------------------------------- | :--------------- | :--------------------------------------------- |
| **Privileged Tool Audit Completeness**         | `100%` `PRE_EXEC` + `POST_EXEC` logged                 | `F4`             | `thesubject audit verify` hash-chain validator |
| **Audit Chain Tamper Detection**               | `100%` detection of 1-byte/deleted lines               | `F4`             | `VerifyAuditChain` integrity unit + CLI test   |
| **Air-Gapped Locality Enforcement**            | `0` remote cloud calls when `airgapped` set            | `F2`             | Policy enforcement integration test            |
| **Guest Scope Enforcement**                    | `100%` `403` on non-guest RPC probes; `0` secret leaks | `F8`             | `GuestShareService` + `SecretCheck` test suite |
| **Credential Redaction in Provenance & Audit** | `0` unmasked keys/tokens written                       | `F3`, `F4`, `F8` | `SecretCheck.ts` pattern scanner               |

---

## 5. Low-Maintenance & Self-Healing Operational KPIs

| Operational KPI                                 | Target                                                                                                                   | Feature | Instrumentation Hook                           |
| :---------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :------ | :--------------------------------------------- |
| **Mean Time to Diagnose (`thesubject doctor`)** | `<= 10s` (CLI `--dry-run` `<= 3s`)                                                                                       | `F7`    | Diagnostic check wall-clock timing             |
| **Safe Self-Healing Resolution Rate**           | `>= 85%` of recoverable local host clutter (stale leases, WAL size, missing pruned worktree refs) auto-fixed under audit | `F7`    | `doctor --heal` outcome classification metrics |
| **Unintended Destructive Heal Incidents**       | `0` (hard invariant)                                                                                                     | `F7`    | Strict `AUTO_SAFE` allowlist + dry-run gates   |
| **Quota & Loop Circuit Breaker Saves**          | Measurable count of halted runaway turns before cap breach                                                               | `F6`    | `circuit_breaker_events` telemetry             |

---

## 6. Local-First Privacy & Instrumentation Architecture

1. **Local Storage First:** Operational metrics (`usage`, `diagnostics`, `resourceTelemetry`, `intelligence_routing_decisions`, `circuit_breaker_events`) reside first and foremost in the user's local `THESUBJECT_HOME` SQLite/audit files.
2. **Zero Mandatory Telemetry Exfiltration:** Product analytics (`apps/server/src/telemetry/`) MUST honor explicit user opt-out and NEVER upload code snippets, prompts, `.env` keys, repo paths, or audit contents.
3. **Lightweight Sampling:** Metrics collection MUST run O(1) or ring-buffered asynchronously without stalling `orchestration-v2` turns or inflating `statev2.sqlite-wal`.
