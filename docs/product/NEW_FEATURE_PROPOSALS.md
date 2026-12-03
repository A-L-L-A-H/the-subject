# NEW FEATURE PROPOSALS — The Subject (Prompt 04)

> **Scope:** 9 high-leverage feature proposals across every category (`Core`, `Intelligent`, `Advanced`, `Administrative`, `Automation`, `Operational`, `Self-Service`, `Collaboration`, `Future Expansion`).  
> **Mandate:** Zero bloat—every proposal specifies all 15 engineering & product dimensions and reuses existing Effect service boundaries, `packages/contracts`, `packages/intelligence`, and Zine Riot `packages/design-ui`.

---

## F1 [Core]: Worktree Runtime Provisioner

1. **Feature Name:** Worktree Runtime Provisioner (`WorktreeRuntimeService`)
2. **Problem Statement:** `apps/server/src/git` and `workspace` isolate files in Git worktrees, yet parallel agents still collide on `.env` secrets, hardcoded dev ports (`3000`, `5173`, `8080`), and local SQLite state files.
3. **User Value:** Spin up 3–8 parallel feature threads that actually build, boot dev servers, run Playwright/Vitest, and open independent preview tabs without manual port editing or `EADDRINUSE` crashes.
4. **Business Value:** Unlocks genuine parallel multi-agent throughput—The Subject's primary advantage over single-window IDEs and terminal multiplexers.
5. **User Workflow:** Create thread with "Isolated Worktree" -> provisioner hydrates `.env.local` from template + assigns deterministic port block (`PORT`, `VITE_PORT`, `API_PORT`) -> Preview & PTY bind automatically -> Archive/delete reclaims ports, kills child tree PIDs, and removes ephemeral state.
6. **Functional Requirements:**
   - Parse repo `.thesubject/worktree.json` (or defaults) for env templates, setup commands, and port slot count (default 4 contiguous ports per slot).
   - Allocate collision-free port blocks persisted in `statev2.sqlite` + verified via OS socket probe before spawn.
   - Inject `THESUBJECT_WORKTREE_ID`, `THESUBJECT_PORT_BASE`, and mapped port variables into agent PTY (`terminal/Manager.ts`) and preview (`preview/Manager.ts`).
   - Teardown command shuts down registered PIDs, releases port lease, and removes ephemeral worktree DB artifacts cleanly.
7. **Business Rules:**
   - Never touch developer's primary checkout `.env` or `~/.subject/userdata`.
   - Port leases auto-expire if owning PID + worktree folder no longer exist (`diagnostics` reconciliation).
   - Setup hooks must declare bounded timeout (default 120s) and inherit `policy` approval rules.
8. **Data Requirements:** New SQLite projection `worktree_runtime_leases` (`worktree_id`, `thread_id`, `port_base`, `port_count`, `env_hash`, `pid_manifest_json`, `status`, `updated_at`).
9. **API Requirements:** Contract additions in `packages/contracts` (`ProvisionWorktreeRuntime`, `ReleaseWorktreeRuntime`, `GetWorktreeRuntimeStatus`) via `createEnvironmentRpcCommand`.
10. **Dependencies:** `apps/server/src/git`, `apps/server/src/workspace`, `apps/server/src/process`, `apps/server/src/terminal`, `apps/server/src/preview`, `apps/server/src/policy`.
11. **Edge Cases:** Host reboot leaves stale lease; port seized externally after allocation; Windows locked file handles inside `node_modules` during teardown; `.env` contains secret refs requiring `secrets` resolution.
12. **Security Implications:** Secrets copied/injected via memory or scoped `.env.local` with restrictive permissions (`0600` POSIX); never commit provisioned `.env.local` (verify `.gitignore` before writing).
13. **Technical Complexity:** Medium-High (cross-platform PID tree teardown on Windows + POSIX, port probing).
14. **Acceptance Criteria:**
    - Two concurrent worktree threads run independent dev servers + preview browsers simultaneously with zero `EADDRINUSE`.
    - Deleting a worktree cleanly stops spawned runtime processes and frees its port block within 5s.
15. **Success Metrics:** Multi-worktree port/env collision rate < 1%; parallel-worktree session adoption rate.

---

## F2 [Intelligent]: Moonwitness Hybrid Intelligence Router

