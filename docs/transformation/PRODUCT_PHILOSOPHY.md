# Product Philosophy, Manifesto & Narrative Architecture

## 1. Product Vision & Positioning

**The Subject** is a sovereign, self-hosted, anti-mainstream control plane for coding agents across **Desktop**, **Web**, **CLI**, and **Mobile**.

Most AI coding interfaces lock users into one vendor's model harness, wrap it in fragile cloud auth walls, and bury execution inside opaque chat bubbles. **The Subject separates the host environment from the cockpit:** your machine keeps your repositories, credentials, SQLite WAL state, and agent CLIs; your surfaces give you unified parallel orchestration, worktree isolation, live diffs, and remote control.

---

## 2. Product Manifesto

1. **Own Your Host, Drive Every Harness.**  
   Your code never needs to detour through third-party orchestration SaaS. Run Codex, Claude Code, Cursor, OpenCode, Antigravity, Kiro, Pi, Grok, Muse, fx, or any ACP agent under one roof with your own subscriptions.
2. **Parallelism Without Collision.**  
   One task equals one thread; parallel features earn isolated Git worktrees so agents never trample each other's working tree.
3. **Oversight Must Be Legible, Never Performative.**  
   No decorative "AI glow". Give engineers explicit permission modes, live tool-call traces, turn-by-turn diffs, and one-click rewind.
4. **Performance Is Respect.**  
   Boot in seconds on Bun 1.4.5 LTS, zero idle GPU animations, and minimal WebSocket payloads so remote/mobile control works cleanly over real-world networks.
5. **Anti-Mainstream by Craft, Not Gimmick.**  
   Bold print-zine discipline (`Zine Riot` & `Tactical HUD`) exists to sharpen hierarchy and honor human engineering authorship.

---

## 3. Brand Voice, Tone & Copywriting Rules

| Dimension      | Do                                                                       | Don't                                                         |
| -------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Clarity        | Name exact runtime facts (`SQLite WAL`, `Argon2id`, `Git worktree`)      | Vague AI hype ("supercharge", "magical autonomous workflows") |
| Brevity        | Direct imperative labels (`Spawn thread`, `Approve edit`, `Pair device`) | Long bloated SaaS explanations inside interactive controls    |
| Error Copy     | Explain what failed, where state lives, and the exact recovery command   | Generic "Something went wrong, please try again later"        |
| Self-Host Tone | Calm, authoritative, transparent about local vs. remote boundaries       | Cloud upsells or telemetry-first nudges                       |

---

## 4. Canonical Product Terminology

- **Host / Environment:** The machine running `thesubject` server (`~/.thesubject`) alongside your Git repositories and agent CLIs.
- **Cockpit / Surface:** Any connected interface controlling a host — **Desktop** (`The Subject`), **Web** (`:3773`), **CLI** (`thesubject`), or **Mobile** (iOS/Android).
- **Project:** A single Git repository, multi-repo directory, or scratch workspace registered on a host.
- **Thread:** One conversation + execution timeline bound to a provider instance, permission mode, and optional isolated Git **Worktree**.
- **Checkpoint / Turn Diff:** Snapshotted workspace diff produced per agent turn, reviewable inline and rewindable.
- **Visual DNA:** The coherent visual polarity and motion profile (`tactical-hud`, `zine-riot`, `shonen-anime`, `cozy-story` + `none`/`subtle`/`full`).
