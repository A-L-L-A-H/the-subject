# `@moonwitness/plan-taskos` — TaskOS Brain, Ecosystem Absorb, Nine Worlds and Mobile Gaps (Flash-Ready · 8 Micro-Tasks)

- **Plan ID:** `subject-autonomous-phases`
- **ADR:** `.plan/subject-autonomous-phases/ADR-001-subject-autonomous-phases.md`
- **Total Micro-Tasks:** `8` (`T01`–`T08`)
- **Target Branch:** `main`
- **Merkle Root:** `0000000000000000...`

---

## 1. Disjoint File Ownership & Dependency DAG (Zero Overlap Guarantee)

| Wave   | Playbook                                                                                        | Tasks                                                  | Exclusive File Ownership                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Depends On |
| ------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **W0** | `.plan/subject-autonomous-phases/waves/W0.json` + ``                                            |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |            |
| **W1** | `.plan/subject-autonomous-phases/waves/W1.json` + `.plan/subject-autonomous-phases/specs/W1.md` | `T01`, `T02`, `T03`, `T04`, `T05`, `T06`, `T07`, `T08` | `packages/contracts/src/taskos.ts`, `apps/server/src/persistence/Migrations/129_TaskOsBrain.ts`, `apps/server/src/taskos/TaskBrainStore.ts`, `apps/server/src/taskos/TaskBrainStore.test.ts`, `apps/server/src/taskos/TaskGraphEngine.ts`, `apps/server/src/taskos/TaskLeaseService.ts`, `apps/server/src/taskos/TaskLeaseService.test.ts`, `apps/server/src/taskos/TaskProofService.ts`, `apps/server/src/knowledge/EvidenceGraph.ts`, `apps/server/src/knowledge/EvidenceGraph.test.ts`, `apps/server/src/mcp/CapabilityGate.ts`, `apps/server/src/provenance/TrajectoryCompactor.ts`, `apps/server/src/provenance/TrajectoryCompactor.test.ts`, `packages/intelligence/src/cognitiveCore.ts`, `packages/contracts/src/worlds.ts`, `packages/contracts/src/worlds.test.ts`, `apps/server/src/worlds/WorldGatewayService.ts`, `apps/web/src/pages/WorldGatewayPage.tsx`, `apps/web/src/routes/_chat.worlds.tsx`, `apps/mobile/src/features/settings/SettingsMcpRouteScreen.tsx`, `apps/mobile/src/features/swarm/SwarmRouteScreen.tsx`, `apps/mobile/src/features/triage/TriageScreen.tsx` |            |
| **W2** | `.plan/subject-autonomous-phases/waves/W2.json` + `.plan/subject-autonomous-phases/specs/W2.md` |                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `W1`       |

---

## 2. Global Micro-Task Checklist

### Wave W0 — Wave 0 (`.plan/subject-autonomous-phases/waves/W0.json`)

### Wave W1 — Wave 1: Core Absorb & Build (`.plan/subject-autonomous-phases/waves/W1.json`)

- [ ] **T01** — Port MIT mw-taskos SQLite schema & TaskOS contracts
- [ ] **T02** — TaskBrainStore, TaskGraphEngine with tests
- [ ] **T03** — TaskLeaseService, TaskProofService with tests
- [ ] **T04** — EvidenceGraph, CapabilityGate with tests
- [ ] **T05** — TrajectoryCompactor, cognitiveCore with tests
- [ ] **T06** — Worlds contracts & WorldGatewayService with tests
- [ ] **T07** — Build Nine Worlds Gateway UI and CanonExplorerEngine
- [ ] **T08** — Build mobile MCP Swarm and Triage screens

### Wave W2 — Wave 2: Integration & Sync (`.plan/subject-autonomous-phases/waves/W2.json`)

---

## 3. Execution Progress Ledger

| Wave | Task Range  | Completed Tasks | Last Commit SHA | Latest Verification Evidence |
| ---- | ----------- | --------------- | --------------- | ---------------------------- |
| W0   | `T01`–`T01` | `0 / 0`         | —               | —                            |
| W1   | `T01`–`T08` | `0 / 8`         | —               | —                            |
| W2   | `T01`–`T01` | `0 / 0`         | —               | —                            |
