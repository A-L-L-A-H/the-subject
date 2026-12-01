# DATA FLOW & CONSISTENCY — The Subject (Prompt 05)

> **Source of Truth Invariant:** Persisted SQLite projections (`orchestration_v2_projection_*`), Git repository refs, and externalized `THESUBJECT_HOME/audit/*.jsonl` logs own ground truth. Clients (`apps/{web,desktop,mobile}`) render bounded projections and never reconstruct settlement from local timers.

---

## 1. Command Write Path & Effect Execution Sequence

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (Web/Desktop/Mobile)
    participant A as RpcAuthorization + PolicyV2
    participant O as Pure Orchestrator
    participant S as EventSink + writerWorker (SQLite)
    participant W as EffectWorker + F1/F2/F6
    participant P as Provider CLI / Git / Shell
    participant H as CommandOutputHub / WS Deltas

    C->>A: createEnvironmentRpcCommand (DPoP + WS Ticket)
    A->>O: Authorized Command (command_id)
    O->>O: Pure validation + state transition (Zero I/O)
    O->>S: Decide Events + Projection Diff + Outbox Item
    S-->>C: Command ACK (Intent Committed atomically)
    S-->>H: Notify subscribers (Bounded Delta)
    W->>S: Claim orchestration_v2_effect_outbox row
    W->>W: Select AI runtime (F2) + Check Breaker (F6) + Audit PRE_EXEC (F4)
    W->>P: Spawn / Drive Provider Turn or Git Op
    P-->>H: Stream live stdout (CommandOutputHub BYPASSES DB)
    H-->>C: Expanded command row stdout stream
    P-->>W: Turn completed
    W->>O: Feed TurnCompleted / CheckpointCapture commands
```

---

## 2. Read Path, Wire Budgets & Media Delivery

1. **Cold Boot / Initial Shell Sync (`boundedSnapshotTransport.ts`):**
   - Server queries active navigation rows only from `orchestration_v2_projection_threads` via `readerWorker`—omitting archived threads, idle subagents, and finished turn item bodies (`16_performance-regressions.md`).
2. **Thread Open & Incremental Pagination:**
   - Queries `orchestration_v2_turn_item_positions` using indexed `(thread_id, ordinal)` bounds; full `checkpoint_diff_blobs` load lazily on diff view open.
3. **Live Stdout Bypass (`CommandOutputHub.ts`):**
   - Provider/terminal raw stdout streams through an in-memory bounded ring buffer to subscribed clients _only while the command row is expanded_, skipping `orchestration_v2_events` completely to prevent SQLite write amplification.
4. **Canonical Asset Serving (`AssetAccess.ts`):**
   - Signed asset URLs validate canonical device/inode identity on read; HTML workspace pages serve scoped static dependencies inside the page folder only (no hidden files, no external symlinks).

---

## 3. Per-Workflow Consistency Matrix

Rather than forcing one brittle consistency rule across the whole system, each workflow binds to explicit guarantees:

| Workflow / Operation                             | Consistency Model                        | Transaction / Synchronization Boundary                                                                                                                            | Rationale & User-Visible Guarantee                                                                                  |
| :----------------------------------------------- | :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| **Command Receipt & Projection Update**          | **Strong ACID (Local SQLite)**           | Single `EventSink` writerWorker transaction (`receipts` + `events` + `projections` + `outbox`)                                                                    | Guarantees exact at-most-once command handling (`orchestration_v2_command_receipts`) and durable intent before ACK. |
| **Provider Turn -> Turn-End Checkpoint**         | **Sequential Causal Consistency**        | `Run` marks `completed` on provider exit -> turn-end `Checkpoint` captures on thread effect lane; `waiting` guards queue next steer/revert (`01_architecture.md`) | Prevents edits or rollbacks from racing ahead of the hidden Git checkpoint ref capture.                             |
| **Policy Escalation & `F4` Audit Write**         | **Strict Synchronous / Fail-Closed**     | `PRE_EXEC` JSONL `fsync` completes BEFORE spawning `critical` tool; malformed `.thesubject/policy.json` falls back to `escalate`                                  | Audit record cannot disappear if the child shell crashes or tries to wipe files.                                    |
| **Worktree Port Allocation (`F1`)**              | **Strong Serialized Lease + Live Probe** | `worktree_runtime_leases` SQLite transaction + loopback socket bind verification                                                                                  | Prevents two parallel worktrees from receiving overlapping `port_base` ranges.                                      |
| **Auth Revocation & Guest Revoke (`F8`)**        | **Strong Synchronous Read Check**        | Session / pack lookup checks `revoked_at IS NULL` & TTL on every HTTP/WS upgrade/request (Documented exception: signed asset URLs remain valid until expiry)      | Revoking a device or guest share cuts off subsequent requests immediately.                                          |
| **Pull Request Cache & Diff Annotations**        | **Bounded Eventual Consistency**         | Cached in SQLite (`PullRequestReadCache`) & refreshed asynchronously via `pullRequest` drivers                                                                    | Eliminates blocking GitHub/GitLab/Forgejo API latencies on every thread focus.                                      |
| **Mobile Reconnect Catch-Up (`client-runtime`)** | **Causal Delta Catch-Up**                | Replays projection deltas since client's last observed sequence; resets via bounded snapshot on gap                                                               | Fast battery-friendly mobile resume across Wi-Fi <-> Tailscale hops.                                                |

---

## 4. Caching, Invalidation & Race-Condition Mitigations

- **Stale Hook TOCTOU Defense (`04_environment-auth.md`):** Before executing `pull_request_create` push, `GitVcsDriver` re-reads repository hook digests immediately prior to spawning `git push` inside an isolated `push-hooks` launcher directory outside the checkout; any unapproved edit aborts push and re-prompts the user.
- **Duplicate Command Retries:** Network flakes causing mobile/web clients to resend the same `command_id` hit `orchestration_v2_command_receipts` PK and return cleanly without re-running turns.
- **UI Optimistic Reconciliation:** Clients NEVER invent persisted settled states (`Runtime`, `Diff`, `PR`); optimistic pending states are tagged clearly in `packages/client-runtime` and reconciled strictly against server-emitted projection sequence numbers.
- **Crash-Lost Provider Processes:** On server startup recovery, `EffectWorker` retires orphaned outbox effects tied to vanished provider PIDs rather than blindly re-executing stale mutations (`01_architecture.md`).
