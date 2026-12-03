# PRODUCT PRIORITIZATION — The Subject (Prompt 04)

> **Principle (per `AGENTS.md` / YAGNI):** Do not build complexity to look architecturally impressive. Sequence work strictly by user pain relieved, trust foundation required, and long-term maintenance saved.

---

## 1. Multi-Dimensional Scoring Model

Every initiative (`1–5` scale per criterion, higher = better; **Cost/Risk/Maintenance** scored inversely so `5 = lowest cost/risk/burden`) is evaluated with an explicit weighted formula:

$$\text{Score} = 0.20 I + 0.15 B + 0.15 D + 0.10 S + 0.15 C_{\text{inv}} + 0.10 R_{\text{inv}} + 0.10 M_{\text{inv}} + 0.05 P$$

| Dimension                     |  Code   | Weight | Evaluation Meaning                                                      |
| :---------------------------- | :-----: | :----: | :---------------------------------------------------------------------- |
| **User Impact**               |   `I`   |  20%   | Daily relief for BYOS developers across Web, Desktop, Mobile            |
| **Business Value**            |   `B`   |  15%   | Retention, reliability reputation, enterprise/pro readiness             |
| **Strategic Differentiation** |   `D`   |  15%   | Deepens Zine Riot UX / Moonwitness / local-first remote moat            |
| **Scalability**               |   `S`   |  10%   | Holds up across 1–12+ concurrent worktrees, large repos, remote meshes  |
| **Implementation Cost (inv)** | `C_inv` |  15%   | `5` = small focused slice; `1` = multi-quarter overhaul                 |
| **Technical Risk (inv)**      | `R_inv` |  10%   | `5` = deterministic/low blast radius; `1` = complex OS/concurrency risk |
| **Maintenance Cost (inv)**    | `M_inv` |  10%   | `5` = self-healing / reduces code; `1` = high ongoing ops burden        |
| **Dependency Readiness**      |   `P`   |   5%   | `5` = ready on current codebase; `1` = blocked by missing prerequisites |

---

## 2. Scored Master Prioritization Table

| Initiative / Track                                                              | `I` (20%) | `B` (15%) | `D` (15%) | `S` (10%) | `C_inv` (15%) | `R_inv` (10%) | `M_inv` (10%) | `P` (5%) | Weighted Score |  Tier  |
| :------------------------------------------------------------------------------ | :-------: | :-------: | :-------: | :-------: | :-----------: | :-----------: | :-----------: | :------: | :------------: | :----: |
| **`F6` Cost, Token & Loop Circuit Breakers**                                    |     5     |     5     |     4     |     5     |       4       |       4       |       5       |    5     |    **4.60**    | **P0** |
| **`F4` Externalized Audit Sink & Policy-as-Code**                               |     4     |     5     |     5     |     5     |       3       |       4       |       4       |    5     |    **4.30**    | **P0** |
| **`F1` Worktree Runtime Provisioner (`.env` + ports)**                          |     5     |     5     |     5     |     5     |       3       |       3       |       4       |    5     |    **4.35**    | **P0** |
| **Legacy Bloat Removal (`cloud`, external `issue` glue, `subjectcode:*` keys)** |     3     |     4     |     3     |     4     |       4       |       4       |       5       |    5     |    **3.80**    | **P1** |
| **`F7` Guided Doctor & Safe Auto-Heal (`doctor --heal`)**                       |     4     |     4     |     4     |     4     |       4       |       4       |       5       |    4     |    **4.15**    | **P1** |
| **Settings IA Consolidation (28 -> 7 hubs + Zine Riot UI wiring)**              |     5     |     4     |     4     |     4     |       3       |       4       |       5       |    5     |    **4.20**    | **P1** |
| **`F2` Moonwitness Hybrid Intelligence Router**                                 |     4     |     4     |     5     |     4     |       3       |       4       |       4       |    4     |    **4.00**    | **P1** |
| **`F3` Git-Native Provenance & Decision Lineage Ledger**                        |     4     |     4     |     5     |     4     |       3       |       3       |       4       |    4     |    **3.90**    | **P2** |
| **`F5` Unified Durable Automation (`workflows` + `scheduledTasks`)**            |     4     |     4     |     4     |     4     |       2       |       3       |       5       |    3     |    **3.65**    | **P2** |
| **`F8` Scoped Ephemeral Review Links & Async Handoff Packs**                    |     3     |     4     |     4     |     4     |       3       |       4       |       4       |    3     |    **3.60**    | **P3** |
| **`F9` Local Corpus & Cross-Repo Knowledge Index**                              |     4     |     3     |     5     |     3     |       2       |       3       |       3       |    2     |    **3.25**    | **P4** |

