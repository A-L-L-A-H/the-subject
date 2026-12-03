# FEATURE DEPENDENCY MAP — The Subject (Prompt 04)

> **Purpose:** Map technical, data, UX, and sequencing dependencies across foundational packages, existing 45 server modules, Prompt 04 innovations (`F1`–`F9`), `mw-design`, `mw-moonwitness`, and all 4 client/host surfaces.

---

## 1. End-to-End Architecture & Feature Dependency Graph

```mermaid
flowchart TD
    subgraph FOUNDATIONS["Foundations and Contracts"]
        C["packages/contracts"]
        P["persistence (statev2.sqlite WAL)"]
        AU["auth (Argon2id & dpop)"]
        DT["mw-design (design-tokens + design-ui)"]
        INT["mw-moonwitness (packages/intelligence)"]
    end

    subgraph CORE["Core Control Plane (apps/server)"]
        ORCH["orchestration-v2"]
        PROV["provider-* & effect-acp"]
        GITW["git / workspace / process"]
        PREV["terminal & preview"]
        POL["policy & secrets"]
        USG["usage & observability"]
        DIAG["diagnostics & DatabaseMaintenance"]
    end

    subgraph INNOVATIONS["Prompt 04 Feature Innovations"]
        F1["F1: Worktree Runtime Provisioner"]
        F2["F2: Moonwitness Hybrid Router"]
        F3["F3: Provenance & Lineage Ledger"]
        F4["F4: Externalized Audit Sink & Policy-as-Code"]
        F5["F5: Unified Durable Automation"]
        F6["F6: Cost & Loop Circuit Breakers"]
        F7["F7: Guided Doctor & Safe Auto-Heal"]
        F8["F8: Scoped Ephemeral Review Packs"]
        F9["F9: Local Corpus & Knowledge Index"]
        SIA["Settings IA Consolidation (28 to 7 hubs)"]
    end

    subgraph SURFACES["Multi-Surface Delivery"]
        CR["packages/client-runtime"]
        WEB["apps/web (React / Vite)"]
        DESK["apps/desktop (Electron NSIS)"]
        MOB["apps/mobile (React Native)"]
        CLI["thesubject CLI"]
    end

    C --> ORCH
    P --> ORCH
    AU --> POL
    INT --> F2
    INT --> F3
    INT --> F9

    GITW --> F1
    POL --> F4
    F1 --> PREV
    F2 --> ORCH
    PROV --> F2
    USG --> F6
    ORCH --> F6
    F4 --> F5
    F6 --> F5
    F2 --> F5
    ORCH --> F3
    GITW --> F3
    F1 --> F7
    DIAG --> F7
    F4 --> F7
    F3 --> F8
    F4 --> F8
    AU --> F8
    F2 --> F9
    F3 --> F9

    F1 --> CR
    F2 --> CR
    F3 --> CR
    F4 --> CR
    F5 --> CR
    F6 --> CR
    F7 --> CR
    F8 --> CR
    F9 --> CR
    DT --> WEB
    DT --> DESK
    DT --> MOB
    SIA --> WEB
    SIA --> MOB
    CR --> WEB
    CR --> DESK
    CR --> MOB
    F7 --> CLI
    F4 --> CLI
```

---

## 2. Cross-Surface Impact Matrix ("Hit Every Surface" Check per `AGENTS.md`)

