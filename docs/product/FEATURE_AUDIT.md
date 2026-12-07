# FEATURE AUDIT — The Subject (Prompt 04)

> **Product:** The Subject — Zine Riot Edition  
> **Scope:** Forensic Product Intelligence Audit across `apps/server` (45 modules), `apps/web` (48 routes), `apps/desktop`, `apps/mobile`, and 29 workspace `packages/*`  
> **Foundations Referenced:** Prompt 02 ([docs/transformation/AUDIT_REPORT.md](../transformation/AUDIT_REPORT.md), [docs/transformation/PRODUCT_ARCHITECTURE.md](../transformation/PRODUCT_ARCHITECTURE.md)) & Prompt 03 ([docs/identity/BRAND_DNA.md](../identity/BRAND_DNA.md), [docs/identity/DESIGN_SYSTEM.md](../identity/DESIGN_SYSTEM.md))

---

## 1. Executive Summary & Methodology

This forensic audit inventories every product capability across The Subject's 4 surfaces (`apps/server`, `apps/web`, `apps/desktop`, `apps/mobile`), 45 server modules under `apps/server/src/`, 48 TanStack routes under `apps/web/src/routes/`, and 29 shared packages under `packages/`. Rather than preserving inherited machinery out of inertia, each feature domain is interrogated on real business value, BYOS (Bring-Your-Own-Subscription) alignment, local-first sovereignty, maintenance cost, and architectural debt.

### Audit Lens

- **Sovereignty & Local-First Integrity:** Does the feature empower users running local CLIs/models without SaaS lock-in?
- **Isolation & Safety:** Does parallel execution isolate state, ports, credentials, and audit trails?
- **Surface Parity:** Does it behave coherently across Web, Desktop (Electron), Mobile (React Native), and CLI?
- **Low-Maintenance Discipline:** Does it avoid brittle third-party glue, redundant schedulers, or UI sprawl?

---

## 2. Domain-by-Domain Feature Inventory (13-Point Forensic Analysis)

### Domain A — Event-Sourced Orchestration, Threading & Checkpointing

- **Feature Name:** Multi-Agent Thread Orchestration, Streaming & Diff Checkpointing
- **Business Purpose:** Provide a deterministic, replayable control plane for spawning, streaming, interrupting, and rolling back coding agent turns.
- **Target User:** Solo engineers, power multi-agent operators, and local-first dev teams driving multiple coding CLIs.
- **User Problem:** Raw terminal coding CLIs lose conversational history, offer no structured turn-level rollback, and overwhelm developers running 3–10 parallel tasks.
- **Current Implementation:** `apps/server/src/orchestration-v2/` (`assistantStreaming.ts`, `AttachmentClaims.ts`, `boundedSnapshotTransport.ts`, `BackgroundWorkStop.integration.test.ts`), `apps/server/src/checkpointing/` (`CheckpointStore.ts`, `CheckpointDiffQuery.ts`, `Diffs.ts`), `apps/server/src/milestones/` (`MilestoneHub.ts`, `OrchestrationMilestones.ts`), web routes `apps/web/src/routes/_chat.$environmentId.$threadId.tsx`, `_chat.new.tsx`, `_chat.draft.$draftId.tsx`, and `packages/client-runtime`.
- **Business Logic:** Turns append immutable domain events via Effect services into SQLite WAL projections; diffs capture pre/post filesystem snapshots; bounded snapshot transport caps WebSocket frame payloads to preserve UI responsiveness.
- **Data Dependencies:** `statev2.sqlite` (event journal + read projections + 120 schema migrations in `apps/server/src/persistence/`), git index refs via `checkpointCaptureIndex.ts`.
- **API Dependencies:** WebSocket RPC contracts in `packages/contracts`, bounded snapshot streaming, `orchestration-v2` command handlers.
- **User Journey:** Open thread (`/welcome` -> `_chat.new` -> `_chat.$environmentId.$threadId`) -> submit prompt -> observe streamed tool/diff updates -> checkpoint/revert if needed -> merge.
- **Current Limitations:** No native loop/cost circuit breaker during autonomous tool spirals; diffs track code changes but lack rich prompt-to-commit provenance trailers.
- **Technical Debt:** Legacy `subjectcode:*` client storage keys and partial `apps/server` `effect-tsgo` brand typing warnings outside CI typecheck scope.
- **Usage & Value Assessment:** **Core Crown Jewel — Very High Value.** Primary reason developers choose The Subject over raw terminal multiplexers.
- **Improvement Opportunities:** Attach `ProvenanceRef` trailers to checkpoints/commits; wire real-time token/loop circuit breakers; expose Milestone health inline in Zine Riot `PaneFrame` headers.