---

## 3. Priority Tiers (`P0`–`P4`) & Execution Roadmap

### `P0` — Trust, Safety & Parallel Execution Foundations (Immediate Next Sprint)

1. **`F6` Cost, Token & Loop Circuit Breakers:** Highest ROI protection against silent quota exhaustion and runaway loops; directly protects everyday users and gates safe automation.
2. **`F1` Worktree Runtime Provisioner:** Eliminates the #1 daily failure mode when running parallel agents (`EADDRINUSE`, `.env` missing, shared dev DB crashes).
3. **`F4` Externalized Audit Sink & Policy-as-Code Engine:** Establishes unforgeable black-box audit trails and declarative `.thesubject/policy.json` boundaries prior to deeper automation.

- **P0 Exit Gate:** Two concurrent isolated worktrees boot dev servers + preview cleanly; 3x synthetic failing tool loop trips breaker + saves checkpoint; externalized JSONL audit chain verifies cleanly via CLI.

### `P1` — Branded UX Coherence, Hybrid Intelligence & Self-Healing (Release Wave 2)

1. **Settings IA Consolidation (28 -> 7 Hubs) & `packages/design-ui` Rollout:** Delivers Prompt 03 Zine Riot ergonomics across `apps/web`, `apps/desktop`, and `apps/mobile`.
2. **`F7` Guided Doctor & Safe Auto-Heal (`thesubject doctor --heal`):** Slashes diagnostic friction across Windows/macOS/Linux hosts.
3. **`F2` Moonwitness Hybrid Intelligence Router:** Upgrades `packages/intelligence` from volatile map to persisted local-first + BYOS cloud router (`LocalAiRuntimeContract` + `AiRoutingPolicy`).
4. **Legacy `cloud` / External `issue` Bloat Removal:** Shrinks security & maintenance surface after clean storage key (`subjectcode:*` -> `thesubject:*`) migration.

- **P1 Exit Gate:** Web & Mobile share 7-category Settings IA; `doctor --dry-run` finishes < 3s; auxiliary turns route locally when local runtime is healthy and enforce `airgapped` fail-closed isolation.

### `P2` — Durable Automation & Engineering Memory (Release Wave 3)

1. **`F3` Git-Native Provenance & Decision Lineage Ledger:** Anchors diffs and PR summaries to verifiable prompt/session/MCP traces.
2. **`F5` Unified Durable Automation Engine:** Merges `workflows`, `scheduledTasks`, and `scheduling` cleanly on top of `F4` Policy + `F6` Circuit Breakers + `F2` Router.

- **P2 Exit Gate:** Zero duplicate scheduled runs across simulated crash recovery; provenance query resolves commit SHA -> session trace in < 50ms.

### `P3` — Collaborative Handoff Expansion (Release Wave 4)

1. **`F8` Scoped Ephemeral Review Links & Async Handoff Packs:** Safe read/comment sharing over Tailscale/Relay with `SecretCheck` scrubbing.

- **P3 Exit Gate:** Penetration/unit test confirms guest token receives `403` on all non-guest RPC scopes.

### `P4` — Compounding Moonwitness Knowledge Layer (Future Horizon)

1. **`F9` Local Corpus & Cross-Repo Knowledge Index:** Persistent SQLite FTS5 + optional local embedding retrieval grounded by `ProvenanceRef`.

- **P4 Exit Gate:** Incremental indexing maintains WebSocket `EventLoopMonitor` lag < 20ms and enforces zero cross-project leakage.

---

## 4. Explicit Non-Goals & Scope Guardrails

To honor The Subject's minimal, fast, local-first identity:

- **NO hosted cloud SaaS lock-in** (`cloud` SaaS tenant billing or mandatory central DB sync).
- **NO bidirectional Jira/Linear clone inside The Subject** (external trackers remain optional lightweight links only).
- **NO speculative continuous GPU animations** or multi-MB visualization libraries (`AGENTS.md` & Prompt 03 Performance Rule).
- **NO auto-mutation of dirty user code** in `doctor --heal` or background reconcilers.