| Feature / Initiative                    | `packages/contracts`                                    | `apps/server`                                         | `packages/client-runtime`              | `apps/web` + `apps/desktop`                        | `apps/mobile`                                | `thesubject` CLI                      | Provider Adapters & i18n                                                       |
| :-------------------------------------- | :------------------------------------------------------ | :---------------------------------------------------- | :------------------------------------- | :------------------------------------------------- | :------------------------------------------- | :------------------------------------ | :----------------------------------------------------------------------------- |
| **`F1` Worktree Runtime Provisioner**   | Port lease & status schemas                             | `git`, `workspace`, `process`, `preview`              | Worktree runtime badge & URL binding   | Auto-bound Preview tab + Zine port stamp           | Read-only active port/status pill            | `worktree doctor` hook                | i18n keys (`apps/{web,mobile}/src/i18n`); all providers inherit env seamlessly |
| **`F2` Moonwitness Hybrid Router**      | `AiRoutingPolicy` & decision deltas                     | `intelligence`, `provider`, `textGeneration`          | Routing decision selector & live badge | Composer routing pill + Providers hub              | Quick locality switcher (`Local`/`Hybrid`)   | Runtime probe CLI flags               | Provider capability metadata (`contextWindow`, local health) + i18n            |
| **`F3` Provenance & Lineage Ledger**    | `ProvenanceRef` & lineage RPCs                          | `checkpointing`, `git`, `review`, `pullRequest`       | Diff-to-prompt inspector state         | Stamped `SectionStamp` provenance drawer           | Compact PR/commit lineage sheet              | `thesubject trace <sha>`              | Trailer support across Git VCS driver + i18n                                   |
| **`F4` Audit Sink & Policy-as-Code**    | `AuditEvent`, `PolicyRule`, `CLIENT_GUARDED_RPC_SCOPES` | `policy`, `auth`, `secrets`, `workspace`              | Escalation prompt state & audit query  | System-2 `KeycapHint` (`Y`/`N`/`D`) + Audit export | Remote high-risk `KeycapHint`/tap escalation | `thesubject audit verify/export`      | Applies uniformly to ALL provider tool calls (`mcp`, shell, fs) + i18n         |
| **`F5` Unified Durable Automation**     | Consolidated trigger/run schemas                        | `workflows` + `scheduledTasks` + `scheduling`         | Unified workflow runs store            | Merged Workflows & Triggers hub                    | Run status push & pause/resume               | `thesubject workflow run`             | Uses `F2` router + `F4` headless policy + i18n                                 |
| **`F6` Cost & Loop Circuit Breakers**   | `CircuitBreakerPolicy` & trip events                    | `usage`, `orchestration-v2`, `milestones`             | Live meter + paused state handling     | `StatusBanner` trip alert & Reset CTA              | Push/mobile trip badge + Grant `+N` turns    | Status exit codes in headless runs    | Graceful fallback estimation when provider omits exact tokens + i18n           |
| **`F7` Guided Doctor & Safe Auto-Heal** | `DiagnosticReport` & `HealPlan`                         | `diagnostics`, `observability`, `DatabaseMaintenance` | Doctor wizard state                    | Diagnostics hub (`Dry-Run` -> `Apply Safe Fixes`)  | Read-only Host Health alert banner           | `thesubject doctor [--heal] [--json]` | Checks every provider CLI availability + i18n                                  |
| **`F8` Scoped Ephemeral Review Packs**  | `HandoffPack` create/revoke/fetch                       | `guest`, `review`, `auth`, `relay`                    | Guest read-only pack projection        | Upgraded `/guest` diff+provenance route            | Native share link sheet (`Copy` / `Revoke`)  | Optional CLI link mint                | SecretCheck scrubber + i18n across guest viewer                                |
| **`F9` Local Corpus & Knowledge Index** | `ResearchQueryContract`, `CorpusDocumentRef`            | `intelligence`, `workspace`                           | Corpus citations state                 | Inline cited research pane                         | Search citations sheet (Phase 2)             | `thesubject index`                    | Respects `IgnorePatterns` + i18n                                               |
| **Settings IA Consolidation**           | None (UI route refactor + storage migration)            | None                                                  | Consolidated settings store            | Collapse 28 `_chat.settings.*.tsx` -> 7 hubs       | Mirror identical 7-category hierarchy        | N/A                                   | Migrate `subjectcode:*` keys + update i18n labels                              |

---

## 3. Module-to-Feature Dependency & Risk Matrix