---

### Domain B — Provider Harnesses, ACP & Intelligence Substrate

- **Feature Name:** Multi-Provider Agent Runtime Adapters & Moonwitness Intelligence Landing Zone
- **Business Purpose:** Wrap heterogeneous BYOS CLIs and ACP-compliant agents behind one unified capability/session contract.
- **Target User:** Developers switching across Codex, Claude Code, Cursor, Grok, Kiro, Muse, OpenCode, Pi, FX, Antigravity, and local LLMs.
- **User Problem:** Every coding agent exposes incompatible flags, auth flows, MCP wiring, and streaming formats.
- **Current Implementation:** `apps/server/src/provider/` (`AcpRegistrySessions.ts`, `AntigravityAuth.ts`, `agentContextBudget.json`), `apps/server/src/textGeneration/` (`AntigravityTextGeneration.ts`, `ClaudeTextGeneration.ts`, `CodexTextGeneration.ts`), `packages/provider-*` (`core`, `acp`, `acp-registry`, `cursor`, `fx`, `grok`, `kiro`, `muse`, `opencode`, `pi`, `testing`), `packages/effect-acp`, `packages/effect-codex-app-server`, and `packages/intelligence/src/index.ts` (`createIntelligenceRegistry`, `LocalAiRuntimeContract`, `AiRoutingPolicy`, `KnowledgeRecord`).
- **Business Logic:** Provider registry discovers installed binaries/ACPs, tracks context budgets (`agentContextBudget.json`), normalizes turns into Effect streams, and provides an in-memory routing stub in `packages/intelligence`.
- **Data Dependencies:** Provider auth sessions, OS Keychain/secret store, `packages/intelligence` (currently volatile in-memory `Map`).
- **API Dependencies:** Stdio/JSON-RPC/ACP bridges, provider-specific auth handoff endpoints, `packages/contracts`.
- **User Journey:** Configure providers (`_chat.settings.providers.tsx`) -> pick model in composer -> execute turn across chosen CLI.
- **Current Limitations:** `packages/intelligence` is an un-persisted in-memory registry with naive first-match selection; zero cost/latency/privacy-aware hybrid routing between local Ollama/llama.cpp runtimes and frontier cloud models.
- **Technical Debt:** Fragmented capability negotiation across legacy text-generation helpers vs newer ACP registry adapters.
- **Usage & Value Assessment:** **Strategic Differentiator — Very High Value.** Zero lock-in BYOS portability.
- **Improvement Opportunities:** Rebuild `packages/intelligence` backing as SQLite-persisted Moonwitness Hybrid Intelligence Router (`F2`) with local health probing and automatic cheap/local fallback.

---

### Domain C — Git, Worktrees, VCS Drivers, PR & Review

