# PRODUCT OPPORTUNITIES — The Subject (Prompt 04)

> **Goal:** Identify high-leverage, unmet opportunities across coding-agent control planes, cross-industry architecture patterns, `mw-design` (Zine Riot), and `mw-moonwitness` (`@thesubject/intelligence`).  
> **Builds On:** [FEATURE_AUDIT.md](./FEATURE_AUDIT.md), [docs/transformation/RESEARCH_REPORT.md](../transformation/RESEARCH_REPORT.md), and [docs/identity/BRAND_DNA.md](../identity/BRAND_DNA.md)

---

## 1. Unmet User Problems in Multi-Agent Coding Workflows (2025–2026)

Modern AI coding tools solve _single-prompt code generation_, yet fail at the **multi-agent operational layer** where engineers spend real supervision time:

1. **The "Half-Isolated Worktree" Illusion:** Current GUIs (`apps/server/src/git` + `workspace`) create separate filesystem branches, yet concurrent agents still clash over `.env` secrets, hardcoded dev ports (`3000`, `5173`, `8080`), local SQLite lock files, and preview proxies.
2. **Runaway Loops & Blind Quota Burn:** In autonomous or scheduled turns, agents frequently enter retry spirals (lint -> edit -> different lint error -> repeat), exhausting monthly BYOS limits or API budgets silently while the developer is away or on mobile.
3. **Zero Decision Provenance in Git History:** When reviewing a 400-line AI-authored PR, reviewers only see _what changed_ (`git diff`), not _which prompt, model, workspace rule, or MCP tool invocation caused it_. Institutional knowledge evaporates when the thread closes.
4. **Mutable Sandbox Audit Vulnerability:** When agents operate in elevated/autonomous permission modes inside the same filesystem that hosts application state or scripts, an accidental or prompt-injected shell command can wipe or forge local logs—violating enterprise and personal safety expectations.
5. **All-or-Nothing Cloud vs. Local Friction:** Developers own local hardware (Ollama, `llama.cpp`, vLLM) alongside frontier cloud subscriptions (Claude, Codex, Gemini/Antigravity). Switching models manually per subtask (commit messages, log triage, test indexing vs deep architectural reasoning) causes constant cognitive drag.
6. **Maintenance Toil & Orphaned State:** Crashed sessions, stale git worktrees, dangling Node/Bun/Electron child processes, expired pairing links, and WAL growth force users into manual terminal cleanup.
7. **Navigation & Settings Fragmentation:** Spreading configuration across 28 nested `_chat.settings.*.tsx` routes hides high-impact safety controls inside flat menus indistinguishable from generic SaaS dashboards.

---

## 2. Research & Cross-Industry Inspiration

| Inspiration Domain                                                                      | Proven Pattern                                                                       | Conventional AI GUI Limitation                                         | How The Subject Adapts & Wins                                                                                                                                          |
| :-------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cloud Sandboxes & Ephemeral Preview Infrastructure** (Nix/Devcontainers/Preview Envs) | Deterministic env injection + isolated port blocks per branch                        | Worktrees copy code only; manual `.env` copying & `EADDRINUSE` crashes | **`F1` Worktree Runtime Provisioner:** Auto-hydrate `.env`, allocate deterministic port ranges (`31000+`), bind preview & PTY automatically.                           |
| **Aviation Flight Recorders & SRE Append-Only Telemetry**                               | Tamper-resistant black-box logs physically separated from cockpit controls           | Agent shell shares write scope with app logs                           | **`F4` Externalized Hash-Chained Audit Sink:** Append-only audit outside writable repo workspaces + exportable JSON/CSV compliance packs.                              |
| **Policy-as-Code Engines** (OPA / Cedar / IAM Permission Boundaries)                    | Declarative, versioned JSON/YAML rules checked into git + risk escalation            | Binary "Allow All" vs annoying click-every-command popups              | **`F4` Policy-as-Code + System-2 Escalation:** Repo `.thesubject/policy.json` handles safe reads/tests silently while escalating destructive/network/secret actions.   |
| **Algorithmic Trading & Distributed Systems Circuit Breakers**                          | Hard velocity, cost, and loop-detection tripwires                                    | Unbounded loops drain subscriptions silently                           | **`F6` Cost, Token & Loop Circuit Breakers:** Per-thread budgets, duplicate-tool-call loop detectors, auto-downgrade to local/cheap model, instant hard pause.         |
| **Git Trailers & Signed Provenance (`Signed-off-by`, SLSA)**                            | Cryptographic & human-readable metadata anchored in Git commits                      | Prompt context trapped in proprietary SaaS chats                       | **`F3` Provenance & Decision Lineage Ledger:** `ProvenanceRef` + Git commit trailers (`Subject-Session`, `Subject-Trace`) linking code straight back to evidence.      |
| **Hybrid Edge/Cloud Compute Routing** (`@thesubject/intelligence`)                      | Route low-sensitivity/fast tasks locally; escalate hard reasoning to frontier models | Static single-model dropdown per chat thread                           | **`F2` Moonwitness Hybrid Intelligence Router:** `AiRoutingPolicy` dynamically dispatches across `local`, `remote`, and `hybrid` runtimes with zero-friction fallback. |
| **Self-Healing CLI Doctors (`brew doctor`, `flutter doctor`)**                          | Actionable diagnostic rules + opt-in safe auto-remediation                           | Raw stack traces or 28 buried diagnostic/maintenance tabs              | **`F7` Guided Doctor & Safe Auto-Heal (`thesubject doctor --heal`):** Detects orphan processes/worktrees/WAL bloat and repairs safely under audit trail.               |