1. **Feature Name:** Moonwitness Hybrid Intelligence Router (`IntelligenceRouterService`)
2. **Problem Statement:** `packages/intelligence/src/index.ts` is currently a volatile in-memory stub (`createIntelligenceRegistry`), forcing static manual model selection even for auxiliary tasks (title generation, diff summarization, triage, semantic filtering).
3. **User Value:** Save frontier subscription quotas and latency by routing auxiliary or sensitive local tasks to local runtimes (Ollama, `llama.cpp`, vLLM) while reserving frontier cloud CLIs for complex multi-file reasoning—with automatic fallback if either is unavailable.
4. **Business Value:** Operationalizes `mw-moonwitness` directly inside core orchestration, differentiating The Subject as an intelligent, cost-optimal BYOS control plane.
5. **User Workflow:** Register local/remote runtimes in Settings -> pick routing profile (`Local-First`, `Balanced Hybrid`, `Frontier-Only`, `Air-Gapped`) -> inspect `AiRoutingDecision` badge (`LOCAL · qwen2.5-coder` vs `CLOUD · claude`) inside `PaneFrame` -> one-click override on any turn.
6. **Functional Requirements:**
   - Persist `LocalAiRuntimeContract` and `AiRoutingPolicy` in `statev2.sqlite`.
   - Periodic non-blocking health/latency probe for registered local endpoints (`endpointUrl`).
   - Policy-aware `selectRuntime(policy, taskKind, sensitivityLevel, requiredContextWindow)` emitting structured `AiRoutingDecision`.
   - Automatic fallback chain traversal along `policy.fallbackOrder` when primary runtime times out, hits circuit breaker, or fails context check.
7. **Business Rules:**
   - Workspaces tagged `sensitivity = "airgapped"` MUST never fall back to remote cloud runtimes (hard fail-closed with explicit error).
   - `textGeneration` auxiliary jobs (thread titles, commit summaries) default to `preferLocal: true` when a healthy local runtime exists.
8. **Data Requirements:** Tables `intelligence_runtimes`, `intelligence_routing_policies`, and `intelligence_routing_decisions` (ring-buffered telemetry) backed by `packages/intelligence` schemas.
9. **API Requirements:** `IntelligenceRouter` Effect service + RPC endpoints (`ListRuntimes`, `ProbeRuntime`, `UpsertRoutingPolicy`, `ExplainLastDecision`) in `packages/contracts`.
10. **Dependencies:** `packages/intelligence`, `apps/server/src/provider`, `apps/server/src/textGeneration`, `apps/server/src/orchestration-v2`, `apps/server/src/usage`.
11. **Edge Cases:** Local Ollama daemon offline mid-turn; context window overflow requiring escalation to larger remote model; latency SLA (`maxLatencyMs`) violated during streaming start.
12. **Security Implications:** SSRF guardrails on `endpointUrl` (allow localhost/loopback or explicitly allowlisted Tailscale peers); air-gapped tag strictly blocks remote egress.
13. **Technical Complexity:** Medium (clean Effect service layering over existing `packages/intelligence` types).
14. **Acceptance Criteria:**
    - Auxiliary text generation routes locally when healthy local runtime is registered and falls back cleanly on shutdown.
    - `airgapped` policy rejects cloud dispatch in integration tests 100% of the time.
15. **Success Metrics:** % of auxiliary/triage turns offloaded to local runtimes; fallback recovery success rate >= 99%.

---

## F3 [Advanced]: Git-Native Provenance & Decision Lineage Ledger

1. **Feature Name:** Provenance & Decision Lineage Ledger (`ProvenanceLedgerService`)
2. **Problem Statement:** AI-generated commits and checkpoints look identical to hand-authored code in Git history; reviewers lose the causal chain linking prompt, model, workspace rule, and MCP tool evidence.
3. **User Value:** Click any commit, turn diff, or PR line to see the exact prompt intent, model/provider runtime, files verified, and test/MCP evidence that produced it.
4. **Business Value:** Solves enterprise & solo-maintainer trust bottlenecks in AI code review without trapping context in a proprietary SaaS database.
5. **User Workflow:** Agent finishes verified turn -> Subject records `ProvenanceRef` + optional `KnowledgeRecord` -> Git commit/PR appends standardized non-invasive Git trailers (`Subject-Session`, `Subject-Runtime`, `Subject-Trace`) -> Review pane renders stamped `SectionStamp` provenance badge.
6. **Functional Requirements:**
   - Capture `ProvenanceRef` (`sourceId`, `uri`, `locator`, `capturedAtIso`) per checkpoint, diff, and test execution.
   - Configurable Git trailer injection (`off | commit-only | commit-and-pr`, default `commit-only` with human-readable redaction of sensitive prompt bodies).
   - Export structured Decision Lineage Markdown block into PR descriptions (`apps/server/src/pullRequest`).
   - Query commits/threads bidirectionally by session ID or trace hash.
