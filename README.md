<h1 align="center">The Subject</h1>

<p align="center">
  <strong>Self-hosted, anti-mainstream control plane for coding agents across Desktop, Web, CLI, and Mobile.</strong>
</p>

The Subject is a unified cockpit for driving local or remote coding agents (`Codex`, `Claude Code`, `Cursor`, `OpenCode`, `Grok Build`, `Antigravity`, `Kiro`, `Pi`, `Muse Code`, `fx`, and any [ACP](./docs/user/providers-acp.md) agent) behind a single event-sourced WebSocket/Effect runtime — bring your own subscriptions or keys, with no mandatory SaaS lock-in.

**Production release: `1.0.0`**

---

## What The Subject Does

The **Subject Server** runs where repositories and coding-agent CLIs live. Desktop, Web, CLI, and Mobile are synchronized clients for one or more environments.

```text
Your Host (Code + Git + Agent CLIs)
  └── The Subject Server (Bun 1.4.5+ · SQLite WAL · WebSocket/Effect)
        ├── Desktop App (Electron · terminal, preview browser, snapshots)
        ├── Web UI (local or self-hosted at port 3773)
        ├── CLI (`thesubject` · server, pairing, workflows, diagnostics)
        └── Mobile App (iOS & Android · approval, steering, diffs)
```

---

## Install and Use 1.0.0

Choose the intended surface below. A successful workflow configuration or package manifest is not proof that a registry or store endpoint is already public.

### Server and Docker

**Source build (local):** Build and run The Subject directly from this checkout:

```bash
cp .env.example .env
docker compose build thesubject
docker compose up -d thesubject
curl http://localhost:3773/health
```

Or run the server directly with Bun `1.4.5` or newer:

```bash
bun install
bun x vp run --filter thesubject build
bun apps/server/dist/bin.mjs --host 0.0.0.0 --port 3773 --no-browser
```

For local development, `bun run dev` starts the monorepo development server and web UI.

**Release GHCR image (when a stable workflow run has actually published it):**

```bash
cp .env.example .env
docker pull ghcr.io/a-l-l-a-h/the-subject:1.0.0
docker compose up -d --no-build thesubject
curl http://localhost:3773/health
```

The release workflow is configured to publish stable `ghcr.io/a-l-l-a-h/the-subject:1.0.0` and move `latest`; it is configured to publish nightlies under immutable `nightly-<YYYYMMDD>-<run>-<short-sha>` tags. These are workflow intentions, not evidence that a registry is accessible. Verify availability with `docker pull` and do not treat this as proof until the pull succeeds. Compose also supports `docker compose build thesubject` for a local source build, so the GHCR and source paths are separate.

The compose service listens on `http://localhost:${THESUBJECT_PORT:-3773}`, stores persistent host state in `/data`, and exposes the Web UI and API. Review [docker-compose.yml](./docker-compose.yml) and [.env.example](./.env.example) before exposing the host beyond localhost.

### Desktop

Desktop source and development launch:

```bash
bun run start:desktop
```

This repository's release workflow builds platform installers and attaches them to GitHub Releases. Download a Desktop installer from [GitHub Releases](https://github.com/A-L-L-A-H/the-subject/releases) only after confirming that the desired `1.0.0` assets are listed. Desktop includes the Electron cockpit, bundled server, native terminal, preview browser, and project/worktree controls. Desktop installs the host runtime automatically. Other machines and browser/mobile clients can connect after [remote access](./docs/user/remote-access.md) is configured.

### CLI / npm

The CLI launcher package name is **`thesubject`**. The release workflow is configured to publish stable/nightly launcher packages with npm trusted publishing, but this repository does not independently prove that `t3@1.0.0` is currently resolvable. Verify the registry first:

```bash
npm view t3@1.0.0 version
npx t3@1.0.0 --help
npx t3@1.0.0 serve
```

Use the platform installer endpoints only when their availability is verified externally:

```bash
# macOS / Linux, after verifying https://thesubject.codes/install.sh
curl -fsSL https://thesubject.codes/install.sh | sh

# Windows PowerShell, after verifying https://thesubject.codes/install.ps1
irm https://thesubject.codes/install.ps1 | iex
```

Common commands: `thesubject`, `t3 serve`, `t3 up`, `t3 pair`, `t3 status`, `t3 update`, `t3 service`, `t3 doctor`, and `t3 thread`. The complete command list is in the [CLI reference](./docs/user/cli.md).

### Web

Open `http://localhost:3773` after starting the server, Desktop, or Docker host. The web UI is the same project/thread/workflow surface available in Desktop. For access outside the host, configure [remote access](./docs/user/remote-access.md), then open the server URL or pairing link on the other device.

### Mobile

The mobile source is an Expo / React Native iOS and Android client. Run it from the source checkout with the normal Expo/React Native tooling:

```bash
bun install
cd apps/mobile
bun run ios       # macOS with Xcode configured
bun run android   # Android SDK/emulator configured
```