---

## 3. Seven High-Leverage Opportunity Clusters

### Opportunity 1: True Full-Stack Worktree Isolation (`F1`)

- **Pain:** Parallelism breaks the instant two agents run `dev` servers or integration tests simultaneously.
- **Hypothesis:** Giving every worktree a deterministic port range, isolated runtime env, and auto-bound preview eliminates multi-agent runtime collisions and unlocks genuine 3–5x concurrent throughput.

### Opportunity 2: Hybrid Local-First Intelligence (`F2`, `F9` via `mw-moonwitness`)

- **Pain:** Frontier subscriptions get wasted on boilerplate titles, triage, diff summarization, and local semantic grep; offline/air-gapped work stops cold.
- **Hypothesis:** Operationalizing `packages/intelligence` (`LocalAiRuntimeContract`, `AiRoutingPolicy`, `KnowledgeRecord`) cuts frontier token burn on auxiliary tasks while keeping sensitive proprietary repos strictly local when configured.

### Opportunity 3: Commit-Anchored Engineering Memory (`F3`)

- **Pain:** Six weeks after merging an agent-written refactor, nobody remembers _why_ an invariant changed or which evidence supported it.
- **Hypothesis:** Emitting lightweight Git trailers and searchable local `KnowledgeRecord` links turns The Subject from an ephemeral chat launcher into a durable engineering memory layer.

### Opportunity 4: Trustworthy Autonomy via Policy-as-Code & Externalized Black-Box Audit (`F4`)

- **Pain:** Power users distrust autonomous modes without guardrails; constant modal prompts destroy flow.
- **Hypothesis:** Declarative `.thesubject/policy.json` profiles + an append-only, outside-workspace audit sink give solo devs and security teams confidence to grant safe autonomy without losing accountability.

### Opportunity 5: Unified Durable Automation Under Budget Guardrails (`F5`, `F6`)

- **Pain:** `workflows` and `scheduledTasks` split mental models, while autonomous runs lack token/loop kill switches.
- **Hypothesis:** Merging both into one idempotent trigger/cron engine wrapped in Cost & Loop Circuit Breakers makes unattended overnight engineering genuinely safe.

### Opportunity 6: Self-Service Health & Zero-Friction Operations (`F7` + Settings IA Consolidation)

- **Pain:** Orphan processes, broken provider CLIs, stalled Tailscale relays, and 28 fragmented settings pages create avoidable support/maintenance drag.
- **Hypothesis:** Collapsing 28 settings tabs into 7 Zine Riot hubs and shipping `thesubject doctor --heal` cuts self-diagnosis and environment recovery time dramatically.

### Opportunity 7: Scoped Async Handoff Packs for Remote Teams (`F8`)

- **Pain:** Sharing progress with a teammate today forces full screenshots or dangerous full-host pairing access.
- **Hypothesis:** Evolving `apps/server/src/guest` into signed, time-boxed Diff + Provenance + Preview Handoff Packs strengthens The Subject's remote-ready moat across desktop, web, and mobile.

---

## 4. Synergy with `mw-design` (Zine Riot) & `mw-moonwitness`

- **`mw-design` Synergy ([docs/identity/BRAND_DNA.md](../identity/BRAND_DNA.md)):** Every new capability rejects generic muted SaaS widgets. Circuit breaker alerts use sharp `StatusBanner` ink-on-signal stamps; provenance traces render as stamped `SectionStamp` tags inside `PaneFrame` chrome; Policy risk escalations speak concise, punchy editorial copy paired with `KeycapHint` keyboard-first approvals (`Y` approve / `N` deny / `D` diff).
- **`mw-moonwitness` Synergy ([packages/intelligence/src/index.ts](../../packages/intelligence/src/index.ts)):** Instead of inventing separate abstractions, Proposals `F2`, `F3`, and `F9` directly implement and persist `LocalAiRuntimeContract`, `AiRoutingPolicy`, `AiRoutingDecision`, `ProvenanceRef`, `KnowledgeRecord`, `CorpusDocumentRef`, and `ResearchQueryContract`.
