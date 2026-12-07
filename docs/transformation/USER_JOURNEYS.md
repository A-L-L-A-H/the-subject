# Complete User Journeys & System States

## 1. End-to-End Journeys

### Journey 1 — Install & Side-by-Side Boot

1. **Desktop (Windows x64):** User installs [The-Subject-0.1.13-x64.exe](../../release/The-Subject-0.1.13-x64.exe) (`codes.thesubject.desktop`). Electron binds `%APPDATA%\thesubject` and spawns bundled `server.asar` against `~/.thesubject` — zero collision even when The Subject is running.
2. **Docker / Self-Hosted Server:** Operator runs `docker compose up -d --build` (`oven/bun:1-debian` image); SQLite runs 120 migrations and returns `GET /health` `200` in ~4s.
3. **CLI:** Developer runs `bun apps/server/dist/bin.mjs` or installs global shim.

### Journey 2 — First-Run Onboarding (`/welcome`)

1. System scans host `PATH` & config dirs for installed harnesses (`Codex`, `Claude Code`, `Cursor`, `OpenCode`, `Antigravity`, `Kiro`, `Pi`, `Grok`, `Muse`, `fx`, ACP).
2. User chooses initial Visual DNA (`tactical-hud` dark or `zine-riot` light) + optional import of existing Claude/Codex/Pi conversations.
3. Headless/LAN hosts configure local `argon2id` credentials via `thesubject auth`.

### Journey 3 — Parallel Worktree Execution & Review

1. User opens a Git repository project -> clicks **New worktree thread** -> picks agent + permission mode (**Supervised** or **Auto-accept edits**).
2. Agent executes edits in isolated branch worktree; user monitors structured tool logs (never raw wall-of-noise) and approves/steers mid-turn via queued composer input.
3. User opens right **Diff Inspector**, reviews turn-by-turn hunks, optionally tests live app in **Built-in Preview Browser** / **Terminal**, then commits or opens a PR via GitHub, GitLab, or Forgejo.

### Journey 4 — Remote & Mobile Control (`/pair`)

1. Host runs `thesubject up` and mints a one-time pairing token (`thesubject pair` QR or link `thesubject://pair?...`).
2. Phone or remote browser scans QR -> authenticates -> receives live WS updates, approves permission gates, or inspects diffs remotely.

---

## 2. Standard Interaction States Across Every Screen

| State                    | Zine Riot / Tactical HUD Rule                                                                                       | Anti-Pattern Forbidden                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **Empty**                | Editorial chapter stamp (`01 // NO THREADS YET`) + direct CTA (`New Worktree Thread` / shortcut hint)               | Blank canvas or decorative cartoon mascot           |
| **Loading**              | Crisp static placeholder frame or status badge (`MIGRATING 120 STEPS`, `BOOTING HOST`) + cancel/retry               | Continuously pulsing GPU glow animations            |
| **Error**                | High-contrast border banner (`--ts-danger`), plain failure reason, exact CLI recovery command (`thesubject doctor`) | Silent failure or generic "Oops!" modal             |
| **Blocked / Permission** | Unambiguous modal/inline gate showing exact shell command/file path + `Approve Once` / `Reject`                     | Auto-dismissing toast for destructive actions       |
| **Success**              | Crisp badge swap + updated state reflect (`PR #142 MERGED`, `HEALTH 200 OK`)                                        | Confetti animations (already removed in `617483f5`) |