`apps/mobile/package.json` defaults the mobile app to display version `1.0.0`, and `apps/mobile/eas.json` defines development, preview, TestFlight, and production build profiles. Those files configure local/EAS builds only; they do not establish an App Store or Google Play listing. No repository workflow in this checkout is evidence of store approval or publication. Pair a phone with a running server over LAN, Tailscale, or The Subject Connect, then approve, steer, and inspect threads remotely.

---

## First-Run Onboarding

1. **Welcome:** Add at least one provider under **Settings → Providers** or import an existing Claude Code, Codex, or Pi session ([Welcome page](./docs/user/welcome-page.md)).
2. **Visual DNA:** Choose `tactical-hud` or `zine-riot`; motion defaults to `subtle` ([Appearance](./docs/user/appearance.md)).
3. **Add a project:** Point to a Git repository or folder, or start a scratch thread ([Projects](./docs/user/multi-repo-projects.md)).
4. **Start a thread:** Select a provider and permission mode, then review diffs and terminal output ([Working with threads](./docs/user/thread-sidebar.md), [Permission modes](./docs/user/permission-modes.md)).
5. **Pair remotely:** Start `t3 up`, create a pairing link with `t3 pair`, or configure **Settings → Sharing & access** ([Remote access](./docs/user/remote-access.md)).

---

## Coding-Agent Providers

Open **Settings → Providers** and authenticate at least one installed coding agent:

- Codex: `codex login`
- Claude Code: `claude auth login`
- Cursor: `agent login`
- OpenCode: `opencode auth login`
- Kiro: `kiro-cli login`
- Grok Build: `grok login`
- Pi: run `pi`, then `/login`
- Muse Code: `muse login`
- fx: `fx login`
- Antigravity and custom ACP agents: configure them through the provider UI

You can also connect provider instances from the UI. Provider authentication happens on the machine or environment that runs the agent; The Subject does not resell tokens or require a hosted account for local use.

---

## Daily Workflows

- **Parallel work:** Start threads in the main checkout or isolate changes in Git worktrees ([Working with threads](./docs/user/thread-sidebar.md)).
- **Control:** Queue follow-ups, switch providers, and choose Supervised, Auto-accept edits, Auto, or Full access ([Permission modes](./docs/user/permission-modes.md)).
- **Review:** Inspect turn diffs, integrated terminals, source-control changes, and live preview pages ([Diffs](./docs/user/diffs.md), [Built-in browser](./docs/user/browser.md)).
- **Automate:** Run workflows and schedules or add repository actions in `subject.json` ([Workflows](./docs/user/workflows.md), [Project configuration](./docs/user/thesubject-json.md)).
- **Maintain:** Run `t3 doctor` for database checks or `t3 trace summary` for diagnostics ([CLI reference](./docs/user/cli.md)).

See the complete [User Guide Index](./docs/user/README.md) for feature-by-feature documentation.

---

## Architecture and Design

- **Self-hosted by default:** Local auth uses `argon2id` with an `scrypt` fallback and HMAC sessions. SQLite WAL state persists under The Subject's host data directory.
- **Docker runtime:** The production image uses Bun 1.x on Debian and serves `/health` while persisting `/data`.
- **Anti-mainstream visual DNA:** `tactical-hud`, `zine-riot`, and motion presets are supplied through the design packages.
- **Provider agnostic:** Support includes provider CLIs and [ACP](./docs/user/providers-acp.md) agents.
- **Source control:** GitHub, GitLab, and Forgejo integrations cover diffs and pull/merge-request workflows.

## Workspace Structure

- `apps/server` — Effect orchestration server, auth, MCP/ACP bridges, WebSocket transport, and web bundle host.
- `apps/web` — React + Vite web UI.
- `apps/desktop` — Electron desktop shell and native integrations.
- `apps/mobile` — Expo / React Native iOS and Android client.
- `packages/design-tokens` — `@thesubject/design-tokens` DNA palettes and CSS tokens.
- `packages/design-ui` — `@thesubject/design-ui` shared branded components.
- `packages/intelligence` — `@thesubject/intelligence` local-runtime and knowledge contracts.
- `packages/contracts`, `packages/shared`, `packages/client-runtime` — Shared schemas, helpers, and client state.

## Verification and Releases

- **Check pipeline:** Formatting, linting, brand/auth guards, dead-file checks, tests, production builds, and `/health` smoke tests.
- **Security pipeline:** Secret scanning, filesystem vulnerability scanning, and dependency auditing.
- **Release pipeline:** Server and web artifacts, desktop installers, checksums, Docker verification, npm launcher publishing, and GitHub Releases.

For maintainers, use [03_release.md](./docs/operations/03_release.md).

## License and Trademarks

- Source code is licensed under the [MIT License](./LICENSE).
- Brand assets, wordmarks, and trademarks remain governed by [TRADEMARK.md](./TRADEMARK.md).
