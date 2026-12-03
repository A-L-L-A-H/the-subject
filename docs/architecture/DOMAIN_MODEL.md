# DOMAIN MODEL — The Subject (Prompt 05)

> **Purpose:** Establish crisp DDD Bounded Contexts, Aggregates, Entities, Value Objects, Domain Services, Invariants, and single-owner rules so business logic never scatters across handlers or UI clients.

---

## 1. Bounded Context Map

```mermaid
flowchart LR
    ID["Identity, Access & Guest (auth, device, guest F8)"] --> GOV["Policy & Externalized Audit (policy, secrets, F4)"]
    ORCH["Orchestration & Execution (orchestration-v2, F6)"] --> WK["Workspace, Git & Provenance (git, workspace, F1, F3)"]
    ORCH --> INT["Provider & Moonwitness Intelligence (provider-*, F2, F9)"]
    ORCH --> GOV
    AUTO["Unified Durable Automation (workflows + F5)"] --> ORCH
    AUTO --> GOV
    OPS["Diagnostics, Usage & Telemetry (diagnostics, F7)"] --> WK
    OPS --> ORCH
    SUR["Multi-Surface Clients (client-runtime, web, desktop, mobile)"] --> ORCH
    SUR --> ID
    SUR --> OPS
```

---

## 2. Subdomains & Bounded Context Ownership

| Subdomain Type | Bounded Context                             | Owning Server Modules / Packages                                                                                      | Single-Owner Rule                                                                                                                                         |
| :------------- | :------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Core**       | **Orchestration & Execution**               | `apps/server/src/orchestration-v2`, `milestones`, `checkpointing`                                                     | Only `Orchestrator.ts` decides orchestration transitions; clients NEVER derive thread settlement.                                                         |
| **Core**       | **Workspace & Worktree Runtime**            | `apps/server/src/workspace`, `git`, `vcs`, `terminal`, `preview`, `process`, `F1`                                     | Only `TaskFolders.ts` owns layout command execution; `WorkspaceFileSystem.ts` enforces write root containment; `WorktreeRuntimeService` owns port leases. |
| **Core**       | **Provider & Moonwitness Intelligence**     | `packages/provider-*`, `effect-acp`, `packages/intelligence`, `apps/server/src/{provider,textGeneration}`, `F2`, `F9` | Providers expose capabilities only; `IntelligenceRouterService` owns locality selection & fallback decisions.                                             |
| **Supporting** | **Identity, Access & Guest Collaboration**  | `apps/server/src/{auth,device,peer,relay,guest}`, `F8`                                                                | Only `EnvironmentAuth` issues/revokes sessions; `GuestShareService` owns isolated HMAC packs (never `auth_sessions`).                                     |
| **Supporting** | **Policy & Externalized Audit**             | `apps/server/src/{policy,secrets}`, `F4`                                                                              | `PolicyEngineV2` owns permission verdicts (`Managed > Repo > Session`); `AuditSinkService` owns external `THESUBJECT_HOME/audit/` appends.                |
| **Supporting** | **Source Control & Provenance**             | `apps/server/src/{sourceControl,pullRequest,review}`, `packages/source-control-*`, `F3`                               | `ProvenanceLedgerService` owns commit/checkpoint trace links & trailer generation.                                                                        |
| **Supporting** | **Durable Automation**                      | `apps/server/src/{workflows,scheduledTasks,scheduling,background}`, `F5`                                              | Consolidated trigger/step runner owns schedule coalescing, waits, signals, and `KeepAwake` leases.                                                        |
| **Generic**    | **Diagnostics, Usage & Resource Telemetry** | `apps/server/src/{diagnostics,observability,resourceTelemetry,usage,telemetry}`, `F6`, `F7`                           | `CircuitBreakerService` owns thread/workflow trip state; `DoctorService` owns `AUTO_SAFE` classification.                                                 |

---

## 3. Core Aggregates, Entities & Value Objects

