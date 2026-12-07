# The Subject User Guide

Welcome to **The Subject**. This guide explains what The Subject is, how the host/client architecture works, and how to go from first-time installation to daily multi-agent workflows across Desktop, Web, CLI, and Mobile.

## Self-Hosted First

The Subject runs standalone on **Bun 1.4.5 LTS** with local authentication (`argon2id` + HMAC) and SQLite WAL persistence — no external SaaS login, Clerk account, or third-party cloud relay is required for local or self-hosted deployments.

## How The Subject Works

The Subject is an open-source control plane for coding agents. It unifies the coding agents already installed on your machine (or server) behind one responsive cockpit across **Desktop**, **Web** (`http://localhost:3773` or self-hosted), **CLI**, and **Mobile** (iOS & Android).

### Core Concepts

- **Host (Environment) vs. Clients:** **The Subject Server** runs on the machine holding your repositories and provider CLIs (your Windows/macOS/Linux workstation, home server, or VPS). Your Desktop app, browser tab, and phone are **clients** connected to one or more environments.
- **Harness-Agnostic Orchestration:** The Subject drives the agents you already pay for or host — Claude Code, Codex, Cursor, Grok Build, Google Antigravity, OpenCode, Kiro, Pi, Muse Code, fx, or any [ACP](./providers-acp.md) agent. You can switch providers mid-thread or delegate subtasks across agents.
- **Projects:** A project points to a folder on an environment (a single Git repository, a [multi-repo folder](./multi-repo-projects.md), or a plain folder). You can also launch scratch threads [without a project](./thread-sidebar.md#start-without-a-project).
- **Threads & Isolated Worktrees:** Each task lives in its own **thread**. Run in the main checkout or click **New worktree** to isolate the agent on its own Git branch and working directory so parallel tasks never collide.
- **Permission Modes:** Choose per thread whether agents prompt before actions (**Supervised**), auto-approve edits (**Auto-accept edits**), use provider auto-review (**Auto**), or run autonomously (**Full access**).

## Prerequisites and Expectations

- **Bring Your Own Subscription or API Keys:** The Subject does not resell tokens. Install and sign in to at least **one provider** on the host machine before starting a thread (Codex and Antigravity can also be signed in directly from the UI).
- **Your Code Stays Private:** Prompts, files, and diffs move directly between your host and your chosen AI provider.
- **Keep the Host Awake for Remote Control:** Mobile and remote browser clients talk to your host server. Use the [background service](./background-service.md) or Docker container for always-on remote access.
- **Git Unlocks Full Power:** Isolated worktrees, turn-by-turn diffs, checkpoints, and PR creation with GitHub, GitLab, or Forgejo work automatically inside Git repositories.

---

## Step-by-Step Onboarding Journey

1. **Install & Boot:** Follow [Install The Subject](./install.md) to run the Desktop app, Docker container, or CLI (`bun run dev` / `thesubject`).
2. **First-Run Welcome & Session Import:** Use the [Welcome page](./welcome-page.md) to pick your visual DNA theme ([Appearance and themes](./appearance.md)) and import existing Claude Code, Codex, or Pi conversations.
3. **Connect Providers:** Sign in via **Settings -> Providers** or each CLI's login flow (see [Providers](#providers) below).
4. **Open a Project & Start Your First Thread:** Create a thread, pick a permission mode, attach files or paste context, and inspect the resulting diffs ([Working with threads](./thread-sidebar.md), [Diffs and workspace files](./diffs.md)).
5. **Pair Your Phone or Remote Browser (Optional):** Run `thesubject up` and `thesubject pair` (QR code) or configure **Settings -> Sharing & access** ([Remote access](./remote-access.md)).
6. **Automate & Maintain:** Set up repository actions (`subject.json`), durable workflows, or run `thesubject doctor` whenever you want a health check.

---

## Documentation Index

### Getting started

- [Install The Subject](./install.md) — Desktop app, CLI, Docker self-hosting, mobile app, WSL, and provider setup.
- [Welcome page](./welcome-page.md) — First-run setup and importing existing Claude, Codex, and Pi sessions.
- [FAQ](./faq.md) — Common questions on pricing, subscriptions, privacy, limits, and troubleshooting.
- [Threads from older The Subject versions](./thread-migration.md) — V1 -> V2 database migration and recovery backups.

### Everyday workflow

- [Working with threads](./thread-sidebar.md) — Starting threads, scratch threads, pinning, settling, snoozing, archiving, and side chats.
- [Messages and context](./composer.md) — Composer formatting, attachments, queueing/steering, `@` threads/models, `#` PRs, `/goal`, stash, and rewind.
- [Permission modes](./permission-modes.md) — Supervised, Auto-accept edits, Auto, Full access, push-hook prompts, and provider differences.
- [Diffs and workspace files](./diffs.md) — Turn diffs, branch comparisons, commits view, file editor, and inline review comments.
- [Source control](./source-control.md) — GitHub, GitLab, and Forgejo pull/merge requests, review guides, stacks, and PR watching.
- [Activity log](./activity-log.md) — Inspecting tool calls, hiding work logs / Zen mode, and screen reader announcements.
- [Subagents and delegation](./subagents.md) — Parallel delegated and provider-native subagents.
- [Context in portable handoffs](./portable-handoffs.md) — How conversation context transfers across provider switches and forks.
- [Files in question answers](./question-attachments.md) — Attaching files and images when answering agent questions.
- [Terminal](./terminal.md) — Integrated host terminals, scrollback limits, custom shells, and fish config.

### Workspace tools & media

- [Built-in browser](./browser.md) — Preview tabs, profiles, viewports, element picker, annotations, recordings, and agent browser access.
- [Import browser sessions](./browser-import.md) — Copying cookies from Chrome, Safari, Firefox, Zen, or Helium into the desktop preview browser.
- [Use The Subject as your default browser](./default-browser.md) — Opening links and HTML files in The Subject on macOS.
- [Devices](./devices.md) — Live iOS Simulators, Android Emulators, physical Android devices, SSH device hosts, and Simlock pools.
- [Visual replies and MCP apps](./html-renders.md) — Inline HTML charts/diagrams/mockups and interactive MCP Apps.
- [SnapShots](./snap-shot.md) — Desktop window capture with accessibility text attached to drafts.
- [Voice input](./voice-input.md) — On-device, environment, and speech-to-text dictation and transcript cleanup.
- [Prompt links](./prompt-links.md) — Shareable prefilled draft links and thread links.

### Projects, automation & customization

- [Settings and project overrides](./project-settings.md) — Scope inheritance, pinning/archiving projects, worktree cleanup, scheduled tasks, and webhooks.
- [Project configuration (`subject.json`) and actions](./thesubject-json.md) — Checked-in repo config, setup/dev/settle scripts, and schema reference.
- [Projects with several repositories](./multi-repo-projects.md) — Multi-repo folders, external folders, submodules, and custom worktree layouts.
- [Workflows](./workflows.md) — Durable multi-stage TypeScript workflows with schedules, webhooks, and approvals.
- [Text generation models](./text-generation.md) — Fast/cheap API models for titles, commits, PR descriptions, and voice cleanup.
- [MCP servers and skills](./tools.md) — Adding MCP servers to agent sessions and managing skills in `settings.json`.
- [Appearance and themes](./appearance.md) — Built-in DNA themes (`tactical-hud`, `zine-riot`), custom palettes/CSS, LaTeX math, and environment themes.
- [Keybindings](./keybindings.md) — Shortcuts, `keybindings.json` syntax, `when` conditions, and hardware keyboards.
- [Keyboard focus](./keyboard-focus.md) — Full keyboard workspace navigation (`F6`, sidebar, and settings).

### Providers

- [Codex](./providers-codex.md) — ChatGPT sign-in, CLI/shadow-home multi-account, image generation, async questions, Daybreak.
- [Claude](./providers-claude.md) — Multi-account `CLAUDE_CONFIG_DIR`, idle compaction, skills, MCP OAuth, Claude in Chrome, OpenRouter.
- [Cursor](./cursor.md) — Local Cursor SDK sign-in, MCP/plugins, and Windows sandbox notes.
- [Grok Build](./providers-grok.md) — Grok CLI setup, `XAI_API_KEY`, `GROK_HOME`, and permissions.
- [Antigravity](./providers-antigravity.md) — Managed runtime, Google/Vertex sign-in methods, skills, and quotas.
- [OpenCode](./providers-opencode.md) — OpenCode 1.x/2.x, local vs. external servers, compaction, and approvals.
- [Kiro](./providers-kiro.md) — Kiro CLI V3, custom agents, and permissions.
- [Pi](./providers-pi.md) — Pi setup, extensions, thinking/speed tiers, and folder trust.
- [Muse Code](./providers-muse.md) — Muse CLI, `META_API_KEY`, and limitations.
- [fx](./providers-fx.md) — fx backends, effort, skills, and permissions.
- [ACP providers](./providers-acp.md) — ACP Registry agents and local ACP commands.

### Remote, mobile & security

- [Remote access](./remote-access.md) — LAN/Tailscale pairing, desktop SSH, multi-route failover, load balancing, and linked environments.
- [The Subject Connect troubleshooting](./remote-connect-troubleshooting.md) — Diagnosing tunnel, port 7844, DNS, clock, and connection errors.
- [Mobile notifications](./mobile-notifications.md) — Push alerts, iOS Live Activities/widgets, and Android Live Updates.
- [Guest links](./guest-links.md) — Sharing a live thread with a teammate in their browser (no account needed).
- [Outside agents](./outside-agents.md) — Connecting external agents or scripts to The Subject over MCP and `thesubject thread`.
- [Secrets](./secrets.md) — Environment secret configuration and private in-thread secret cards.

### Operations, monitoring & admin

- [Running The Subject in the background](./background-service.md) — Background user service, `service.env`, Linux OOM protection, and `thesubject doctor`.
- [Updating The Subject](./updating.md) — Updating desktop, servers, providers, and restart continuation.
- [Usage and limits](./usage.md) — Token/cost tracking, custom model pricing, pooled subscription quotas, and HTTP quota sources.
- [Maintenance, power, and diagnostics](./diagnostics.md) — Background activity profiles, keep awake, Diagnostics UI, and `thesubject trace`.
- [CLI reference (`thesubject`)](./cli.md) — Complete overview of CLI subcommands.
- [Product usage data and diagnostics](./telemetry.md) — Telemetry opt-outs, mobile diagnostics, and OTLP export.
- [Triage an issue](./triage.md) — Letting an agent investigate a bug and draft an issue.
- [Managed policy](./managed-policy.md) — Machine-wide configuration via JSON, macOS profiles, and Windows GPO/registry.
- [Open source licenses](./open-source-licenses.md) — Viewing third-party license notices in the app.