7. **Business Rules:**
   - NEVER include raw secrets, full `.env` contents, or private local absolute paths in Git trailers or PR summaries; hash prompt digest + link local trace ID only.
   - Respect repo config opting out of Git trailer rewriting cleanly.
8. **Data Requirements:** `provenance_ledger` and `knowledge_records` SQLite tables aligned with `ProvenanceRef` and `KnowledgeRecord` in `packages/intelligence`.
9. **API Requirements:** `GetDiffProvenance`, `ExportPrLineageSummary`, `SearchProvenanceByCommit` RPC contracts.
10. **Dependencies:** `packages/intelligence`, `apps/server/src/checkpointing`, `apps/server/src/git`, `apps/server/src/review`, `apps/server/src/pullRequest`.
11. **Edge Cases:** Interactive rebase/amend squashes commit SHAs; user edits agent files manually before committing (mark `provenance_mode = "hybrid-human-edited"`).
12. **Security Implications:** Strict secret-redaction filter (`apps/server/src/secrets`) before writing trailers or PR markdown; no prompt injection leakage into shared PR templates.
13. **Technical Complexity:** Medium.
14. **Acceptance Criteria:** Every checkpoint & agent-authored commit created with provenance enabled resolves back to session metadata, model ID, and verification evidence in < 50ms.
15. **Success Metrics:** Provenance coverage % across agent-assisted commits; PR review turnaround reduction.

---

## F4 [Administrative / Security]: Tamper-Resistant Externalized Audit Sink & Policy-as-Code Engine

1. **Feature Name:** Externalized Hash-Chained Audit Sink & Policy-as-Code (`AuditSinkService` + `PolicyEngineV2`)
2. **Problem Statement:** Auto-mode coding agents executing shell commands inside the workspace risk modifying or deleting logs if logs are mixed into workspace files; meanwhile static global permission dialogs oscillate between noisy interruptions and unsafe blanket approval.
3. **User Value:** Version-control safe `.thesubject/policy.json` team rules (auto-allow unit tests, gate DB migrations/pushes/curl) backed by an unforgeable black-box audit log and one-click CSV/JSON compliance export.
4. **Business Value:** Elevates The Subject from hobbyist wrapper to auditable engineering infrastructure trusted for sensitive client & production repositories.
5. **User Workflow:** Commit optional `.thesubject/policy.json` -> agent invokes tool -> `PolicyEngineV2` computes risk tier (`low` / `medium` / `high` / `critical`) -> System-2 escalates `high`/`critical` with `KeycapHint` (`Y`/`N`/`D`) -> `AuditSinkService` appends hash-chained JSONL entry outside workspace (`~/.thesubject/audit/`) -> inspect/export via Governance tab or CLI.
6. **Functional Requirements:**
   - Append-only JSONL audit writer under isolated host state directory (`THESUBJECT_HOME/audit/YYYY-MM.jsonl`), outside agent workspace write allowlists.
   - Cryptographic `prev_sha256` chaining per entry for tamper verification (`thesubject audit verify`).
   - Declarative policy matcher supporting command prefixes, path globs, MCP tool scopes, and network egress rules, merged with server-authoritative `CLIENT_GUARDED_RPC_SCOPES`.
   - Filterable viewer (by thread, decision `allow|deny|escalate`, risk tier, timeframe) + JSON/CSV export.
7. **Business Rules:**
   - Server-side `ManagedPolicy` hard denials CANNOT be overridden by repository `.thesubject/policy.json` (strict least-privilege precedence: `Managed Hard Deny > Repo Policy > User Session Approval`).
   - Every privileged execution, policy change, and doctor heal action emits an audit record before and after execution; failure to write audit log fails closed on `critical` actions.
