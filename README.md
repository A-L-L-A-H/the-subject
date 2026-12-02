<h1 align="center">The Subject</h1>

<p align="center">
  <strong>Self-hosted, anti-mainstream control plane for coding agents across Desktop, Web, CLI, and Mobile.</strong>
</p>

The Subject is a unified cockpit for driving local or remote coding agents (`Codex`, `Claude Code`, `Cursor`, `OpenCode`, `Grok Build`, `Antigravity`, `Kiro`, `Pi`, `Muse Code`, `fx`, and any [ACP](./docs/user/providers-acp.md) agent) behind a single event-sourced WebSocket/Effect runtime — **bring your own subscriptions/keys**, zero mandatory SaaS lock-in, and zero external auth bloat.

---

## What The Subject Does (End-to-End Flow)

Think of **The Subject Server** as the host runtime running where your code and agent CLIs live (your Windows/macOS/Linux PC, home server, or VPS), while **Desktop**, **Web**, **CLI**, and **Mobile** act as fast synchronized cockpits connected to one or more environments.

```
Your Host (Code + Git + Agent CLIs)
  └── The Subject Server (Bun 1.4.5 LTS · SQLite WAL · WebSocket/Effect)
        ├── Desktop App (Electron · native terminal, preview browser, snapshots)
        ├── Web UI (served locally or self-hosted at port 3773)
        ├── CLI (`thesubject` · server, pairing, workflows, doctor)
        └── Mobile App (iOS & Android · approve, steer, inspect diffs remotely)
```

---

## Onboarding to Daily Mastery

### 1. Install & Launch

Choose the surface that fits your setup:

- **Windows / macOS / Linux Desktop App:** Run `bun run dist:desktop:win:x64` (or `bun run --cwd apps/desktop start` during development) to launch the Electron cockpit with bundled server, native terminal, and built-in preview browser.
- **Self-Hosted Docker Server:**
  ```bash
  cp .env.example .env
  docker compose up -d --build
  ```
  Listens on `http://localhost:3773` (`GET /health`) and persists state in `/data`.
- **From Source CLI (Requires `bun@1.4.5` LTS):**
  ```bash
  bun install
  bun x vp run --filter thesubject build
  bun apps/server/dist/bin.mjs --host 0.0.0.0 --port 3773 --no-browser
  ```
  Or for monorepo development: `bun run dev`.

### 2. First-Run Onboarding & Theme DNA

1. **Welcome Screen:** On first launch, The Subject scans your machine for installed coding-agent CLIs and lets you import existing **Claude Code**, **Codex**, or **Pi** sessions (see [Welcome page](./docs/user/welcome-page.md)).
2. **Choose Your Visual DNA (`@thesubject/design-tokens`):** Pick between built-in **`tactical-hud`** (high-contrast dark cockpit) or **`zine-riot`** (ink-on-cream editorial), plus `"subtle"` motion defaults that avoid idle GPU spikes ([Appearance & themes](./docs/user/appearance.md)).
3. **Local Auth (Headless / Remote):** When exposing the server beyond `127.0.0.1`, configure local accounts verified with `argon2id` + HMAC sessions via `thesubject auth` — zero Clerk or external identity SaaS required.

### 3. Connect Your Coding Agents (BYOS)

Open **Settings -> Providers** (or authenticate in your terminal) for at least one installed agent:

- **Direct Sign-In / Auto-Detect:** Codex (`codex login`), Claude Code (`claude auth login`), Antigravity, Cursor, OpenCode, Kiro, Pi, Grok Build, Muse Code, fx, or custom **ACP** binaries.
- Your source code and prompts go directly from your host machine to your chosen provider — never through third-party The Subject cloud servers.

### 4. Daily Coding Workflow

1. **Add a Project:** Point to a Git repo, a multi-repo workspace folder, or start a scratch thread without a folder ([Projects](./docs/user/multi-repo-projects.md)).
2. **Spawn Threads & Isolated Worktrees:** Open a thread in the main checkout, or select **New worktree** so multiple agents implement features in parallel on isolated branches without file conflicts ([Working with threads](./docs/user/thread-sidebar.md)).
3. **Steer & Control Permissions:** Set per-thread safety modes (**Supervised**, **Auto-accept edits**, **Auto**, or **Full access**), queue follow-ups mid-turn, or delegate subtasks to parallel subagents ([Permission modes](./docs/user/permission-modes.md)).
4. **Inspect Live Diffs, Terminal & Preview:** Review turn-by-turn diffs with inline comments, open integrated host terminals, capture desktop window **SnapShots**, or inspect live web apps inside the built-in preview browser ([Diffs](./docs/user/diffs.md), [Built-in browser](./docs/user/browser.md)).
5. **Create & Watch Pull Requests:** Push commits and review/create PRs directly with **GitHub**, **GitLab**, or **Forgejo** ([Source control](./docs/user/source-control.md)).

