# AUTOMATION STRATEGY — The Subject (Prompt 04)

> **Philosophy:** A local-first agent control plane must run reliably for months with **minimal human maintenance**, **zero silent destructive mutations**, and **deterministic, auditable recovery**.

---

## 1. Strategic Pillars for Low-Maintenance Operations

1. **Zero-Config Defaults, Declarative Overrides:** Out-of-the-box defaults (`worktree` port pool `31000..49000`, local-first auxiliary routing when Ollama/llama.cpp is detected, 3-strike loop circuit breaker, safe WAL checkpointing) require zero tuning; power teams override once via `.thesubject/policy.json` or `.thesubject/worktree.json`.
2. **Self-Service Over Operator Intervention:** Users diagnose provider disconnects, re-pair mobile devices, clean up orphaned worktrees, and share scoped handoff links without editing raw SQLite files or killing processes manually.
3. **Fail-Closed Safety on Privileges, Fail-Graceful on Telemetry:** Critical privilege or audit disk errors halt the tool call; non-critical analytics/probes degrade cleanly without crashing threads or slowing `/health` boot (preserving our verified `4.28s` cold boot ceiling).

---

## 2. Self-Service User Workflows

| Self-Service Task                              | Old Friction                                                    | Target Automated Workflow                                                                             | Surface Coverage                  |
| :--------------------------------------------- | :-------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :-------------------------------- |
| **Desktop Install & Side-by-Side Coexistence** | Shared `userData` / `SingletonLock` collisions with The Subject | Isolated `THESUBJECT_HOME`, `%APPDATA%\thesubject`, `thesubject://`, and `\\.\pipe\thesubject-app-*`  | Desktop installer + CLI           |
| **Provider CLI Verification**                  | Cryptic runtime failures mid-turn                               | Pre-flight binary/auth probe in Providers hub & `thesubject doctor` showing exact fix command         | Web, Desktop, Mobile, CLI         |
| **Remote / Mobile Pairing**                    | Manual URL copying or expired QR confusion                      | One-click `thesubject pair` / QR with automatic token invalidation & DPoP Tailscale continuity        | Desktop, Web (`pair.tsx`), Mobile |
| **Worktree Cleanup**                           | Forgotten directories & dangling dev servers                    | Archive/Delete Worktree wizard stops tracked PIDs, releases ports, and prunes git worktree atomically | Web, Desktop, CLI                 |
| **External Review Sharing**                    | Screenshots or risky full pairing access                        | 1-click Scoped Handoff Pack (`F8`) with automatic `SecretCheck` + instant TTL/revoke                  | Web (`/guest`), Mobile            |

---

## 3. Automated Validation, Reconciliation & Notification Loops

### A. Validation Before Execution (Pre-Flight)

- **Schema Validation:** Every `.thesubject/policy.json`, `.thesubject/worktree.json`, and automation schedule validates via Effect Schema before save; malformed repo policy triggers `StatusBanner` warning and fails safe to interactive approval.
- **Pre-Turn Provider & Budget Check:** `orchestration-v2` validates `F2` runtime health + `F6` circuit-breaker state _before_ invoking a turn, avoiding wasted partial setup.
- **Secret Leak Guard:** `SecretCheck.ts` automatically scans candidate `F8` Guest Packs and `F3` Git trailers/PR lineage summaries before publishing.

### B. Background Reconciliation (Non-Blocking & Bounded)

- **Worktree & Lease Reconciler:** At server startup and on thread archive, compare `worktree_runtime_leases` against active OS child PIDs and `git worktree list`. Reclaim only leases whose tracked PID is dead _and_ path/branch match.
- **Auth & Guest Expiry Sweeper:** Lightweight interval sweeps expired `AuthPairingLinks` and `guest_handoff_packs` without waking idle user sessions.
- **SQLite WAL Checkpoint Guard:** Monitor `statev2.sqlite-wal` byte size; execute non-blocking `PRAGMA wal_checkpoint(PASSIVE)` when exceeding safe thresholds, escalating to `TRUNCATE` only during quiet idle windows or explicit `thesubject doctor --heal`.