8. **Data Requirements:** External append-only hash-chained files in `THESUBJECT_HOME/audit/` + indexed SQLite read mirror `audit_index` for fast UI filtering.
9. **API Requirements:** `QueryAuditEvents`, `VerifyAuditChain`, `ExportAuditBundle`, `EvaluatePolicyPreview` in `packages/contracts`.
10. **Dependencies:** `apps/server/src/policy`, `apps/server/src/auth`, `apps/server/src/workspace`, `apps/server/src/process`, `apps/desktop`.
11. **Edge Cases:** Month-boundary log rotation while preserving hash chain link (`genesis_prev_hash`); agent attempts shell write targeting `THESUBJECT_HOME/audit/` (explicitly blocked by path guard); disk full alert triggers graceful halt on critical tools.
12. **Security Implications:** Protects audit integrity from prompt-injected workspace commands; redact credential values in recorded arguments before hashing/persisting.
13. **Technical Complexity:** Medium-High (canonical JSON hashing, path guardrails, UI viewer).
14. **Acceptance Criteria:**
    - Tampering 1 byte in historical audit JSONL is immediately flagged by `thesubject audit verify`.
    - Managed policy deny rule blocks execution even if repo `.thesubject/policy.json` attempts `allow`.
15. **Success Metrics:** 100% privileged-action audit capture; zero undetected audit chain breaks; reduction in unnecessary modal permission prompts.

---

## F5 [Automation]: Unified Durable Automation & Trigger Engine

1. **Feature Name:** Unified Durable Automation Engine (Consolidating `workflows`, `scheduledTasks`, and `scheduling`)
2. **Problem Statement:** Currently, `apps/server/src/workflows`, `scheduledTasks`, and `scheduling` split similar trigger, cron, delivery proof, and UI (`_chat.workflows` vs `_chat.settings.scheduled-tasks`) concepts into separate machinery.
3. **User Value:** One clean Automation view to build, schedule, trigger (cron, manual, git hook, PR event), monitor, and replay durable background tasks with guaranteed budget limits.
4. **Business Value:** Removes redundant server code and dual UI surfaces while turning unattended automation into a reliable daily driver.
5. **User Workflow:** Open Workflows hub -> choose trigger (`Cron`, `On Git Push`, `Manual`, `Webhook/Relay`) -> select template or TS workflow -> set `F6` token budget + `F4` policy profile -> view deterministic step timeline & audit trace.
6. **Functional Requirements:**
   - Unify cron scheduling (`Schedule.ts`, `DueHint.ts`) as trigger adapters feeding the durable step runner (`workflows/stepServices.ts`).
   - Idempotency keys (`trigger_id + schedule_slot`) preventing duplicate launches across crashes/restarts.
   - Configurable bounded exponential retry + dead-letter state surfaced in `StatusBanner`.
   - Automatic `background/KeepAwake` lease during active step execution, released immediately on completion/abort.
7. **Business Rules:**
   - Every unattended workflow run MUST carry an explicit `AiRoutingPolicy` and `CircuitBreakerBudget` (no unbounded autonomous loops).
   - Migrate existing SQLite scheduled tasks via forward-only schema migration without breaking active user schedules.
8. **Data Requirements:** Consolidated `automation_definitions` and `automation_runs` + `automation_step_checkpoints` tables in `statev2.sqlite`.
9. **API Requirements:** Consolidated RPC namespace replacing fragmented scheduled-task + workflow triggers while preserving backward-compatible CLI aliases during transition.
10. **Dependencies:** `apps/server/src/workflows`, `scheduledTasks`, `scheduling`, `background`, `F2`, `F4`, `F6`.
11. **Edge Cases:** Laptop wakes from sleep with 12 missed hourly cron ticks (coalesce policy: `skip_missed | run_once_latest`, default `run_once_latest`); duplicate relay delivery proofs.
12. **Security Implications:** Scheduled/unattended runs drop to headless policy profile—never silently execute `critical` destructive actions without pre-signed rule or pause-for-human-approval.
13. **Technical Complexity:** Medium-High (clean consolidation migration + UI route merge).
14. **Acceptance Criteria:**
    - Single scheduler & workflow runner handles both cron and event triggers with zero duplicate runs on simulated mid-step server restart.
    - Settings `_chat.settings.scheduled-tasks` cleanly redirects/integrates into unified Workflows hub.
15. **Success Metrics:** Duplicate/missed trigger rate < 0.1%; reduction in maintenance code across scheduling modules.

---

