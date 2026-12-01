# Technical Architecture Blueprint

> **Stack Baseline:** `bun@1.4.5` LTS · Effect-TS `4.1.6` · React `19.3.0` (React Compiler) · Vite+ / Rolldown · SQLite WAL · Electron `44.10.1` · Expo React Native

## 1. Existing vs. Target Architecture

- **Event-Sourced Server Core (`apps/server`):** `Orchestrator` -> `EventSink` -> `EffectWorker` backed by SQLite WAL (`statev2.sqlite`, 120 migrations). Services expose `Effect.fn("Service.operation")` with thin HTTP/WS transport handlers.
- **Process & Storage Isolation (Implemented in `e367daeb`):**
  - Default home: `~/.thesubject` (`THESUBJECT_HOME`)
  - Desktop Electron `userData`: `%APPDATA%\thesubject` (`thesubject-dev` in dev)
  - Desktop AppID: `codes.thesubject.desktop`
  - Protocol scheme: `thesubject://` / `thesubject-dev://`
  - Windows single-instance / control pipe: `\\.\pipe\thesubject-app-*`
- **Asset & Build Pipeline:**
  - `vp pack` bundles `apps/server/dist/bin.mjs` + `apps/web/dist` copied into `apps/server/dist/client/`.
  - `scripts/build-desktop-artifact.ts` reads workspace `catalog`/`overrides`/`patchedDependencies`/`trustedDependencies` from root `package.json`, packs `server.asar` + unpacked native addons, builds `native/resource-monitor` (Rust), and outputs signed/unsigned NSIS `.exe` (with Zine Riot `.ico` from `assets/prod/`).
- **Modernization Upgrades Completed:**
  - Native `Bun.password` (`argon2id`) + `scrypt` fallback replacing external auth SDKs (`617483f5`).
  - Streaming `@zip.js/zip.js` reader (`zipFileReader.ts`) replacing legacy `yauzl`.
  - O(1) `process.memoryUsage().heapUsed` under Bun in [HeapAttribution.ts](../../apps/server/src/observability/HeapAttribution.ts), cutting startup time from >120s to **4.3s** (`877f49c7`).

---

## 2. Integration Target (`mw-design` & `mw-moonwitness`)

| Upcoming Module  | Integration Package                              | Contract Boundary                                                                   |
| ---------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `mw-design`      | `packages/design-tokens` + `packages/design-ui`  | `--ts-*` / `--mw-*` CSS tokens, `InkPanel`, `BrandMark`, `applyGenreDna`            |
| `mw-moonwitness` | `packages/intelligence` -> `apps/server` adapter | `LocalAiRuntimeContract`, `AiRoutingPolicy`, `KnowledgeRecord`, `CorpusDocumentRef` |

---

## 3. Performance & Security Invariants

1. **Performance:** No continuous infinite CSS animations; virtualized long timelines; bounded WebSocket push payloads; single-origin Vite dev proxy (never set `VITE_HTTP_URL`/`VITE_WS_URL`).
2. **Security:** Client mutations go exclusively through `createEnvironmentRpcCommand` with `CLIENT_GUARDED_RPC_SCOPES` and server-side enforcement; CI runs Gitleaks, `bun audit`, and Trivy FS scans on every push.
3. **Reuse vs. Refactor Policy:** Reuse `OrchestrationV2`, `Sqlite.ts`, provider adapters, and `client-runtime` intact; refactor only legacy visual chrome (`apps/web/src/components/`) and stale server/desktop test identifiers.