- **Feature Name:** Parallel Git Worktrees, Multi-Forge VCS Drivers, PR & Review Surfaces
- **Business Purpose:** Isolate concurrent coding-agent edits on separate branches/worktrees and integrate GitHub/GitLab/Forgejo review flows.
- **Target User:** Engineers running parallel feature, bugfix, and audit agents simultaneously.
- **User Problem:** Concurrent agents editing one working directory corrupt each other's git index, `.env`, dev servers, and SQLite databases.
- **Current Implementation:** `apps/server/src/git/` (`GitManager.ts`, `GitWorkflowService.ts`, `linkCreatedPullRequest.test.ts`), `apps/server/src/vcs/` (`GitVcsDriver.ts`, `CheckoutCloner.ts`), `apps/server/src/workspace/` (`KnownWorkspaces.ts`, `IgnorePatterns.ts`, `LayoutCommandApprovals.ts`), `apps/server/src/pullRequest/` (`PullRequestProviderRegistry.ts`, `PullRequestReadCache.test.ts`), `apps/server/src/review/` (`ReviewService.ts`), `apps/server/src/sourceControl/` (`ServerSourceControlHost.ts`, `builtInDrivers.ts`), `packages/source-control-*` (`core`, `definitions`, `github`, `gitlab`, `forgejo`, `testing`), routes `_chat.pull-requests.tsx`, `_chat.settings.worktrees.tsx`, `_chat.settings.source-control.tsx`.
- **Business Logic:** Creates git worktrees under managed paths, resolves ignore rules, caches PR status across GitHub/GitLab/Forgejo drivers, and links PRs to threads.
- **Data Dependencies:** Host `.git` objects/refs, workspace config, PR read cache in SQLite.
- **API Dependencies:** Local `git` CLI, GitHub/GitLab/Forgejo APIs/CLIs, RPC worktree endpoints.
- **User Journey:** Launch thread in new worktree -> agent writes code -> inspect diff/review -> open linked PR.
- **Current Limitations:** Isolation stops at files—worktrees still collide on `.env` secrets, dev server ports (e.g., `:3000`, `:5173`), and local dev SQLite files; `git`/`vcs`/`sourceControl` module boundaries overlap unnecessarily.
- **Technical Debt:** Three parallel server folders (`git`, `vcs`, `sourceControl`) split related abstractions; stale orphaned worktrees accumulate when crashes occur.
- **Usage & Value Assessment:** **High Value Core.** Essential for multi-agent velocity, hampered today by environment collisions.
- **Improvement Opportunities:** Add `F1 Worktree Runtime Provisioner` (`.env` hydration + deterministic port blocks + teardown hooks); clarify `git`/`vcs`/`sourceControl` layering; auto-prune orphaned worktrees via Doctor (`F7`).

---

### Domain D — Terminal, Embedded Preview Browser & MCP Apps

- **Feature Name:** Integrated PTY Terminal, Built-in Preview Browser & Interactive MCP Apps
- **Business Purpose:** Keep shell execution, live web previewing, PDF/HTML rendering, and rich MCP tool UIs inside the workspace loop.
- **Target User:** Full-stack developers and QA reviewers inspecting agent-built UIs.
- **User Problem:** Context switching across external terminals, browsers, and IDE windows breaks agent supervision speed.
- **Current Implementation:** `apps/server/src/terminal/` (`Manager.ts`, `NodePtyAdapter.test.ts`), `apps/server/src/preview/` (`Manager.ts`, `DesktopBrowserChannel.ts`, `PdfDocumentNavigation.ts`), `apps/server/src/htmlRender/` (`headlessChrome.ts`, `publicProxy.ts`), `apps/server/src/mcp/` (`AcpMcpStdioBridge.ts`), `apps/server/src/mcpApps/` (`McpAppRequests.ts`, `McpAppModelContext.ts`), routes `_chat.settings.browser.tsx`.
- **Business Logic:** PTY sessions attach to thread workspaces; preview manager proxies local dev URLs and relays Electron browser channels; MCP apps register rich UI payloads in context.
- **Data Dependencies:** Ephemeral PTY buffers, local preview proxy state, MCP app snapshots.
- **API Dependencies:** `node-pty`, WebSocket binary/text terminal frames, Chromium/Electron `webview`, MCP stdio/HTTP transports.
- **User Journey:** Agent edits app -> built-in preview opens localhost port -> user inspects live UI or drops down to integrated terminal.
- **Current Limitations:** Preview lacks automatic awareness of worktree-assigned ports (without `F1`); PTY/browser tool executions lack a consolidated tamper-resistant external audit export.
- **Technical Debt:** Cross-platform PTY lifecycle edge cases on Windows vs POSIX orphan process cleanup.
- **Usage & Value Assessment:** **High Value.** Strongly differentiates The Subject from chat-only wrappers.
- **Improvement Opportunities:** Auto-bind preview tabs to `F1` per-worktree allocated ports; integrate orphan PTY reaping into `F7` Self-Healing Doctor.

---

