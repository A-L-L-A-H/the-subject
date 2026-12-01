# Migration Contracts: `mw-design` & `mw-moonwitness` -> `the-subject`

This repository defines clean, zero-churn landing zones so upcoming modules from `Z:\repo\mw-design` and `Z:\RZ\repository\ecosystem\A-L-L-A-H\mw-moonwitness` slot directly into The Subject without rewriting application shells or transport contracts.

## 1. Visual System & Anti-Mainstream DNA (`mw-design`)

- **Target packages:**
  - `@thesubject/design-tokens` (`packages/design-tokens`)
  - `@thesubject/design-ui` (`packages/design-ui`)
- **DNA presets & defaults:**
  - `GENRE_DNA_PRESETS`: `"tactical-hud"` (default dark cockpit), `"zine-riot"` (default light neo-manga ink/cream), `"shonen-anime"`, `"cozy-story"`.
  - `RIOT_PALETTE`: high-contrast cream paper (`#f5efdf`), ink (`#0a0a0c`), riot yellow (`#ffe031`), hot magenta (`#ff2e88`), and readable cyan (`#0077a8` light / `#00b8f0` dark).
  - `DEFAULT_MOTION_PROFILE`: `"subtle"` — interactive transitions use finite durations (`140ms`) with zero continuous GPU repaint animations.
- **CSS token surface & migration boundary:**
  - `@thesubject/design-tokens/styles.css` exports `--ts-*` custom properties and `--mw-*` compatibility aliases.
  - Applications apply `applyGenreDna(document.documentElement, preset, motionProfile)` at bootstrap without modifying `apps/web/src/components/ui/**` (enforced by `@shadcn/lint` / `shadcn/no-restyle`).

## 2. Modular AI, Knowledge & Corpus Runtime (`mw-moonwitness`)

- **Target package:**
  - `@thesubject/intelligence` (`packages/intelligence`)
- **Contracts provided:**
  - `LocalAiRuntimeContract` — local provider endpoints (Ollama, llama.cpp, etc.), model ID, streaming capability, and context window.
  - `AiRoutingPolicy` & `AiRoutingDecision` — local/remote/hybrid execution locality with ordered fallback selection.
  - `KnowledgeRecord`, `ProvenanceRef`, `CorpusDocumentRef`, `ResearchQueryContract` — provenance-tracked corpus indexing and search interfaces.
  - `IntelligenceRegistry` (`createIntelligenceRegistry()`) — transport-agnostic registry ready for server Effect layer adapters and persistent SQLite/vector stores.

## 3. Runtime, Security & Dependency Baseline (Bun 1.4.5 LTS)

- **Runtime & Package Manager:** `bun@1.4.5` (`bun.lock`, `bunfig.toml`, root `package.json` `workspaces.catalog` & `patchedDependencies`), `oven/bun:1-debian` Docker runtime.
- **Local Password Authentication:** `apps/server/src/auth/local/sessionStore.ts` hashes new verifiers with native `Bun.password.hash` (`argon2id`) when running on Bun and verifies both `$argon2id$` and legacy `salt:hash` `scrypt` verifiers seamlessly.
- **Unified ZIP Streaming & Validation:** Server (`apps/server/src/zipArchive.ts`, `apps/server/src/provider/documentTextWorker.ts`) and shared client runtime (`packages/client-runtime/src/zip/encryptedZip.ts`) standardize on `@zip.js/zip.js@2.25.0` without callback-based `yauzl`.
- **Web State Boundary:** Transport/domain subscriptions stay in `@effect/atom-react`; ephemeral UI layout/interaction state uses `zustand` without cross-layer state duplication.
