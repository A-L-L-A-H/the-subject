# Product Architecture Blueprint

> **Core Invariant:** One authoritative Host Runtime owns repositories, SQLite WAL state, and agent CLIs; four synchronized Surfaces act as thin cockpits over local or remote transports.

## 1. Host vs. Cockpit Architecture

```text
+-------------------------------------------------------------------+
| THE SUBJECT HOST (`apps/server` on Bun 1.4.5 LTS · ~/.thesubject) |
|  - Effect-TS Orchestrator -> EventSink -> SQLite WAL (120 migs)   |
|  - Local Auth (Argon2id + HMAC) · Pairing Grants · Capability API |
|  - Provider Adapters (Codex, Claude, Cursor, OpenCode, ACP, ...)  |
|  - Git / Worktree Manager · Integrated PTY · Headless Browser     |
+---------------------------------+---------------------------------+
                                  | HTTP + WebSocket (`/ws`)
        +-------------------------+-------------------------+
        |                         |                         |
        v                         v                         v
+---------------+       +-----------------+       +------------------+
| Desktop App   |       | Web Cockpit     |       | Mobile (iOS/And) |
| Electron 44   |       | React 19 + Vite |       | Expo ReactNative |
| - server.asar |       | - Worktree UI   |       | - QR Pair        |
| - SnapShots   |       | - Live Diffs    |       | - Push Approve   |
| - Web Preview |       | - Workflows     |       | - Diff Viewer    |
+---------------+       +-----------------+       +------------------+
        |
        +--> CLI (`thesubject` · `serve`, `up`, `pair`, `auth`, `doctor`)
```

---

## 2. State Ownership Boundaries

| State Category                                            | Authoritative Owner                                  | Sync Scope                                  | Persistence                                                   |
| --------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------- |
| Orchestration events, projects, threads, turns, tool logs | Host (`apps/server`)                                 | Replicated over WS to all connected clients | `~/.thesubject/userdata/statev2.sqlite`                       |
| Secrets, provider credentials, pairing tokens             | Host (`apps/server`)                                 | Scoped RPC + redaction                      | Host `ServerSecretStore`                                      |
| Appearance theme, motion profile, keybindings, PR filters | Device (`apps/web` / `apps/desktop` / `apps/mobile`) | Local per-client                            | `localStorage` / Electron `userData` (`%APPDATA%\thesubject`) |
| Multi-environment connection list                         | `packages/client-runtime`                            | Local per-client                            | Client persistence store                                      |

---

## 3. Feature Relationships

- **Entry Points Never Fork Logic:** Chat view, command palette (`Ctrl/Cmd+K`), keybindings, and mobile actions all invoke the same server service methods via `createEnvironmentRpcCommand` & `@thesubject/contracts`.
- **Reverse States Are Mandatory:** Every stateful mutation has a symmetric exit/inspection path (pin/unpin, snooze/unsnooze, archive/unarchive, settle/reopen, mute/unmute).
- **Isolation Guarantee:** Desktop (`codes.thesubject.desktop`) and CLI (`~/.thesubject`, `THESUBJECT_HOME`) never share lock files, pipes (`\\.\pipe\thesubject-app-*`), or Chromium `userData` with upstream The Subject (`~/.t3`, `subjectcode-v2`).