| Target Feature                                          | Upstream Dependencies                                         | Downstream Consumers                   | Shared Tables / State                                    | Breaking Change Risk                                                       | Safe Parallel Wave                    |
| :------------------------------------------------------ | :------------------------------------------------------------ | :------------------------------------- | :------------------------------------------------------- | :------------------------------------------------------------------------- | :------------------------------------ |
| **`F4` Externalized Audit & Policy-as-Code**            | `auth`, `policy`, `secrets`, `persistence`                    | `F5`, `F6`, `F7`, `F8`, all tool calls | `THESUBJECT_HOME/audit/*.jsonl`, `audit_index`           | **Low** (additive guardrails over existing approvals)                      | **Wave 1 (Critical Path Foundation)** |
| **`F1` Worktree Runtime Provisioner**                   | `git`, `workspace`, `process`, `F4`                           | `preview`, `terminal`, `F7`            | `worktree_runtime_leases`                                | **Low** (backward-compatible shared mode remains)                          | **Wave 1**                            |
| **`F6` Cost & Loop Circuit Breakers**                   | `usage`, `orchestration-v2`, `checkpointing`                  | `F5`, `F2`                             | `circuit_breaker_policies`, `circuit_breaker_events`     | **Low** (default generous limits avoid breaking existing flows)            | **Wave 1**                            |
| **Settings IA Consolidation + `subjectcode:*` Cleanup** | `packages/design-ui`, `apps/web`, `apps/mobile`               | All client settings UX                 | Migrated localStorage/settings keys                      | **Medium** (must redirect old `_chat.settings.*` deep links safely)        | **Wave 1 / 2**                        |
| **`F2` Moonwitness Hybrid Router**                      | `packages/intelligence`, `provider`, `textGeneration`         | `F5`, `F6` (auto-downgrade), `F9`      | `intelligence_runtimes`, `intelligence_routing_policies` | **Low** (existing manual selection becomes default `explicit` policy)      | **Wave 2**                            |
| **`F7` Guided Doctor & Safe Auto-Heal**                 | `diagnostics`, `DatabaseMaintenance`, `F1`, `F4`              | CLI + Settings Diagnostics hub         | Snapshot backup metadata + audit log                     | **Low** (`--dry-run` default prevents unexpected side effects)             | **Wave 2**                            |
| **`F3` Provenance & Lineage Ledger**                    | `checkpointing`, `git`, `packages/intelligence`               | `review`, `pullRequest`, `F8`, `F9`    | `provenance_ledger`, `knowledge_records`                 | **Low** (Git trailers opt-in/commit-only configurable)                     | **Wave 2 / 3**                        |
| **`F5` Unified Durable Automation**                     | `workflows`, `scheduledTasks`, `scheduling`, `F2`, `F4`, `F6` | Unattended user jobs & git triggers    | `automation_definitions`, `automation_runs`              | **Medium** (requires SQLite forward migration of existing scheduled tasks) | **Wave 3**                            |
| **`F8` Scoped Ephemeral Review Packs**                  | `guest`, `review`, `auth`, `relay`, `F3`, `F4`                | Remote browser/mobile reviewers        | `guest_handoff_packs`                                    | **Low** (supersedes old basic `/guest` cleanly)                            | **Wave 3**                            |
| **`F9` Local Corpus & Knowledge Index**                 | `packages/intelligence`, `F2`, `F3`, `resourceTelemetry`      | Research queries & cross-repo recall   | `corpus_documents`, `corpus_fts`                         | **Low** (strictly opt-in per project)                                      | **Wave 4 (Future Expansion)**         |

---

## 4. Critical Path & Sequencing Rules

1. **Governance Before Unattended Autonomy (`F4` + `F6` -> `F5`):** Never ship consolidated unattended workflow execution (`F5`) without `F4` Externalized Policy/Audit and `F6` Cost/Loop Circuit Breakers in place first. Autonomous loops without tripwires and black-box audit trails create unacceptable quota and security exposure.
2. **Router Before Downgrade & Corpus (`F2` -> `F6 downgrade` & `F9`):** Circuit-breaker `DEGRADED_LOCAL` auto-downgrade and `F9` hybrid research depend on `F2` persisted health probes and `AiRoutingPolicy`.
3. **Provisioner Before Doctor Port Heal (`F1` -> `F7`):** `F7` can perform SQLite WAL, CLI, and git worktree checks immediately, while dead-PID port-lease reaping locks onto `F1`'s `worktree_runtime_leases` table.
4. **Contracts First (`packages/contracts` & `packages/intelligence`):** Every wave merges typed Schema definitions in `packages/contracts` first so `apps/server`, `packages/client-runtime`, `apps/web`, `apps/desktop`, and `apps/mobile` stay strictly type-checked (`effect-tsgo`) together.