### C. Actionable Cross-Surface Notifications

- **Severity Tiers:**
  - `INFO`: Auxiliary task auto-routed locally (`F2`), quiet completion of scheduled automation (`F5`).
  - `WARN`: Circuit breaker reaches 80% token/turn budget (`F6`), local runtime fallback triggered, `StatusBanner` displays concise ink tag.
  - `ACTION_REQUIRED`: System-2 High/Critical Policy Escalation (`F4`), Circuit Breaker `TRIPPED_PAUSED` (`F6`), `MANUAL_ONLY` dirty worktree conflict (`F7`).
- **Delivery:** Pushed over WebSocket `milestones` to Web/Desktop and mobile notification hooks with deep links straight to the paused thread.

---

## 4. Intelligent Error Detection & Safe Self-Healing Matrix

```mermaid
flowchart LR
    E["Fault Detected by Monitor or Doctor"] --> C{"Deterministic Pattern & Reversible?"}
    C -- No --> M["Flag MANUAL_REQUIRED with Exact Evidence & Rollback Steps"]
    C -- Yes --> S{"On Safe Allowlist?"}
    S -- No --> M
    S -- Yes --> B["Snapshot Metadata + Dry-Run Diff"]
    B --> H["Execute Bounded Heal Action"]
    H --> A["Append Before/After Record to F4 External Audit Sink"]
```

### Safe Auto-Heal Allowlist vs. Prohibited Denylist

| Category                | Permitted (`AUTO_SAFE` under `doctor --heal` / reconciler)                                                                                                                      | STRICTLY PROHIBITED (Never Auto-Execute)                                                                                  |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------ |
| **Git & Worktrees**     | Prune git worktree admin metadata when folder was already deleted by user; clean stale `.git/worktrees/*/locked` older than threshold with dead tracked PID                     | Deleting a worktree containing uncommitted changes, untracked user files, or unpushed commits; running `git reset --hard` |
| **Processes & Ports**   | Send `SIGTERM` (then `SIGKILL` after grace period) ONLY to PIDs spawned and tracked by Subject's own `process` registry + matching CWD/socket; release dead port leases in `F1` | `pkill -f`, `pgrep \| kill`, or killing any process by name/path substring (`AGENTS.md` Safety Invariant #1)              |
| **Database & Storage**  | Run `PRAGMA wal_checkpoint`; purge expired pairing/guest tokens; trim ring-buffered trace tables older than retention window after metadata backup                              | Touching `~/.subject/userdata` (`AGENTS.md` Safety Invariant #2); dropping event journal tables; deleting secrets         |
| **AI Routing & Quotas** | Auto-failover between healthy runtimes along `AiRoutingPolicy.fallbackOrder`; trip Circuit Breaker (`TRIPPED_PAUSED`) after 3 identical tool failures                           | Auto-recharging paid APIs, bypassing `airgapped` locality lock, or lowering `ManagedPolicy` hard denials                  |

---

## 5. Centralized Configuration, Audit Trails & CI Guardrails

- **Single Typed Configuration Contract:** All thresholds (breaker defaults, WAL thresholds, port pool bounds, guest max TTL, retention days) live in `packages/contracts` schemas with single-source validation and sane defaults.
- **Externalized Append-Only Audit Trail (`F4`):** Every automated heal, cron slot run, circuit-breaker trip, and policy override writes `{ timestampIso, ruleId, actor: "system_reconciler" | "doctor" | "user", beforeState, afterState, entrySha256 }` to `THESUBJECT_HOME/audit/YYYY-MM.jsonl`.
- **Developer & CI Guardrails (`vp run check:changed`):**
  - Keep `Check` and `Security` GitHub Actions green on every PR.
  - Enforce `shadcn/no-restyle`, `thesubject/no-low-value-comments`, `i18n:check`, and side-by-side desktop/state isolation tests so refactors never silently reintroduce `subjectcode` collisions or boot regressions (protecting O(1) Bun `HeapAttribution` boot).