### Domain E — Local Auth, Pairing, Guest Links, Relay & Peer Mesh

- **Feature Name:** Argon2id Local Auth, QR Pairing, Remote/Relay Transport & Guest Links
- **Business Purpose:** Enable secure remote control from `app.thesubject.codes`, LAN/Tailscale, or React Native Mobile without central account dependencies.
- **Target User:** Mobile/remote engineers supervising long-running desktop workstations.
- **User Problem:** Opening a local workstation agent server to mobile or remote browsers risks unauthorized RCE if auth or transport is fragile.
- **Current Implementation:** `apps/server/src/auth/` (`EnvironmentAuth.ts`, `dpop.ts`), `apps/server/src/persistence/` (`AuthSessions.ts`, `AuthPairingLinks.ts`, `AuthConnectDevices.ts`), `apps/server/src/environment/` (`ServerEnvironment.ts`, `DirectEndpoints.ts`, `RemoteOpenTargets.ts`), `apps/server/src/peer/` (`PeerClientPairing.ts`, `PeerForwarding.ts`), `apps/server/src/relay/` (`AgentAwarenessRelay.ts`, `relayEnvironmentClient.ts`), `apps/server/src/guest/` (`GuestShareService.ts`, `guestAttachments.ts`), `packages/tailscale`, `packages/ssh`, web routes `pair.tsx`, `connect.tsx`, `connect-agent.tsx`, `approve-agent.tsx`, `guest.tsx`.
- **Business Logic:** Argon2id credential verification, DPoP proof-of-possession tokens, one-time pairing codes (`thesubject pair`), Tailscale/SSH/relay forwarding, and guest read views.
- **Data Dependencies:** `AuthSessions`, `AuthPairingLinks`, `AuthConnectDevices` tables in `statev2.sqlite`, local `secrets`.
- **API Dependencies:** HTTP `/oauth`, `/ws`, `/api`, WebSocket relay frames, OS network/Tailscale CLI.
- **User Journey:** Run server (`--share` or desktop host) -> scan QR (`pair.tsx` or mobile) -> control threads remotely -> optionally issue guest link.
- **Current Limitations:** Guest sharing (`guest.tsx`) is basic and lacks cryptographic time-bounded scope packs with diff+provenance bundles (`F8`); remote connection setups are split across `environment`, `peer`, `relay`, `connect`, and `_chat.settings.connections`.
- **Technical Debt:** Split responsibility across `environment`/`peer`/`relay` increases onboarding friction when Tailscale/relay fails mid-session.
- **Usage & Value Assessment:** **Signature Moat — Very High Value.** Core pillar #3 ("Remote ready") in `AGENTS.md`.
- **Improvement Opportunities:** Consolidate remote endpoint profiles cleanly; upgrade `guest` into `F8` Scoped Ephemeral Review Links & Async Handoff Packs; automate stale pairing-token expiry cleanup.

---

### Domain F — Workflows, Scheduled Tasks & Background Power Management

- **Feature Name:** Durable TypeScript Workflows, Cron Scheduled Tasks & Host Keep-Awake
- **Business Purpose:** Run unattended coding, triage, audit, or verification jobs on triggers/schedules while preventing host sleep interruptions.
- **Target User:** Power users automating nightly refactors, PR checks, or recurring maintenance.
- **User Problem:** Long-running agent flows die when laptops sleep, or lack durable retry/resume across server restarts.
- **Current Implementation:** `apps/server/src/workflows/` (`api.ts`, `triggers.ts`, `stepServices.ts`, `runReferences.ts`), `apps/server/src/scheduledTasks/` (`ScheduledTaskService.*.test.ts`, `Schedule.ts`, `RelayDeliveryProof.ts`), `apps/server/src/scheduling/` (`Scheduler.ts`, `DueHint.ts`), `apps/server/src/background/` (`BackgroundPolicy.ts`, `HostPowerMonitor.ts`, `KeepAwake.ts`), routes `_chat.workflows.tsx`, `_chat.settings.scheduled-tasks.tsx`.
- **Business Logic:** Scheduler wakes due tasks; workflows persist durable step checkpoints; background monitor toggles OS keep-awake assertions when active work runs.
- **Data Dependencies:** Workflow step state & scheduled task definitions in SQLite.
- **API Dependencies:** Effect runtime fibers, cron parser, OS power assertions, RPC triggers.
- **User Journey:** Define workflow or scheduled task -> trigger manually or via cron -> monitor run state in `_chat.workflows.tsx`.
- **Current Limitations:** Dual parallel subsystems (`workflows` vs `scheduledTasks` + `scheduling`) duplicate trigger models, UI routes (`_chat.workflows` vs `_chat.settings.scheduled-tasks`), and retry semantics; lacks mandatory budget caps & externalized audit enforcement (`F4`/`F6`).
- **Technical Debt:** Overlapping scheduler engines & inconsistent delivery proof abstractions.
- **Usage & Value Assessment:** **High Strategic Potential, Currently Fragmented.**
- **Improvement Opportunities:** Consolidate `workflows`, `scheduledTasks`, and `scheduling` into `F5 Unified Durable Automation & Trigger Engine` governed by `F4` Policy-as-Code and `F6` Circuit Breakers.