## F6 [Operational]: Cost, Token & Loop Circuit Breakers

1. **Feature Name:** Cost, Token & Loop Circuit Breakers (`CircuitBreakerService`)
2. **Problem Statement:** Agents stuck editing/linting in a loop or spawned unattended in workflows can exhaust user quotas and compute rapidly before anyone notices.
3. **User Value:** Sleep soundly during long runs knowing hard safety ceilings will pause, warn, or gracefully downgrade to a local model before blowing your subscription or wallet.
4. **Business Value:** Protects BYOS users directly from surprise bills/rate-limits and prevents wasted host CPU/GPU cycles.
5. **User Workflow:** Set default per-thread / per-workflow guardrails (`maxTurns`, `maxTokensPerTurn`, `maxEstimatedCostUsd`, `maxConsecutiveIdenticalErrors`) -> live meter in `PaneFrame` turns warning ink -> threshold trips circuit -> thread pauses cleanly with actionable `StatusBanner` (`Resume`, `Switch to Local`, `Rollback Checkpoint`).
6. **Functional Requirements:**
   - Real-time metering hook inside `orchestration-v2` turn loop + `usage/usageAggregation.ts`.
   - Deterministic loop detector (hash of tool name + args + error signature repeated >= N times, default 3).
   - Tri-state breaker per scope (`CLOSED` -> `DEGRADED_LOCAL` optional -> `TRIPPED_PAUSED`).
   - Instant human override (`Grant +N Turns` / `Reset Breaker`) logged to `F4` Audit Sink.
7. **Business Rules:**
   - Circuit trip NEVER kills active git writes mid-syscall; it cleanly cancels pending turn continuation after checkpointing current state.
   - `DEGRADED_LOCAL` action is allowed ONLY if `F2` router has a compatible healthy local runtime configured and policy permits downgrade.
8. **Data Requirements:** `circuit_breaker_policies` and `circuit_breaker_events` in `statev2.sqlite`.
9. **API Requirements:** `UpsertCircuitBreakerPolicy`, `ResetThreadBreaker`, live breaker status deltas in snapshot/milestone stream.
10. **Dependencies:** `apps/server/src/usage`, `orchestration-v2`, `milestones`, `checkpointing`, `F2`, `F4`.
11. **Edge Cases:** Provider CLI omits exact token count (fall back to character-based estimator + turn counter); subagent storm (`invoke_subagent` fan-out shares parent thread budget pool).
12. **Security Implications:** Mitigates denial-of-wallet / resource-exhaustion attacks triggered via malicious repo content or prompt injection.
13. **Technical Complexity:** Medium.
14. **Acceptance Criteria:**
    - Synthetic 3x repeated failing tool-call loop trips breaker automatically before turn 4 and preserves clean git checkpoint.
    - Cross-surface notification reaches web, desktop, and mobile within 2s of trip.
15. **Success Metrics:** Prevented runaway-loop turns; zero unhandled OOM/quota exhaustion incidents in managed workflows.

---

## F7 [Self-Service]: Guided Doctor & Safe Auto-Heal Engine

1. **Feature Name:** Guided Doctor & Safe Auto-Heal Engine (`thesubject doctor --heal` + Self-Service UI)
2. **Problem Statement:** Operational glitches (stale git worktree locks, orphan PTY/server processes, SQLite WAL growth, expired provider sessions, port leaks, corrupt temp preview profiles) require developer forensics today.
3. **User Value:** One click in Settings or one CLI command diagnoses every host issue in seconds, shows an exact dry-run plan, and safely heals recoverable host clutter with rollback safety.
4. **Business Value:** Radically reduces support burden and user churn from environment fragility across Windows, macOS, and Linux.
5. **User Workflow:** Notice degraded `StatusBanner` or run `thesubject doctor` -> inspect categorized findings (`OK`, `WARN`, `FAIL`) -> run `Dry-Run Preview` -> click `Apply Safe Fixes` (`--heal`) -> inspect `F4` audit summary of repairs performed.
6. **Functional Requirements:**
   - Diagnostic checks: Bun/Node runtime version, `git` + worktree consistency, provider CLI availability (`claude`, `codex`, etc.), SQLite integrity + WAL size + backup snapshot readiness, orphan port leases (`F1`), disk space, Tailscale/relay reachability.
   - Strict two-tier fix separation: **Safe Non-Destructive Auto-Heal** (WAL checkpoint, prune verified-deleted git worktrees, release dead PID port leases, rotate expired pairing links) vs **Confirmed Manual Actions** (prune dirty uncommitted worktrees, reset credentials).
   - Mandatory `--dry-run` diff output before any mutation.
