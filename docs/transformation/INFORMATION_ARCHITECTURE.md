# Information Architecture & Sitemap

> **Route Ground Truth:** Audited directly from all 47 route files in `apps/web/src/routes/`.

## 1. Complete Route Sitemap

```text
/ (__root.tsx)
 ├── /welcome                         [First-run onboarding, CLI discovery, session import, theme DNA pick]
 ├── /pair                            [QR / token remote host pairing landing]
 ├── /connect | /connect-agent        [Connect remote environment / external agent approval]
 ├── /approve-agent                   [Explicit permission approval handoff]
 ├── /guest                           [Temporary guest thread viewer]
 ├── /projects/$projectKey            [Direct project entry]
 ├── /threads/$environmentId/$threadId[Direct canonical thread permalink]
 └── /_chat (Primary Cockpit Layout — Rail + Active Pane + Docked Inspector)
      ├── /                           [_chat.index.tsx — Active cockpit or welcome redirect]
      ├── /new                        [_chat.new.tsx — New thread / scratch / worktree launcher]
      ├── /$environmentId/$threadId   [Primary thread timeline, composer, turn diffs, terminal]
      ├── /draft/$draftId             [Prefilled draft workspace]
      ├── /linked/...                 [Cross-environment linked thread view]
      ├── /issues                     [Unified source control issue triage]
      ├── /pull-requests              [PR queue across GitHub, GitLab, Forgejo]
      ├── /usage                      [Token/cost telemetry & quota pools]
      ├── /workflows                  [Durable scheduled/webhook TypeScript workflows]
      └── /settings/* (26 focused panels)
           ├── Environment & Identity: general, appearance, access, connections, secrets, projects
           ├── Agents & Execution: providers, chat, diffs, worktrees, threads, storage, voice, labs
           ├── Workspace Tools: browser, devices, snap-shot, terminal/keybindings, source-control
           ├── Operations: scheduled-tasks, workflows/integrations, diagnostics, maintenance, beta, archived
           └── Legal & Meta: about, open-source-licenses
```

---

## 2. Navigation Model & Page Hierarchy

1. **Primary Workspace (`_chat`):** Persistent left environment/project/thread rail + center thread timeline + right collapsible inspector (Diff / Files / Browser / Terminal).
2. **Global Command Palette (`Ctrl/Cmd+K`):** Direct keyboard jump across every thread, project, agent command, DNA preset, and all 26 settings subroutes without nested menu hunting.
3. **Settings Separation Rule:** Clear visual distinction between **Device Preferences** (Appearance, Keybindings, Diff viewer) and **Host Environment Policy** (Providers, Access/Auth, Worktrees, Maintenance).

---

## 3. Responsive & Cross-Surface Strategy

| Viewport / Surface                        | Layout Composition                                                | Adaptation Rule                                                         |
| ----------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Desktop (`>=1280px`) & Ultrawide**      | 3-column hairline split: Rail + Timeline + Docked Inspector       | Exposed `--ts-grid-line` borders; keyboard focus ring (`F6` pane cycle) |
| **Compact Laptop / Split (`768–1279px`)** | Collapsible rail + Timeline with drawer Inspector                 | Never hide active Turn Diff button or Permission Gate banner            |
| **Mobile (`<768px` / `apps/mobile`)**     | Stack navigation: Environments -> Threads -> Timeline / Diff tabs | Thumb-reachable bottom Composer + clear Approve/Deny cards              |