---

### Domain G — Policy, Governance, Observability, Diagnostics & Usage

- **Feature Name:** Permission Policy Engine, Diagnostics, Resource Telemetry & Usage Accounting
- **Business Purpose:** Enforce safe boundaries around agent commands, track token/resource consumption, and diagnose server stalls or host issues.
- **Target User:** Security-conscious developers, operators, and maintainers debugging performance.
- **User Problem:** Auto-mode agents can execute dangerous commands, spike CPU/heap (e.g., prior JSC `HeapAttribution` stall fixed in `877f49c7`), or burn unexpected quotas without visibility.
- **Current Implementation:** `apps/server/src/policy/` (`ManagedPolicy.ts`, `managedLimits.ts`, `managedProviders.ts`, `managedSettings.ts`), `apps/server/src/diagnostics/` (`ProcessDiagnostics.ts`, `TraceDiagnostics.ts`, `ProcessResourceMonitor.ts`), `apps/server/src/observability/` (`HeapAttribution.ts`, `EventLoopMonitor.ts`, `DefectReporter.ts`, `BrowserTraceCollector.ts`), `apps/server/src/resourceTelemetry/` (`HostResources.ts`, `DesktopTelemetryReceiver.ts`), `apps/server/src/usage/` (`usageAggregation.ts`, `CodexUsageHistory.ts`, `UsageLimitSources.ts`), `apps/server/src/telemetry/` (`AnalyticsService.ts`, `FeatureUsage.ts`), routes `_chat.usage.tsx`, `_chat.settings.diagnostics.tsx`, `_chat.settings.maintenance.tsx`.
- **Business Logic:** Evaluates managed policy rules, aggregates token usage from provider sources, samples event loop/CPU/heap metrics (now O(1) under Bun via `process.memoryUsage().heapUsed`), and exposes trace reports.
- **Data Dependencies:** Usage history tables, defect/trace buffers, host telemetry snapshots.
- **API Dependencies:** RPC diagnostics/usage queries, OS process inspection, Electron IPC telemetry channel.
- **User Journey:** View quota in `_chat.usage.tsx` or debug issue in `_chat.settings.diagnostics.tsx` / CLI diagnostics.
- **Current Limitations:** Policy rules lack repo-checked declarative `.thesubject/policy.json` profiles + System-2 risk escalation; audit logs reside inside or adjacent to general runtime storage rather than an isolated tamper-resistant append-only sink (`F4`); `diagnostics` identifies issues without safe guided `--heal` remediation (`F7`).
- **Technical Debt:** Split across 5 observability/metrics modules (`diagnostics`, `observability`, `resourceTelemetry`, `telemetry`, `usage`) with uneven client surfacing.
- **Usage & Value Assessment:** **Mission-Critical Operational Backbone.**
- **Improvement Opportunities:** Add `F4 Tamper-Resistant Externalized Audit Sink & Policy-as-Code`, `F6 Cost & Loop Circuit Breakers`, and `F7 Guided Doctor & Safe Auto-Heal Engine`.

---

