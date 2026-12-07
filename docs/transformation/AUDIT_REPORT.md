# Forensic Product & Repository Audit Report

> **Repository:** `A-L-L-A-H/the-subject`  
> **Audited Commit Baseline:** `main` @ `da95e15c` (verified `Check` run [`46706395951`](https://github.com/A-L-L-A-H/the-subject/actions/runs/46706395951) `success`)  
> **Audit Date:** `2026-12-02`

## 1. Repository Structural Inventory

The monorepo runs on **Bun `1.4.5` LTS** (`packageManager: "bun@1.4.5"` in [package.json](../../package.json)) with Vite+ (`vp`), Rolldown, Effect-TS `4.1.6`, and React `19.3.0`. It contains **4 application surfaces** and **29 shared packages** plus `evals/`, `oxlint-plugin-thesubject/`, and `scripts/`.

### Applications (`apps/`)

| App                                    | Entry & Primary Role                                                                                                                       | Maturity                                                                        | Verification Evidence                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps/server` (`thesubject`)           | Event-sourced Effect orchestration, SQLite WAL (120 migrations), Argon2id local auth, MCP/ACP bridges, WS/HTTP API, static web bundle host | **Production-ready core**                                                       | Live `GET /health` = `200` in 4.3s under Bun; CI smoke & unit tests pass                                          |
| `apps/web` (`@thesubject/web`)         | React 19 + TanStack Router cockpit across 47 route files (`apps/web/src/routes/`)                                                          | **Production-ready UI** (needs unified Zine Riot pass across secondary screens) | Built `7107` modules; typecheck `5/5` pass                                                                        |
| `apps/desktop` (`@thesubject/desktop`) | Electron 44 wrapper, `server.asar` sidecar, Windows/macOS/Linux installers, SnapShots, built-in preview browser                            | **Windows x64 NSIS verified** side-by-side with The Subject                         | [The-Subject-0.1.13-x64.exe](../../release/The-Subject-0.1.13-x64.exe) built; side-by-side launch `STILL_RUNNING` |
| `apps/mobile`                          | Expo / React Native iOS & Android remote cockpit                                                                                           | **Maintained client**                                                           | Theme/i18n tests pass in CI; on-device E2E requires simulator/device                                              |

### Packages (`packages/`)

- **Core Runtime & State:** `contracts` (84+ schema modules), `shared` (utilities, subpath exports), `client-runtime` (multi-surface connection/domain store), `ssh`, `tailscale`.
- **Design & Intelligence Foundation:** `design-tokens`, `design-ui`, `intelligence` (contracts for `mw-design` & `mw-moonwitness` integration).
- **Agent Adapters:** `provider-core`, `effect-acp`, `effect-codex-app-server`, `provider-acp`, `provider-acp-registry`, `provider-cursor`, `provider-fx`, `provider-grok`, `provider-kiro`, `provider-muse`, `provider-opencode`, `provider-pi`, `provider-testing`.
- **Source Control & Secrets:** `source-control-core`, `source-control-definitions`, `source-control-github`, `source-control-gitlab`, `source-control-forgejo`, `source-control-testing`, `secret-provider-core`, `secret-provider-definitions`.

---

## 2. Classification: Finished vs. Unfinished vs. Tech Debt

### A. Finished & Verified

1. **Bun 1.4.5 LTS Migration (`2ff60b4a`):** Replaced pnpm/Node across root [package.json](../../package.json), `bun.lock`, `bunfig.toml`, [Dockerfile](../../Dockerfile) (`oven/bun:1-debian`), and `.github/workflows/`.
2. **Self-Hosted Security & Auth (`617483f5`, `e64cf618`):** Native `Bun.password` Argon2id hashing with `scrypt` fallback in [sessionStore.ts](../../apps/server/src/auth/local/sessionStore.ts); lazy `Config.fail` in `apps/server/src/cloud/publicConfig.ts`; zero Clerk/external SaaS hard dependency.
3. **Runtime Bottleneck Elimination (`877f49c7`):** Replaced per-span `NodeV8.getHeapStatistics()` (86.9% CPU JSC full-heap walk) with O(1) `process.memoryUsage().heapUsed` in [HeapAttribution.ts](../../apps/server/src/observability/HeapAttribution.ts).
4. **Full Process & Data Isolation from Upstream The Subject (`690ea8d6`, `e367daeb`):**
   - Electron `userData` -> `%APPDATA%\thesubject` ([DesktopUserData.ts](../../apps/desktop/src/app/DesktopUserData.ts))
   - Desktop & Server home -> `~/.thesubject` & `THESUBJECT_HOME` ([DesktopStatePaths.ts](../../apps/desktop/src/app/DesktopStatePaths.ts), [os-jank.ts](../../apps/server/src/os-jank.ts))
   - Protocol scheme -> `thesubject://` / `thesubject-dev://` ([ElectronProtocol.ts](../../apps/desktop/src/electron/ElectronProtocol.ts))
   - Named pipe -> `\\.\pipe\thesubject-app-*` ([desktopAppControl.ts](../../packages/shared/src/desktopAppControl.ts))
   - Desktop AppID -> `codes.thesubject.desktop` ([build-desktop-artifact.ts](../../scripts/build-desktop-artifact.ts))
5. **Zine Riot Visual Asset Pack & Core Tokens (`9060ff4a`, `da95e15c`):** Custom `TS` slashed monogram across `.ico`, PNGs, web favicons, and `BrandMark` ([packages/design-ui/src/index.tsx](../../packages/design-ui/src/index.tsx)).

### B. Contract-Ready / Landing Zones (Not Mockups — Deliberate Pre-Integration Contracts)

- `packages/intelligence/src/index.ts` defines `LocalAiRuntimeContract`, `AiRoutingPolicy`, `KnowledgeRecord`, and `CorpusDocumentRef` ahead of `mw-moonwitness` adapter wiring.

### C. Redundancy, Inconsistencies & Remaining Technical Debt

1. **31 Files with `TODO`/`FIXME`:** Distributed across `apps/` and `packages/` (requires triage per module during P2–P3).
2. **Legacy Identifier Naming Left for Compatibility or Pending Rename:**
   - `subjectcode:*` `localStorage` / IndexedDB keys across `apps/web/src/` (kept deliberately so existing sessions/drafts do not wipe, needs formal migration shim).
   - File asset names `assets/prod/thesubject-black-*.{ico,png}` referenced by [scripts/lib/brand-assets.ts](../../scripts/lib/brand-assets.ts) (content updated to Zine Riot, filenames still prefixed `thesubject-black-*`).
   - Git internal branch config keys `thesubject-merge-base` and config filename `subject.json` / `.subjectcode/vcs.json` documented in [docs/user/thesubject-json.md](../user/thesubject-json.md).
3. **Server Typecheck Lint Debt:** `apps/server` passes runtime compilation and bundling (`vp pack`), while `effect-tsgo` flags pre-existing style suggestions (`TS377141` missing brands, `TS377049` legacy deterministic context keys) excluded from `check.yml`'s Core+Web typecheck gate.
4. **Partial Surface Adoption of `@thesubject/design-ui`:** `packages/design-tokens` and `packages/design-ui` are built and tested, yet many legacy route views in `apps/web/src/components/` still rely on generic shadcn/Tailwind defaults rather than cohesive Zine Riot / Tactical HUD editorial primitives.
5. **Pre-Existing Stale Tests in `scripts/build-desktop-artifact.test.ts`:** 4 tests still expect `.github/workflows/desktop-macos-preview-publish.yml` (removed in workflow consolidation `becc9fe5`) and `THESUBJECT_CLERK_*` macOS passkey env vars.
6. **Bloatware Cleanup Status:** Jira/Linear/1Password/Azure/Bitbucket SaaS integrations were audited out of active product positioning, while legacy doc references (e.g., old doc links or `com.t3tools.*` SnapShot XDG names on Linux) remain to be cleanly archived or migrated in P1/P2.

---

## 3. Audit Conclusions & Preserve-vs-Rebuild Matrix

| Element                                                                                              | Decision                           | Rationale                                                                                 |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| Effect-TS event-sourced orchestration & SQLite WAL (`apps/server`)                                   | **Preserve**                       | Proven reliability, 120 migrations, fast cold boot (4.3s), clean separation from adapters |
| Multi-provider support (Codex, Claude, Cursor, OpenCode, Antigravity, Kiro, Pi, Grok, Muse, fx, ACP) | **Preserve**                       | Core moat — "bring your own subscription" across 10+ harnesses                            |
| Parallel Git Worktrees + Turn Diffs + Built-in Preview Browser                                       | **Preserve & Elevate**             | Highest-value developer workflows; surface them with clearer hierarchy                    |
| Inherited generic shadcn/dashboard chrome in `apps/web/src/components/`                              | **Refactor progressively (P2–P3)** | Replace generic SaaS cards with Zine Riot editorial framing & hairline grids              |
| Legacy `subjectcode` desktop test expectations & macOS/Linux residual IDs                            | **Fix (P0/P1)**                    | Complete cross-OS parity matching Windows isolation                                       |
