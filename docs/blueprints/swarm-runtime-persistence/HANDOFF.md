# Swarm Runtime Persistence — Implementation Handoff

## For Implementers

This document describes the integration points and patterns for implementing the Swarm Runtime Persistence plan.

## Core Services to Implement

### 1. SwarmAssignmentStore (W3/T04)

**Location:** `apps/server/src/persistence/SwarmAssignmentStore.ts`

**Interface:**

```typescript
interface SwarmAssignmentStore {
  upsert(assignment: SwarmWorkerAssignment): Effect.Effect<SwarmWorkerAssignment>;
  getAll(swarmSessionId: string): Effect.Effect<ReadonlyArray<SwarmWorkerAssignment>>;
  get(
    swarmSessionId: string,
    workerId: string,
  ): Effect.Effect<Option.Option<SwarmWorkerAssignment>>;
  delete(swarmSessionId: string, workerId: string): Effect.Effect<void>;
  deleteAll(swarmSessionId: string): Effect.Effect<void>;
}
```

**Key Design:**

- Key: `swarmSessionId + ":" + workerId` (or `commandId` from delegation)
- Idempotent: `upsert` with same key returns existing record (accepted-retry)
- Storage: Use existing projection store / event store / SQLite
- Effect.Service with `Effect.gen` implementation

### 2. SwarmStateProjection (W4/T06)

**Location:** `apps/server/src/swarm/SwarmStateProjection.ts`

**Interface:**

```typescript
interface SwarmStateProjection {
  subscribe(swarmSessionId: string): Effect.Stream<SwarmState>;
  getCurrent(swarmSessionId: string): Effect.Effect<SwarmState>;
}
```

**Output Schema (SwarmState from packages/contracts/src/swarm.ts):**

```typescript
{
  sessionId: string,
  workers: ReadonlyArray<SwarmWorkerAssignment>, // from SwarmAssignmentStore
  createdAt: DateTimeUtc,
  updatedAt: DateTimeUtc
}
```

**Critical:** Empty store → empty `workers` array. No synthetic data.

### 3. SwarmVerdictStore (W5/T08)

**Location:** `apps/server/src/swarm/SwarmVerdictStore.ts`

**Schema:** `SwarmReviewVerdict`

```typescript
{
  workerId: string,        // NodeId
  round: number,
  verdict: "approve" | "reject" | "request_changes",
  reviewerId: string,      // NodeId of reviewer
  timestamp: DateTimeUtc,
  reasoning?: string
}
```

**Key:** `workerId + ":" + round`
**Integration:** Prosecutor/reviewer agents call `upsert(verdict)`

### 4. SwarmViolationStore (W5/T09)

**Location:** `apps/server/src/swarm/SwarmViolationStore.ts`

**Schema:** `SwarmScopeViolation`

```typescript
{
  workerId: string,
  filePath: string,
  ownerFiles: ReadonlyArray<string>,
  violationType: "outside_owner_files",
  detectedAt: DateTimeUtc,
  guardRunId: string      // RunId from GitHygieneGuard execution
}
```

**Key:** `workerId + ":" + filePath + ":" + guardRunId`
**Integration:** **GitHygieneGuard calls this** after detecting violation — real provenance!

## Contract Changes Required

### packages/contracts/src/orchestratorMcp.ts (T02)

Add to `OrchestratorMcpDelegateTaskInput`:

- `wave?: string`
- `modelTier?: string`
- `brief?: string`

All `Schema.optional()` for backward compatibility.

### packages/contracts/src/swarm.ts (T02, T03, T08, T09)

Add to `SwarmWorkerAssignment`:

- `wave?: string`
- `modelTier?: string`
- `brief?: string`

Add new types:

- `SwarmReviewVerdict`
- `SwarmScopeViolation`
- Updated `SwarmState` with `workers`, `verdicts`, `violations`

## Integration Points

### SwarmService (W3/T05, W4/T06)

- Inject `SwarmAssignmentStore` and `SwarmStateProjection`
- `addWorker(assignment)` → `store.upsert(assignment)`
- `getState()` → `projection.getCurrent(sessionId)`
- On worker creation from delegation: extract wave/modelTier/brief from `OrchestratorMcpDelegateTaskInput`