7. **Business Rules:**
   - **Invariant (AGENTS.md Safe Operations):** NEVER kill processes by substring/name pattern; match ONLY captured child PIDs or verified socket owner PIDs whose CWD/handle belongs to this installation; NEVER delete dirty uncommitted user code automatically; NEVER touch `~/.subject/userdata`.
   - Always take a pre-heal metadata backup of `statev2.sqlite` before running `DatabaseMaintenance` repair.
8. **Data Requirements:** Ephemeral diagnostic report + persisted remediation entries in `F4` Audit Sink.
9. **API Requirements:** `RunDiagnostics`, `PreviewHealPlan`, `ExecuteSafeHeal` RPC commands + CLI subcommand `thesubject doctor [--heal] [--dry-run] [--json]`.
10. **Dependencies:** `apps/server/src/diagnostics`, `persistence/DatabaseMaintenance.ts`, `observability`, `process`, `git`, `F1`, `F4`.
11. **Edge Cases:** Database locked by hung background server; Windows antivirus holding transient lock on `.sqlite-wal`; non-interactive CI environment.
12. **Security Implications:** Runs strictly under authenticated admin local/CLI scope; read-only diagnostics never leak secret token values in `--json` output (masked tokens only).
13. **Technical Complexity:** Medium.
14. **Acceptance Criteria:**
    - `thesubject doctor --dry-run --json` completes in < 3s without mutating host state.
    - Simulated orphan port lease + stale git worktree prunable entry heals cleanly while dirty uncommitted worktrees are untouched and flagged as `manual-required`.
15. **Success Metrics:** Mean Time to Diagnose (MTTD) < 10s; % of host environment issues resolved self-service without external help.

---

## F8 [Collaboration]: Scoped Ephemeral Review Links & Async Handoff Packs

1. **Feature Name:** Scoped Ephemeral Review Links & Async Handoff Packs (`GuestShareServiceV2`)
2. **Problem Statement:** Sharing an agent's work today requires full screenshots (static, dead) or pairing full workstation access (excessive blast radius).
3. **User Value:** Mint a signed, expiring, read-only (or comment-only) link showing the thread summary, interactive diff, `F3` provenance trace, and optional static preview snapshot—accessible from browser or mobile.
4. **Business Value:** Expands The Subject organically into engineering teams while preserving local-first ownership and minimal server footprint.
5. **User Workflow:** Open completed thread -> click `Create Handoff Pack` -> select scope (`Diff + Provenance`, `Allow Comments`), TTL (`1h`, `24h`, `7d`), single-use or multi-view -> share URL over Tailscale/Relay -> revoke anytime in 1 click.
6. **Functional Requirements:**
   - Cryptographically signed capability token (Argon2id/HMAC-SHA256) bound to exact `(threadId, snapshotCommitSha, scopes, expiresAt)`.
   - Redacted guest view (`apps/web/src/routes/guest.tsx`) excluding host terminal, workspace browser, env secrets, and non-scoped threads.
   - Optional lightweight guest review comments stored on thread review projection.
   - Instant revocation endpoint + automatic scheduled cleanup of expired shares.
7. **Business Rules:**
   - Guest tokens CANNOT invoke providers, mutate git branches, open PTY terminals, or read files outside explicit `diff` hunks attached to the pack.
   - Maximum TTL capped by `ManagedPolicy` (default max 7 days).
8. **Data Requirements:** Enhanced `guest_handoff_packs` table (`pack_id`, `thread_id`, `token_hash`, `scopes_json`, `bundle_digest`, `expires_at`, `revoked_at`).
9. **API Requirements:** `CreateHandoffPack`, `RevokeHandoffPack`, `FetchGuestPack` (public token-scoped route).
10. **Dependencies:** `apps/server/src/guest`, `apps/server/src/review`, `apps/server/src/auth`, `apps/server/src/relay`, `F3`, `F4`.
11. **Edge Cases:** Server sleeps or goes offline (show cached/relay-friendly status banner or exportable self-contained static HTML pack fallback); diff contains accidental secret pattern (run `SecretCheck` before publishing).
12. **Security Implications:** Zero host filesystem traversal; capability tokens hashed at rest; strict CSP & read-only CORS headers on `/guest`.
13. **Technical Complexity:** Medium.
14. **Acceptance Criteria:**
    - Guest token probing any non-guest RPC (`/ws` admin methods, PTY, secrets, sibling threads) receives `403 Forbidden` and writes an audit warning.
    - `SecretCheck` blocks pack creation (or flags redaction) if diff contains unmasked credential patterns.
