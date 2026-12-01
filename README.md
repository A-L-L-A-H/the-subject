<h1 align="center">The Subject</h1>

<p align="center">
  <strong>Self-hosted, anti-mainstream control plane for coding agents across Server, Web, CLI, Desktop, and Mobile.</strong>
</p>

The Subject orchestrates local and remote coding agents (`Codex`, `Claude Code`, `Cursor`, `OpenCode`, `Grok Build`, `Antigravity`, `Kiro`, `Pi`, `Muse Code`, `fx`, and any [ACP](./docs/user/providers-acp.md) agent) behind a unified WebSocket/Effect runtime — with zero mandatory SaaS lock-in, third-party auth SDKs, or enterprise tracker bloat.

## Core Philosophy & Visual DNA

- **Self-Hosted by Default:** Local session verification (`argon2id` under Bun with `scrypt` fallback + HMAC), zero external auth dependencies, clean multi-stage `oven/bun:1-debian` Docker runtime on `/data` with `/health` probes.
- **Anti-Mainstream DNA (`@thesubject/design-tokens` & `@thesubject/design-ui`):** Built-in `tactical-hud` dark cockpit and `zine-riot` ink/cream themes (`shonen-anime` and `cozy-story` presets supported), paired with `"subtle"` motion defaults (zero idle GPU repaint loops).
- **Five Surfaces Kept Intact:** Server + Web (`apps/server`, `apps/web`), CLI (`thesubject`), Electron Desktop (`apps/desktop`), and React Native iOS/Android (`apps/mobile`).
- **Focused Source Control:** Supports GitHub, GitLab, and Forgejo.
- **Moonwitness Ready (`@thesubject/intelligence`):** Clean contract landing zone for local AI runtimes, hybrid model routing, and provenance-backed knowledge/corpus indexing. See [MIGRATION_CONTRACTS.md](./docs/architecture/MIGRATION_CONTRACTS.md).

## Quickstart (Self-Hosted Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

The server listens on `http://localhost:3773` (health check: `GET /health`) and persists runtime state in `/data`.

## Quickstart (From Source CLI / Monorepo)

Requirements: `bun@1.4.5` (LTS).

```bash
bun install
bun x vp run --filter thesubject build
bun apps/server/dist/bin.mjs --host 0.0.0.0 --port 3773 --no-browser
```

For local development across workspaces:

```bash
bun run dev
```

## Workspace Structure

- `apps/server` — Event-sourced Effect orchestration server, local auth, MCP/ACP bridges, WebSocket transport, and static web bundle host.
- `apps/web` — Modular React + Vite UI (`src/{branding,theme,stores,workspace,components,routes}`).
- `apps/desktop` — Electron desktop wrapper with single-instance coordination and native previews.
- `apps/mobile` — Expo / React Native client for iOS and Android.
- `packages/design-tokens` — `@thesubject/design-tokens`: DNA presets, Riot palette, `--ts-*` / `--mw-*` CSS tokens.
- `packages/design-ui` — `@thesubject/design-ui`: `applyGenreDna`, `BrandMark`, `InkPanel`, `RiotBadge`, `GenreDnaBadge`.
- `packages/intelligence` — `@thesubject/intelligence`: Local AI runtime, routing policy, knowledge/corpus & research contracts.
- `packages/contracts`, `packages/shared`, `packages/client-runtime` — Shared schemas, pure helpers, and multi-surface client state.

## Verification & CI

- **Check Pipeline (`.github/workflows/check.yml`):** Formatting (`vp fmt --check`), linting (`vp lint`), self-host brand/auth guardrails (`check-brand-auth.cjs`), dead-file check (`knip:check:files`), unit tests, and production bundle build (`thesubject`).
- **Security Pipeline (`.github/workflows/security.yml`):** Secret scanning (`gitleaks`), filesystem vulnerability scan (`trivy`), and dependency audit.
- **Release Pipeline (`.github/workflows/release.yml`):** Builds server/web tarballs, checksums, Docker image verification, and GitHub Releases (`v*.*.*`).

## License & Trademarks

- Source code is licensed under the [MIT License](./LICENSE).
- Brand assets, wordmarks, and trademarks remain governed by [TRADEMARK.md](./TRADEMARK.md).