### OrchestratorMcpService (W3/T05)

- When dispatching swarm workers, pass wave/modelTier/brief in delegation input
- Use `clientRequestId` for idempotency key

### GitHygieneGuard (W5/T09) — CRITICAL

```typescript
// In GitHygieneGuard.ts, after detecting outside_owner_files:
const violation: SwarmScopeViolation = {
  workerId: subagentId,
  filePath: offendingFile,
  ownerFiles: workerOwnerFiles,
  violationType: "outside_owner_files",
  detectedAt: DateTimeUtc.now(),
  guardRunId: currentRunId,
};
yield * SwarmViolationStore.upsert(violation);
```

### Client Runtime (W4/T07)

**packages/client-runtime/src/swarm.ts:**

```typescript
export const subscribeSwarmState = (sessionId: string): Effect.Stream<SwarmState> =>
  // WebSocket/MCP subscription to SwarmStateProjection
```

**apps/web/src/components/swarm/SwarmPanel.tsx:**

- Subscribe via client-runtime
- Render `state.workers` array
- Display: role, model, wave, modelTier, brief, status
- Empty state: "No workers yet"

**apps/mobile/src/screens/SwarmScreen.tsx:**

- Same pattern, mobile layout

## Remote Delegation (Preserve Semantics)

**RemoteDelegation service** (existing) handles cross-environment dispatch.

- Identity: `remoteChild.environmentId + ":" + remoteChild.threadId`
- Result: Comes back via `OrchestrationV2RemoteTaskChild`
- **Do not break** — new stores must work with remote workers too

## Model Tier Escalation

From manifest.json `execution_policy.escalation_chain`:
`["fast", "standard", "deep", "human"]`

Tasks specify `model_tier` in lifecycle. Escalation on verification failure.

## Git Hygiene Invariants

- `.plan/.brain/` and `.plan/*/.leases.local.json` gitignored
- One atomic commit per task: `git commit --only <owner-files>`
- Never `git add -A`
- Proof secrets redacted via `redactSensitiveText`

## Files You'll Touch (Owner Files Summary)

| Task | Files                                                                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------- |
| T02  | packages/contracts/src/orchestratorMcp.ts, packages/contracts/src/swarm.ts                                                  |
| T03  | packages/contracts/src/swarm.ts                                                                                             |
| T04  | apps/server/src/swarm/SwarmService.ts, apps/server/src/persistence/SwarmAssignmentStore.ts, packages/contracts/src/swarm.ts |
| T05  | apps/server/src/swarm/SwarmService.ts, apps/server/src/mcp/OrchestratorMcpService.ts                                        |
| T06  | apps/server/src/swarm/SwarmStateProjection.ts, apps/server/src/swarm/SwarmService.ts                                        |
| T07  | apps/web/src/components/swarm/SwarmPanel.tsx, apps/mobile/src/screens/SwarmScreen.tsx, packages/client-runtime/src/swarm.ts |
| T08  | apps/server/src/swarm/SwarmVerdictStore.ts, packages/contracts/src/swarm.ts                                                 |
| T09  | apps/server/src/swarm/SwarmViolationStore.ts, apps/server/src/git/GitHygieneGuard.ts, packages/contracts/src/swarm.ts       |
| T10  | apps/server/src/swarm/SwarmVerificationMatrix.test.ts, docs/blueprints/swarm-runtime-persistence/VERIFICATION.md            |
| T11  | docs/blueprints/swarm-runtime-persistence/README.md, docs/blueprints/swarm-runtime-persistence/HANDOFF.md                   |

## Execution Commands

```bash
# Start
plan-taskos reindex
plan-taskos next --claim

# Per task cycle
# 1. Edit ONLY owner_files
# 2. Verify
plan-taskos complete T02 --commit

# After wave
plan-taskos sync

# Parallel swarm
plan-taskos export-swarm swarm-runtime-persistence --wave W3 --max-parallel 4
```