15. **Success Metrics:** Guest handoff links created per active user; zero cross-scope authorization leaks.

---

## F9 [Future Expansion]: Local Corpus & Cross-Repo Knowledge Index (`mw-moonwitness` Phase 2)

1. **Feature Name:** Local Corpus & Cross-Repo Knowledge Index (`LocalCorpusService`)
2. **Problem Statement:** `CorpusDocumentRef`, `KnowledgeRecord`, and `ResearchQueryContract` exist in `packages/intelligence`, but repos lack persistent local indexing of prior decisions, ADRs, runbooks, and `ProvenanceRef` outcomes across projects.
3. **User Value:** Ask "How did we fix the Bun JSC heap stall or isolate desktop paths?" and retrieve grounded workspace decisions with exact `file://` line locators and commit provenance—entirely locally, even offline.
4. **Business Value:** Creates compounding intelligence moat (`mw-moonwitness`) inside The Subject without requiring external vector SaaS databases.
5. **User Workflow:** Opt-in repo folders/docs for local indexing -> incremental watcher hashes (`contentHash`) changed markdown/code headers -> composer/research query invokes `ResearchQueryContract` using SQLite FTS5 + optional local embeddings (`F2`) -> grounded citations render inline.
6. **Functional Requirements:**
   - Persist `CorpusDocumentRef` and `KnowledgeRecord` in local SQLite (FTS5 lexical index + optional local embedding vector table).
   - Content-hash incremental re-indexing respecting `.gitignore` and `IgnorePatterns.ts`.
   - Strict `corpusIds` ACL filtering so project A queries never leak project B snippets unless explicitly linked.
   - Grounded citation formatting referencing `ProvenanceRef`.
7. **Business Rules:**
   - Opt-in per project; exclude `.env`, secret files, binaries, and `.git/` unconditionally.
   - Index rebuild runs under low-priority background quota (`resourceTelemetry`) to avoid UI frame drops or CPU spikes.
8. **Data Requirements:** `corpus_documents`, `corpus_fts` (SQLite FTS5 virtual table), and `knowledge_records` in `statev2.sqlite` (or dedicated sibling `knowledge.sqlite` to keep core event WAL lean).
9. **API Requirements:** Implements `ResearchQueryContract` + `IndexCorpus` / `PurgeCorpus` RPC endpoints via `packages/intelligence`.
10. **Dependencies:** `packages/intelligence`, `F2`, `F3`, `apps/server/src/workspace/IgnorePatterns.ts`, `resourceTelemetry`.
11. **Edge Cases:** Monorepo with 100k+ files (enforce size cap + ignore rules); deleted branch doc leaves stale entry (incremental hash sweep reconciles).
12. **Security Implications:** Zero unapproved cloud exfiltration; respects per-project ACL isolation and secret ignore patterns.
13. **Technical Complexity:** High (incremental file hashing, FTS5/local embedding sync, throttling).
14. **Acceptance Criteria:**
    - Incremental index update on 1,000 markdown/source docs completes under resource budget without blocking WebSocket loop (`EventLoopMonitor` lag < 20ms).
    - Cross-project query isolation test proves zero leakage across unlinked `corpusIds`.
15. **Success Metrics:** Query citation precision; median query latency < 80ms (lexical) / < 350ms (hybrid local).

---

## UX & Settings IA Consolidation Enabler (Supporting Proposal)

In addition to `F1`–`F9`, **Prompt 04** mandates collapsing the fragmented **28** `_chat.settings.*.tsx` routes into **7 cohesive Zine Riot hubs** (`General & Appearance`, `Providers & Routing`, `Workspaces & Worktrees`, `Safety, Policy & Audit`, `Connections & Devices`, `Automation & Budget`, `Doctor, Storage & Diagnostics`), slashing navigation depth and unifying Desktop, Web, and Mobile (`apps/mobile`) parity.