### 5. Remote Access & Mobile Pairing

Control long-running tasks away from your desk:

- Start the background host daemon (`thesubject up`) and generate a one-time pairing token / QR code (`thesubject pair`).
- Connect from another browser or the **iOS / Android** app over LAN, **Tailscale Serve**, or self-hosted relay ([Remote access](./docs/user/remote-access.md)).

### 6. Automation, Diagnostics & Maintenance

- **Durable Workflows & Schedules:** Run multi-stage automated workflows, scheduled prompts, and webhook triggers ([Workflows](./docs/user/workflows.md), [`t3.json`](./docs/user/t3-json.md)).
- **Health & Repairs:** Run `thesubject doctor` to inspect/repair SQLite WAL state or `thesubject trace` for diagnostics ([CLI reference](./docs/user/cli.md)).

See the complete [User Guide Index](./docs/user/README.md) for feature-by-feature documentation.

---

## Core Architecture & Design DNA

- **Self-Hosted by Default:** Local session verification (`argon2id` under Bun with `scrypt` fallback + HMAC), zero external auth dependencies, clean multi-stage `oven/bun:1-debian` Docker runtime on `/data` with `/health` probes.
- **Anti-Mainstream DNA (`@thesubject/design-tokens` & `@thesubject/design-ui`):** `tactical-hud` dark cockpit and `zine-riot` ink/cream themes (`shonen-anime` and `cozy-story` presets supported), paired with `"subtle"` motion defaults.
- **Focused Source Control:** Supports GitHub, GitLab, and Forgejo.
- **Moonwitness Ready (`@thesubject/intelligence`):** Contract landing zone for local AI runtimes, hybrid model routing, and provenance-backed knowledge/corpus indexing. See [MIGRATION_CONTRACTS.md](./docs/architecture/MIGRATION_CONTRACTS.md).

## Workspace Structure

- `apps/server` — Event-sourced Effect orchestration server, local auth, MCP/ACP bridges, WebSocket transport, and static web bundle host.
- `apps/web` — Modular React + Vite UI (`src/{branding,theme,stores,workspace,components,routes}`).
- `apps/desktop` — Electron desktop wrapper with single-instance coordination, SnapShots, and native preview browser.
- `apps/mobile` — Expo / React Native client for iOS and Android.
- `packages/design-tokens` — `@thesubject/design-tokens`: DNA presets, Riot palette, `--ts-*` / `--mw-*` CSS tokens.
- `packages/design-ui` — `@thesubject/design-ui`: `applyGenreDna`, `BrandMark`, `InkPanel`, `RiotBadge`, `GenreDnaBadge`.
- `packages/intelligence` — `@thesubject/intelligence`: Local AI runtime, routing policy, knowledge/corpus & research contracts.
- `packages/contracts`, `packages/shared`, `packages/client-runtime` — Shared schemas, pure helpers, and multi-surface client state.

## Verification & CI

- **Check Pipeline (`.github/workflows/check.yml`):** Formatting (`vp fmt --check`), linting (`vp lint`), self-host brand/auth guardrails (`check-brand-auth.cjs`), dead-file check (`knip:check:files`), unit tests, production bundle build (`thesubject`), and live `/health` smoke test.
- **Security Pipeline (`.github/workflows/security.yml`):** Secret scanning (`gitleaks`), filesystem vulnerability scan (`trivy`), and dependency audit (`bun audit`).
- **Release Pipeline (`.github/workflows/release.yml`):** Builds server/web tarballs, SHA256 checksums, Docker image verification, and GitHub Releases (`v*.*.*`).

## License, Attribution & Trademarks

- **Attribution:** An unofficial fork based on the T3 Code source code. The Subject is an independent project and is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.
- Source code is licensed under the [MIT License](./LICENSE).
- Brand assets, wordmarks, and trademarks remain governed by [TRADEMARK.md](./TRADEMARK.md).
