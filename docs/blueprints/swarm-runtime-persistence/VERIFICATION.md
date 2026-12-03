# Swarm Runtime Persistence — Verification Test Matrix

## Test Cases (All Must Pass)

### 1. Cold Restart Test

**File:** `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` - `coldRestart`

**Procedure:**

1. Start server
2. Create swarm session via MCP
3. Add 3 workers with assignments (wave, modelTier, brief populated)
4. Verify `getState()` returns 3 workers with all fields
5. Restart server process
6. Call `getState()` for same session
7. **Assert:** 3 workers returned with all fields intact (wave, modelTier, brief)

**Expected:** Assignments persist across server restart

### 2. Missing/Partial Metadata Test

**File:** `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` - `missingPartialMetadata`

**Procedure:**

1. Write assignment to store WITHOUT wave/modelTier/brief (simulate old record)
2. Write assignment WITH only wave
3. Write assignment WITH all three fields
4. Read all via projection
5. **Assert:**
   - Record 1: wave=undefined, modelTier=undefined, brief=undefined
   - Record 2: wave="W1", modelTier=undefined, brief=undefined
   - Record 3: all three populated
   - No crashes/errors on read

**Expected:** Backward compatibility - optional fields handle gracefully

### 3. Idempotent Retry Test

**File:** `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` - `idempotentRetry`

**Procedure:**

1. Call delegation with `clientRequestId: "cmd-123"` and assignment data
2. Capture returned record
3. Call delegation AGAIN with same `clientRequestId: "cmd-123"` and same data
4. Capture returned record
5. Call delegation THIRD time with same `clientRequestId` but DIFFERENT data
6. **Assert:**
   - Call 1 and 2 return IDENTICAL record (same object identity or deep equal)
   - Call 3 returns record from call 1 (original data preserved, not overwritten)
   - Store has exactly 1 record for that key

**Expected:** Accepted-retry semantics - duplicate commandId returns existing record

### 4. Verdict Persistence Test

**File:** `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` - `verdictPersistence`

**Procedure:**

1. Create worker assignment in store
2. Write verdict via `SwarmVerdictStore.upsert()`:
   ```typescript
   { workerId: "worker-1", round: 1, verdict: "approve", reviewerId: "reviewer-1", timestamp: now, reasoning: "Good work" }
   ```
3. Write second verdict for round 2: `request_changes`
4. Read verdicts via `getByWorker("worker-1")`
5. Read projection for swarm session
6. **Assert:**
   - Store returns 2 verdicts ordered by round
   - Projection includes verdicts in worker view
   - Verdict fields: workerId, round, verdict, reviewerId, timestamp, reasoning

**Expected:** Review verdicts stored, retrieved, and projected

### 5. Violation Provenance Test

**File:** `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` - `violationProvenance`

**Procedure:**

1. Create worker assignment with `ownerFiles: ["src/allowed.ts"]`
2. Simulate GitHygieneGuard detection: worker modifies `src/forbidden.ts`
3. Call `SwarmViolationStore.upsert()` with real detection data:
   ```typescript
   {
     workerId: "worker-1",
     filePath: "src/forbidden.ts",
     ownerFiles: ["src/allowed.ts"],
     violationType: "outside_owner_files",
     detectedAt: now,
     guardRunId: "run-456"
   }
   ```
4. Read violations via `getByWorker("worker-1")`
5. Read projection for swarm session
6. **Assert:**
   - Store returns violation with all fields including `guardRunId`
   - Projection includes violations in worker view
   - `violationType` is exactly `"outside_owner_files"`
   - `guardRunId` traces back to actual guard execution

**Expected:** Real GitHygieneGuard integration - not pretending WorkflowStore writes them

### 6. Remote Delegation Test

**File:** `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` - `remoteDelegation`

**Procedure:**

1. Set up linked environment (remote)
2. Dispatch swarm worker to remote via `OrchestratorMcpDelegateTaskInput` with `target.environmentId` set
3. Verify `remoteChild` field populated in result
4. Remote worker completes work
5. Result comes back via `OrchestrationV2RemoteTaskChild`
6. Check SwarmAssignmentStore for this worker
7. **Assert:**
   - Assignment stored with same `workerId` (NodeId)
   - `remoteChild.environmentId` and `remoteChild.threadId` preserved
   - Identity semantics: local and remote workers both in store
   - Result semantics: completion flows back through RemoteDelegation service

**Expected:** Remote delegation identity/result semantics preserved across environments

---

## Test Infrastructure

### Executed Verification Command

```powershell
Set-Location apps/server; npx vp test run src/swarm/SwarmVerificationMatrix.test.ts
```

### SwarmVerificationMatrix.test.ts Structure

Implemented in `apps/server/src/swarm/SwarmVerificationMatrix.test.ts` using Effect `@effect/vitest`, SQLite `Migration128` (`128_SwarmRuntime.ts`), `SqlitePersistence.layerFromPath` (for cold-restart reopening), `SwarmAssignmentStore`, `SwarmService`, `OrchestratorMcpService`, `SwarmVerdictStore`, `SwarmViolationStore`, and `GitHygieneGuard`:

- `coldRestart`: persists 3 workers across `SwarmService` cold restart against file-backed SQLite.
- `missingPartialMetadata`: verifies omitted/partial `wave`, `modelTier`, and `brief` remain `undefined` without fabrication.
- `idempotentRetry`: verifies repeated `OrchestratorMcpService.delegateTask` calls with the same `clientRequestId` (`cmd-123`) preserve the original persisted assignment.
- `verdictPersistence`: verifies `SwarmVerdictStore.upsert`, `getByWorker`, and `getAll` round-ordering and `(workerId, round)` idempotency.
- `violationProvenance`: verifies `GitHygieneGuard.audit` persists real `outside_owner_files` records with `guardRunId` into `SwarmViolationStore` idempotently.
- `remoteDelegation`: verifies `OrchestratorMcpService.delegateTask` with `RemoteDelegation` preserves `childThreadId: null` and `remoteChild` identity/result semantics while persisting `remoteEnvironmentId`, `remoteThreadId`, and assignment metadata alongside local workers.

---

## CI Integration

```yaml
- name: Swarm Persistence Verification
  run: |
    vp run --filter thesubject test -- src/swarm/SwarmVerificationMatrix.test.ts
```

---

## Acceptance Checklist

- [x] All 6 matrix cases implemented and passing in `apps/server/src/swarm/SwarmVerificationMatrix.test.ts`
- [x] Cold restart verified against file-backed SQLite (`SqlitePersistence.layerFromPath`)
- [x] Idempotent retry tested through `OrchestratorMcpService.delegateTask`
- [x] Verdict store integration tested against `swarm_verdicts`
- [x] Violation provenance tested with real `GitHygieneGuard` persisting to `swarm_violations`
- [x] Remote delegation tested preserving `RemoteDelegation` identity and result semantics
- [x] No flaky timers or sleeps — all deterministic
