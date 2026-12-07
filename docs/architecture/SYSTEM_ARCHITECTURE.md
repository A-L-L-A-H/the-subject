# SYSTEM ARCHITECTURE — The Subject (Prompt 05)

> **Architectural Identity:** Local-First Modular Effect Monolith with Off-Thread SQLite Workers, Isolated Agent Worktrees, and Multi-Surface Thin Clients  
> **Foundations:** Verified against `apps/*`, `packages/*`, `Dockerfile`, `docker-compose.yml`, [docs/internals/01_architecture.md](../internals/01_architecture.md), [SECURITY.md](../../SECURITY.md), and Prompt 04 ([docs/product/*.md](../product/FEATURE_AUDIT.md)).

---

## 1. Current-State Architecture Audit

| Layer                         | Verified Implementation in Repository                                                                                                                                                                                    | Evidence Path                                                                                                     | Status / Notes                                                                          |
| :---------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| **Web Client**                | React + Vite SPA, 48 TanStack routes (incl. 28 `_chat.settings.*.tsx`), consumes `packages/design-tokens` / `design-ui` + `packages/client-runtime`                                                                      | `apps/web/src/routes/`, `packages/design-tokens`, `packages/design-ui`                                            | Settings IA slated for 28 -> 7 hub consolidation (Prompt 04)                            |
| **Desktop Shell**             | Electron wrapper bundling server runner + Vite UI; isolated via `THESUBJECT_HOME`, `%APPDATA%\thesubject`, `~/.thesubject`, `thesubject://`, pipe `\\.\pipe\thesubject-app-*`; native modules excluded from main startup | `apps/desktop/src/`, `apps/desktop/package.json`                                                                  | Verified side-by-side coexistence with `The Subject (Beta).exe` (`e367daeb`)                |
| **Mobile Client**             | React Native iOS/Android connecting over LAN/Tailscale/Connect Relay via `packages/client-runtime`                                                                                                                       | `apps/mobile/`                                                                                                    | Feature parity gap on newer admin/doctor controls                                       |
| **Backend Control Plane**     | Effect TypeScript modular server (`apps/server/dist/bin.mjs`), 45 domain directories, Bun `1.4.5` LTS / Node compatible                                                                                                  | `apps/server/src/` (45 modules)                                                                                   | Verified `4.28s` cold `/health` boot after O(1) `HeapAttribution.ts` fix (`877f49c7`)   |
| **API / Transport**           | Single-origin HTTP (`/api`, `/oauth`, `/.well-known`, `/mcp`, `/guest`) + authenticated WebSocket (`/ws`) with DPoP & short-lived WS tickets                                                                             | `packages/contracts`, `apps/server/src/auth/RpcAuthorization.ts`, `docs/internals/04_environment-auth.md`         | Enforced wire budgets (`transferBudgetV2.integration.test.ts`)                          |
| **Database**                  | SQLite (`statev2.sqlite`, WAL mode, `busy_timeout=5000`, `foreign_keys=ON`, `auto_vacuum=INCREMENTAL`, `journal_size_limit=128MB`) via `@thesubject/shared/nodeSqliteClient` with `readerWorker` + `writerWorker`        | `apps/server/src/persistence/Sqlite.ts`, `Migrations/` (120 + 11 V2 migrations)                                   | Cleanup note: `Sqlite.ts:118` retains legacy `"service.name": "subjectcode-server"` tag |
| **In-Memory Hubs / Cache**    | `CommandOutputHub.ts` (live PTY/command stdout bypass), `PullRequestReadCache`, `createIntelligenceRegistry` (volatile `Map` stub)                                                                                       | `apps/server/src/orchestration-v2/CommandOutputHub.ts`, `pullRequest/`, `packages/intelligence/`                  | `packages/intelligence` requires SQLite persistence upgrade (`F2`/`F9`)                 |
| **Queues & Async Workers**    | Transactional outbox (`orchestration_v2_effect_outbox`) drained by `EffectWorker.ts`; parallel `workflows` (`workflow_*`) and `scheduledTasks`/`scheduling`                                                              | `apps/server/src/orchestration-v2/EffectWorker.ts`, `workflows/`, `scheduledTasks/`                               | `workflows` + `scheduledTasks` + `scheduling` flagged for `F5` unification              |
| **File, Git & Checkpointing** | Managed worktrees + `WorkspaceFileSystem.ts` write containment; hidden Git ref checkpoints (`CheckpointStore.ts`, `checkpoint_diff_blobs`); canonical-inode `AssetAccess.ts`                                             | `apps/server/src/git/`, `checkpointing/`, `workspace/`, `assets/`                                                 | Needs `F1` `.env` & port isolation + `F4` externalized `THESUBJECT_HOME/audit/`         |
| **Third-Party Integrations**  | BYOS provider CLIs (`claude`, `codex`, `cursor`, `grok`, `kiro`, `muse`, `opencode`, `pi`, `fx`, `acp`), Git forges (GitHub/GitLab/Forgejo), optional external issue trackers                                            | `packages/provider-*`, `packages/source-control-*`, `apps/server/src/issue/`                                      | External `issue` tracker glue & `cloud/` SaaS auth flagged for removal/deprecation      |
| **Authentication & AuthZ**    | Local `Argon2id` credentials, `DPoP` binding, 1-time QR pairing (`AuthPairingLinks`), narrow-only scopes (`RpcAuthorization.ts`, `McpToolAccess.ts`), `ManagedPolicy` ceilings                                           | `apps/server/src/auth/`, `policy/`, `SECURITY.md`                                                                 | Zero SaaS identity dependency                                                           |
| **Deployment & CI/CD**        | Multi-stage Docker (`oven/bun:1-debian`, non-root `uid=1001`, `/data`, `:3773`), Windows NSIS `.exe` installer, GitHub Actions CI                                                                                        | `Dockerfile`, `docker-compose.yml`, `.github/workflows/{check,security,release,desktop-release,mobile-build}.yml` | Multi-OS `Release` preview `46700566696` verified                                       |
| **Network & Remote**          | Loopback + Vite dev proxy; Tailscale peer discovery, SSH tunneling, Connect Relay (`peer`, `relay`), QR pairing                                                                                                          | `packages/tailscale`, `packages/ssh`, `apps/server/src/{peer,relay,environment}`                                  | No baked `VITE_HTTP_URL` / `VITE_WS_URL` invariant                                      |
| **Monitoring & Telemetry**    | `HeapAttribution.ts`, `EventLoopMonitor.ts`, `DefectReporter.ts`, `HostResources.ts`, `AnalyticsService.ts`, `usageAggregation.ts`                                                                                       | `apps/server/src/{observability,diagnostics,resourceTelemetry,telemetry,usage}`                                   | Ready for `F6` circuit breakers & `F7` `doctor --heal`                                  |

### Items Not Verifiable Inside This Repository

- **Hosted The Subject Connect Relay Infrastructure:** External relay server topology, hardware specs, regional failover, and fleet SLAs live outside this workspace (codebase covers client/server relay protocol integration only).
- **Production Fleet Load & Concurrency Distributions:** No live customer production telemetry store exists inside the repo; scale assumptions in [SCALABILITY_STRATEGY.md](./SCALABILITY_STRATEGY.md) are documented engineering hypotheses pending benchmark execution.
- **Runtime Load Benchmarks for Proposed `F1`–`F9`:** `F1`–`F9` tables/services are target architecture specs from Prompt 04 and are not yet exercised by `vp run report:server`.

---

## 2. Target Architecture Overview

```mermaid
flowchart TD
    subgraph CLIENTS["Thin Authenticated Clients (Zero Workspace Truth)"]
        WEB["Web App (apps/web + Zine Riot UI)"]
        DESK["Desktop Electron Shell (apps/desktop)"]
        MOB["Mobile App (apps/mobile)"]
        CLI["thesubject CLI / doctor"]
        CR["packages/client-runtime + packages/contracts"]
        WEB --> CR
        DESK --> CR
        MOB --> CR
    end

    subgraph TRANSPORT["Single-Origin / Authenticated Edge"]
        HTTP["HTTP + DPoP + WS Tickets + /mcp OAuth + /guest HMAC"]
        RELAY["Tailscale / SSH / Peer / Connect Relay"]
    end

    subgraph SERVER["Modular Effect Control Plane (apps/server on Bun 1.4.5)"]
        AUTHZ["Auth + RpcAuthorization + PolicyEngineV2 (F4)"]
        ORCH["Pure Orchestrator + EventSink + EffectWorker"]
        HUB["CommandOutputHub (Stdout Bypass) + MilestoneHub"]
        MW["Moonwitness Router & Corpus (F2 / F9)"]
        WK["Worktree Provisioner (F1) + Git / Checkpoints / Provenance (F3)"]
        AUTO["Unified Automation (F5) + Circuit Breakers (F6) + Doctor (F7)"]
    end

    subgraph ISOLATION["Host Persistence & Child Process Boundaries"]
        SQL["statev2.sqlite (WAL + readerWorker + writerWorker)"]
        KS["knowledge.sqlite (F9 FTS5 / Optional)"]
        AUD["THESUBJECT_HOME/audit/*.jsonl (Append-Only Hash Chain F4)"]
        PROCS["Provider CLIs / PTY Shells / Worktree Dev Servers / Previews"]
        GIT["Git Repos + Worktrees + Hidden Checkpoint Refs"]
    end

    CR --> HTTP
    CLI --> HTTP
    RELAY --> HTTP
    HTTP --> AUTHZ
    AUTHZ --> ORCH
    ORCH --> HUB
    ORCH --> MW
    ORCH --> WK
    ORCH --> AUTO
    AUTHZ --> AUD
    ORCH --> SQL
    MW --> KS
    WK --> PROCS
    WK --> GIT
    AUTO --> SQL
```

---

## 3. Architectural Style Evaluation & Choice

| Pattern Evaluated                                                                  | Scale & Latency Fit                                                             | Operational Burden                                                       | Failure Isolation                                                                                              | Verdict for The Subject                                                                                                  |
| :--------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| **Distributed Microservices + Kafka/Redis**                                        | High network serialization latency on local workstation; excessive RAM overhead | Very High (multi-container orchestration breaks 1-click Desktop install) | Process-level                                                                                                  | **Rejected** — Severe overengineering for a local-first workstation host (`AGENTS.md` / YAGNI).                          |
| **Serverless Functions + Cloud DB**                                                | Cold starts, breaks local filesystem/PTY/CLI execution and offline usage        | Medium SaaS ops                                                          | Function-level                                                                                                 | **Rejected** — Violates local-first OS execution & BYOS zero-lock-in identity.                                           |
| **Unstructured Single-Process Monolith**                                           | Fast RPC, low memory                                                            | Low                                                                      | Poor (native/DB I/O can freeze event loop)                                                                     | **Rejected** — Blocking SQLite or Electron native modules crash UI responsiveness.                                       |
| **Hybrid Local-First Modular Effect Monolith + Child/Worker Isolation** _(Chosen)_ | Sub-ms IPC/SQLite reads, bounded WS frames, 4.28s cold boot                     | Low (single Bun/Node server + Electron bundle + Docker container)        | Strict Effect layer boundaries + off-thread SQLite workers + OS child process isolation for CLIs/PTYs/previews | **Adopted** — Best match for workstation sovereignty, Desktop bundling, Docker hosting, and multi-device remote control. |

_(Formal decisions and trade-offs are recorded in [ARCHITECTURE_DECISION_RECORDS/README.md](./ARCHITECTURE_DECISION_RECORDS/README.md).)_

---

## 4. API & Integration Boundaries (Prompt 06 Readiness)

1. **Typed Contract Ownership (`packages/contracts` & `packages/intelligence`):** Every RPC, WebSocket delta, auth token exchange, and intelligence routing schema lives in Effect Schema modules inside `packages/contracts` (plus runtime contracts in `packages/intelligence`). Clients import schemas directly via `packages/client-runtime` (`createEnvironmentRpcCommand`), never ad-hoc fetch wrappers.
2. **Protocol Versioning & Backward Compatibility:** Additive schema fields with optional defaults; WebSocket/client-server mismatch degrades gracefully; auth keeps legacy `scopes` alongside fine-grained `permissions` during transitions ([04_environment-auth.md](../internals/04_environment-auth.md)).
3. **Boundary Security Rules:**
   - `/ws`: Short-lived ticket from authenticated HTTP; per-RPC scope checked in `RpcAuthorization.ts`.
   - `/mcp`: Strictly `mcp-client` OAuth PKCE; every non-`/mcp` route rejects it.
   - `/guest`: Signed HMAC pack token (`F8`); never touches `auth_sessions` or mutating RPCs.
   - Outbound provider CLIs & Local LLMs (`F2`): Bounded connect/stream timeouts (`1500ms` health probe, turn circuit breakers `F6`), SSRF loopback/Tailscale allowlist on local AI endpoints, zero fallback on `airgapped` workspaces.
4. **Handoff to Prompt 06:** Prompt 06 finalizes exact RPC method signatures, OpenAPI/Schema payloads, rate-limit headers, and WebSocket delta topics within these exact domain boundaries.