| Bounded Context                        | Aggregate Root                                         | Child Entities                                                             | Key Value Objects                                                                      | Core Invariants                                                                                                                                                      |
| :------------------------------------- | :----------------------------------------------------- | :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Orchestration**                      | `ThreadAggregate` (`threadId`)                         | `Run`, `RunAttempt`, `TurnItem`, `Checkpoint`, `Subagent`                  | `ThreadId`, `CommandId`, `SequenceNumber`, `RuntimeMode`, `CircuitBreakerState` (`F6`) | 1 active mutating turn per `worktreeId`; turn-end `Checkpoint` capture must settle before next steer/revert mutates files; revert aborts if provider rollback fails. |
| **Workspace Runtime (`F1`)**           | `WorktreeRuntimeLease` (`worktreeId`)                  | `TrackedProcessHandle`                                                     | `PortBlock (base, count=4)`, `EnvTemplateHash`, `RepoPath`, `BranchRef`                | `portBase` in `31000..49000` must not overlap active leases; `.env.local` written only if `.gitignore` ignores it; teardown stops tracked PIDs only.                 |
| **Provider / Moonwitness (`F2`/`F9`)** | `ProviderSessionBinding` & `IntelligenceRoutingPolicy` | `LocalAiRuntimeContract`, `RoutingDecision`, `KnowledgeRecord` (`F3`/`F9`) | `AiExecutionLocality ("local"                                                          | "remote"                                                                                                                                                             | "hybrid")`, `ProvenanceRef`, `CorpusDocumentRef` | `airgapped` workspace sensitivity blocks all remote cloud dispatch; `CorpusDocumentRef` ACL prevents unlinked cross-repo leakage. |
| **Policy & Audit (`F4`)**              | `PolicyProfile` & `AuditChainSegment`                  | `PolicyRule`, `ApprovalGrant`                                              | `RiskTier ("low"                                                                       | "medium"                                                                                                                                                             | "high"                                           | "critical")`, `EntrySha256`, `PrevSha256`                                                                                         | `ManagedPolicy` denials cannot be lowered; agent writes targeting `THESUBJECT_HOME/audit/` or `~/.subject/userdata` hard-deny unconditionally; audit secrets redacted prior to hash. |
| **Identity & Guest (`F8`)**            | `AuthSession` & `GuestHandoffPack`                     | `ConnectedDevice`, `PairingLink`, `PeerEnvironmentLink`, `GuestComment`    | `SessionScopeSet`, `DpopThumbprint`, `BundleDigest`, `TtlWindow`                       | Privilege narrowing only (never widen on token exchange); pairing tokens single-use; guest HMAC tokens never accepted on `/ws` admin or `/mcp`.                      |
| **Automation (`F5`)**                  | `WorkflowRun` (`runId`)                                | `WorkflowStep`, `WorkflowWait`, `WorkflowTrigger`, `WorkflowSignal`        | `IdempotencyKey`, `RetryBackoff`, `KeepAwakeLease`                                     | Unique `(workflow, idempotencyKey)` blocks duplicate executions; unattended runs drop to headless policy profile + bounded `CircuitBreakerPolicy`.                   |

---

## 4. Key Domain Events & State Lifecycles

- **Orchestration Events (`orchestration_v2_events`):** `ThreadCreated`, `TurnStarted`, `TurnItemRecorded`, `RunCompleted`, `CheckpointCaptured`, `ContextTransferred`, `CircuitBreakerTripped` (`F6`), `ThreadArchived`.
- **Governance & Operational Events (Audit Sink `F4` / Telemetry):** `PolicyEscalated`, `LayoutCommandApproved`, `ToolPreExecRecorded`, `ToolPostExecRecorded`, `AiRuntimeFallbackSwitched` (`F2`), `GuestPackMinted` (`F8`), `DoctorAutoHealed` (`F7`).
- **Workspace Lifecycle (`F1`):** `Draft -> ProvisioningWorktree -> Ready -> TurnRunning <-> WaitingApproval / PausedBreaker -> Checkpointing -> Ready -> TearingDown -> Archived`.
- **Circuit Breaker Lifecycle (`F6`):** `CLOSED -> WARNING_80PCT -> DEGRADED_LOCAL (optional) -> TRIPPED_PAUSED -> CLOSED (human reset)`.

_(Detailed transition diagrams and validation rules for all 6 operational pipelines are formalized in [docs/product/BUSINESS_LOGIC_SPECIFICATION.md](../product/BUSINESS_LOGIC_SPECIFICATION.md).)_