### Domain H — Desktop Shell, Mobile App, Design System, Settings IA & Legacy Bloat

- **Feature Name:** Multi-Surface Packaging, Side-by-Side Desktop Isolation, Settings IA, Zine Riot UI & Legacy Remnants
- **Business Purpose:** Deliver cohesive local/desktop/mobile UX with distinct visual identity and zero configuration collisions.
- **Target User:** All end users across Windows/macOS/Linux Desktop, Web, and iOS/Android Mobile.
- **User Problem:** Legacy The Subject origins left visual sameness, crowded 28-tab Settings IA, and residual cloud/issue-tracker complexity that distracts from core agent control.
- **Current Implementation:**
  - **Design System (Prompt 03 Upgraded):** `packages/design-tokens/src/{styles.css,index.ts}`, `packages/design-ui/src/index.tsx` (`BrandMark`, `BrandWordmark`, `SectionStamp`, `KeycapHint`, `PaneFrame`, `EmptyZineState`, `StatusBanner`).
  - **Desktop Isolation:** `apps/desktop/src/` (`DesktopUserData.ts`, `DesktopStatePaths.ts`, `DesktopConfig.ts`, `ElectronProtocol.ts`, `installer.nsh`), `apps/server/src/desktopUpdate/`.
  - **Settings & Clutter:** **28** separate `_chat.settings.*.tsx` routes in `apps/web/src/routes/`.
  - **Legacy/Bloated Modules:** `apps/server/src/cloud/` (`bootService.ts`, `CliTokenManager`, Clerk/SaaS artifacts), `apps/server/src/issue/` & `apps/server/src/triage/` (`IssueTrackerConnections.ts`, external issue tracker host glue), `apps/server/src/feedback/`, `apps/server/src/secrets/` (`SecretRequests.ts` overlapping simple env/keychain patterns), `apps/server/src/speech/` (`CloudSpeech.ts`).
- **Business Logic:** Electron wraps web bundle + local server binary (`THESUBJECT_HOME` / `%APPDATA%\thesubject`); web exposes 28 nested settings routes; `issue`/`triage`/`cloud` maintain secondary SaaS/tracker integrations.
- **Data Dependencies:** Local settings JSON, `statev2.sqlite`, Electron `userData`, React Native AsyncStorage/SecureStore.
- **API Dependencies:** Electron IPC, `thesubject://` custom protocol, named pipe `\\.\pipe\thesubject-app-*`, third-party issue APIs.
- **User Journey:** Install Desktop `.exe` -> onboarding (`welcome.tsx`) -> chat workspace -> dig through 28 settings tabs to configure behavior.
- **Current Limitations:** 28 settings routes induce severe cognitive overload; `cloud` and external `issue` tracker glue expand maintenance surface without strengthening core coding-agent supervision; `design-tokens`/`design-ui` are built as standalone packages but not yet wired deeply across all 48 web routes and mobile screens.
- **Technical Debt:** 4 stale assertions in `scripts/build-desktop-artifact.test.ts`; internal `assets/prod/thesubject-black-*` filenames; 31 files containing `TODO`/`FIXME`; legacy `subjectcode:*` localStorage/key remnants.
- **Usage & Value Assessment:** **Mixed — Core Shell/Identity = Critical Keep; Settings Sprawl & Cloud/Issue Bloat = Prune/Consolidate.**
- **Improvement Opportunities:** Collapse 28 settings routes into 7 cohesive domain hubs; deprecate/remove `cloud` SaaS remnants and non-core external tracker bloat after migration window; propagate `packages/design-ui` across every primary pane.

---

## 3. Master Classification Matrix (Keep / Improve / Rebuild / Consolidate / Replace / Remove / Missing)

