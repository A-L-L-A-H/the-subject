# Swarm Runtime Persistence — Implementation Blueprint

## Overview

This blueprint defines a phased plan for durable Swarm runtime persistence so the Swarm UI reads truthful worker assignments, scope-violation records, and prosecutor-review feed.

**Plan ID:** `swarm-runtime-persistence`
**Waves:** 6 (W1–W6)
**Tasks:** 11 (T01–T11)
**Type:** Planning only — no code edits in this phase

## Wave Summary

| Wave | Title                                 | Tasks    | Dependencies |
| ---- | ------------------------------------- | -------- | ------------ |
| W1   | Confirm persistence boundary          | T01      | —            |
| W2   | Backward-compatible metadata contract | T02, T03 | W1           |
| W3   | Persistence and lifecycle design      | T04, T05 | W2           |
| W4   | Projection read model and UI truth    | T06, T07 | W3           |
| W5   | Verdict and violation provenance      | T08, T09 | W4           |
| W6   | Verification matrix and handoff       | T10, T11 | W5           |

## Task Summary

| Task | Title                                                | Tier     | Risk | Owner Files                                              |
| ---- | ---------------------------------------------------- | -------- | ---- | -------------------------------------------------------- |
| T01  | Persist honest Swarm worker assignments              | deep     | R2   | SwarmService.ts, OrchestratorMcpService.ts, swarm.ts     |
| T02  | Add wave, modelTier, brief to delegation contract    | standard | R1   | orchestratorMcp.ts, swarm.ts                             |
| T03  | Add wave, modelTier, brief to Swarm contracts        | standard | R1   | swarm.ts                                                 |
| T04  | Design durable payload store for Swarm assignments   | deep     | R2   | SwarmService.ts, SwarmAssignmentStore.ts, swarm.ts       |
| T05  | Integrate SwarmService with durable assignment store | standard | R2   | SwarmService.ts, OrchestratorMcpService.ts               |
| T06  | Create SwarmStateProjection for read model           | deep     | R2   | SwarmStateProjection.ts, SwarmService.ts                 |
| T07  | Wire Swarm UI to projection (web + mobile)           | standard | R2   | SwarmPanel.tsx, SwarmScreen.tsx, client-runtime/swarm.ts |
| T08  | Design prosecutor review verdict store               | deep     | R2   | SwarmVerdictStore.ts, swarm.ts                           |
| T09  | Design scope violation event store                   | deep     | R2   | SwarmViolationStore.ts, GitHygieneGuard.ts, swarm.ts     |
| T10  | Define verification test matrix                      | standard | R1   | SwarmVerificationMatrix.test.ts, VERIFICATION.md         |
| T11  | Create handoff documentation and blueprint registry  | standard | R1   | README.md, HANDOFF.md                                    |

## Execution (After Planning Phase)

```bash
# Reindex brain from Git
plan-taskos reindex

# Claim and execute tasks one at a time
plan-taskos next --claim
# ... edit ONLY owner_files for claimed task ...
plan-taskos complete <task-id> --commit

# After bursts, sync projections
plan-taskos sync

# For parallel swarm execution
plan-taskos export-swarm swarm-runtime-persistence --wave W1 --max-parallel 4
```

## Key Contracts (Current State)

### `OrchestratorMcpDelegateTaskInput` (packages/contracts/src/orchestratorMcp.ts:179-231)

- Has: role, ownerFiles, tierDelta, reviewLoop, isolation, mode, timeoutMs
- Missing: wave, modelTier, brief → **T02 adds these as optional**

### `OrchestrationV2Subagent` (packages/contracts/src/orchestrationV2.ts:1092-1134)

- Has: id, threadId, runId, model, status, timestamps
- Missing: ownerFiles linkage → **T04/T05 design store to capture this**

### `GitHygieneGuard` (apps/server/src/git/GitHygieneGuard.ts)

- Produces: `outside_owner_files` violations at audit time
- No durable event store → **T09 creates SwarmViolationStore with real integration**

### Prosecutor Review Verdicts

- No producer found in codebase → **T08 creates SwarmVerdictStore with minimum integration surface**

## Success Criteria (All Must Pass)

- [ ] 4-6 dependency waves with strict owner_files (1-3 per task), acyclic depends_on
- [ ] Backward-compatible metadata contract (wave, modelTier, brief + existing role/ownerFiles/reviewLoop)
- [ ] Idempotent persistence linked to subagent identity/commandId with accepted-retry semantics
- [ ] Truthful empty display when records absent (no synthetic workers/tier/wave/verdicts)
- [ ] Real provenance for review verdicts and scope violations (no pretending WorkflowStore writes them)
- [ ] Tests: cold restart, missing/partial metadata, idempotent retry, verdict persistence, violation provenance, remote delegation

## Files in This Blueprint

```
.plan/swarm-runtime-persistence/
├── manifest.json              # Plan header, waves, projections
├── ADR-001-swarm-runtime-persistence.md  # Architectural decision record
├── waves/
│   ├── W0.json                # Empty scaffold
│   ├── W1.json                # T01
│   ├── W2.json                # T02, T03
│   ├── W3.json                # T04, T05
│   ├── W4.json                # T06, T07
│   ├── W5.json                # T08, T09
│   └── W6.json                # T10, T11
└── specs/
    ├── W1.md                  # T01 spec
    ├── W2.md                  # T02, T03 spec
    ├── W3.md                  # T04, T05 spec
    ├── W4.md                  # T06, T07 spec
    ├── W5.md                  # T08, T09 spec
    └── W6.md                  # T10, T11 spec

docs/blueprints/swarm-runtime-persistence/
├── README.md                  # This file
├── HANDOFF.md                 # Implementation handoff
└── VERIFICATION.md            # Test procedures (from T10)
```