| Bucket                                 | Features / Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Justification & Impact Analysis                                                                                                                                                                                                                                                                                                          |
| :------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **KEEP**                               | `orchestration-v2`, `persistence` (`statev2.sqlite` + WAL), `checkpointing`, `provider-*` + `effect-acp`, `terminal`, `preview`, `auth` (`Argon2id` + `dpop`), `device` QR pairing, `background`/`KeepAwake`, `observability` (O(1) Bun `HeapAttribution`), `apps/desktop` side-by-side isolation, `packages/design-tokens` & `packages/design-ui`                                                                                                                                                     | Proven core moat: deterministic local event log, fast 4.28s cold boot under Bun, zero-collision Windows isolation, authentic Zine Riot identity primitives.                                                                                                                                                                              |
| **IMPROVE**                            | `workspace` & `git` worktrees (`F1`), `policy` approval engine (`F4`), `usage` accounting (`F6`), `diagnostics` (`F7`), `review` & `pullRequest` provenance (`F3`), `guest` scoped review (`F8`), `speech` ergonomics, `mcp`/`mcpApps`                                                                                                                                                                                                                                                                 | High-value existing capabilities whose ceiling is unlocked by isolation, circuit breakers, lineage trailers, and guided recovery.                                                                                                                                                                                                        |
| **REBUILD**                            | `packages/intelligence` (volatile in-memory stub -> persistent **Moonwitness Hybrid Router `F2`** & **Local Corpus Index `F9`**), **Settings IA** (28 `_chat.settings.*.tsx` routes -> 7 task-oriented hubs), legacy `subjectcode:*` client storage keys                                                                                                                                                                                                                                               | Current stub cannot route real workloads or retain knowledge; 28 fragmented settings tabs hurt discoverability and mobile parity.                                                                                                                                                                                                        |
| **CONSOLIDATE**                        | `workflows` + `scheduledTasks` + `scheduling` -> **Unified Durable Automation Engine (`F5`)**; `git` + `vcs` + `sourceControl` layering; `environment` + `peer` + `relay` remote profile UX; `diagnostics` + `observability` + `resourceTelemetry` health surface                                                                                                                                                                                                                                      | Eliminates duplicate scheduler logic, overlapping git/vcs abstractions, and split user configuration paths.                                                                                                                                                                                                                              |
| **REPLACE**                            | Ad-hoc provider selection -> **Policy-driven `AiRoutingPolicy` (`F2`)**; workspace-adjacent logs -> **Tamper-resistant Externalized Audit Sink (`F4`)**; residual `assets/prod/thesubject-black-*` internal icon filenames -> `thesubject-*` asset naming                                                                                                                                                                                                                                                      | Enforces security boundary separation, model-routing predictability, and 100% brand hygiene.                                                                                                                                                                                                                                             |
| **REMOVE** _(with impact analysis)_    | 1. Legacy `apps/server/src/cloud/` SaaS auth/Clerk remnants<br>2. Heavyweight external issue-tracker sync glue (`apps/server/src/issue/` & `triage/` external host bloat, keeping lightweight local Git/PR issue link references)<br>3. Redundant `_chat.settings.{beta,labs}.tsx` split flags<br>4. Stale assertions in `scripts/build-desktop-artifact.test.ts`                                                                                                                                      | **Impact Check:** `cloud` has zero active local-first product value after Argon2id cutover; external Jira/Linear bi-directional tracker sync duplicates dedicated PM tools and adds high API/secret drift liability—retain only optional read-only link refs on PRs/threads while deprecating full host sync cleanly via migration flag. |
| **MISSING** _(New Innovation Targets)_ | `F1` Worktree Runtime Provisioner (`.env` + ports + ephemeral DB)<br>`F2` Moonwitness Hybrid Intelligence Router<br>`F3` Git-Native Provenance & Decision Lineage Ledger<br>`F4` Externalized Tamper-Resistant Audit Sink & Policy-as-Code<br>`F5` Unified Durable Automation & Trigger Engine<br>`F6` Cost, Token & Loop Circuit Breakers<br>`F7` Guided Doctor & Safe Auto-Heal Engine<br>`F8` Scoped Ephemeral Review Links & Async Handoff Packs<br>`F9` Local Corpus & Cross-Repo Knowledge Index | Closes every gap discovered across Prompts 01–03 and 2025–2026 coding-agent industry evolution (detailed in [PRODUCT_OPPORTUNITIES.md](./PRODUCT_OPPORTUNITIES.md) & [NEW_FEATURE_PROPOSALS.md](./NEW_FEATURE_PROPOSALS.md)).                                                                                                            |
