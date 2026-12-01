# EVENT & ASYNC ARCHITECTURE — The Subject (Prompt 05)

> **Discipline:** Keep synchronous flows synchronous (auth checks, policy gates, quick reads, command commit). Use durable SQLite-backed queues/outbox strictly where side effects cross process/network boundaries or outlive an HTTP/WS request.

---

## 1. Synchronous vs. Asynchronous Decision Boundary

| Operation                                                | Execution Model                                 | Why This Choice Prevents Overengineering                                                                                                                                            |
| :------------------------------------------------------- | :---------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Auth / DPoP / Scope Check / `PolicyEngineV2`**         | **Synchronous in request path**                 | Zero queue hop latency; ensures immediate `403` / `DENY` enforcement before touching disk or sub-processes.                                                                         |
| **Orchestration Command Decision (`Orchestrator.ts`)**   | **Synchronous & Pure (zero I/O)**               | Deterministic state validation committed atomically with projections & outbox intent.                                                                                               |
| **Provider CLI Turn Execution, Git Checkpoint, PR Sync** | **Async Outbox (`EffectWorker.ts`)**            | Long-running external OS processes cannot run inside SQLite transactions or block WS pings.                                                                                         |
| **Live PTY / Command Stdout Streaming**                  | **Async In-Memory PubSub (`CommandOutputHub`)** | Ephemeral ring-buffer stream avoids flooding SQLite `orchestration_v2_events` (`16_performance-regressions.md`).                                                                    |
| **Cron / Webhook / Multi-Step Background Jobs (`F5`)**   | **Durable SQLite Step Engine (`workflow_*`)**   | Survives host sleeps/restarts cleanly without adding Redis or BullMQ infrastructure ([ADR-007](./ARCHITECTURE_DECISION_RECORDS/ADR-007-unified-durable-automation-over-sqlite.md)). |

---

## 2. Outbox & Durable Automation Pipeline

```mermaid
flowchart LR
    TRG["Triggers: Manual / Cron / Webhook / Git Hook"] --> UNQ{"Unique (workflow, idempotency_key)"}
    UNQ -- Duplicate --> DRP["Discard Duplicate (Return Existing run_id)"]
    UNQ -- New --> RUN["workflow_runs + KeepAwake Lease"]
    RUN --> STP["workflow_steps (Checkpoint per Step)"]
    STP --> POL{"F4 Headless Policy & F6 Circuit Breaker"}
    POL -- "Escalate Critical" --> WAI["workflow_waits (WaitingApproval / Deadlines)"]
    WAI -- "Webhook/Human Signal" --> SIG["workflow_signals Deduplication -> Wake Step"]
    POL -- "Allowed & In Budget" --> OUT["orchestration_v2_effect_outbox -> EffectWorker"]
    OUT -- "Transient Failure" --> RET["Exponential Backoff + Jitter"]
    RET -- "Max Attempts Exhausted" --> DLQ["Held / Dead-Letter + StatusBanner Alert"]
    OUT -- "Success" --> END["Complete Run & Release KeepAwake"]
```

---

## 3. Outbox, Retry, Idempotency & Ordering Semantics

| Mechanism                                    | Table / Module Proof                                                                         | Exact Engineering Behavior                                                                                                                                                                      |
| :------------------------------------------- | :------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Transactional Outbox**                     | `orchestration_v2_effect_outbox` (`Foundation.ts`)                                           | Claimed using `(status, available_at, lease_expires_at, created_at)` index; worker holds expiring lease so stalled claims become recoverable.                                                   |
| **Crash Recovery Retirement**                | `EffectWorker.ts` (`01_architecture.md`)                                                     | Effects tied to lost provider child PIDs are retired cleanly on boot (`Interrupted`) rather than replayed dangerously behind vanished processes.                                                |
| **Command Deduplication**                    | `orchestration_v2_command_receipts`                                                          | Duplicate retries with same `command_id` return stored status cleanly without double execution.                                                                                                 |
| **Workflow & Signal Deduplication (`F5`)**   | `workflow_runs_key (workflow, idempotency_key)` & `workflow_signals (signal_id, kept_until)` | Blocks duplicate trigger launches and guarantees retried webhook signals wake `workflow_waits` at most once (`110_Workflows.ts`).                                                               |
| **Early Signal Buffering**                   | `workflow_mail (address, value_json, expires_at)`                                            | Signals arriving before a wait opens sit in `workflow_mail` until claimed (`110_Workflows.ts:86`).                                                                                              |
| **Per-Thread Effect Ordering**               | Thread effect lane (`01_architecture.md`)                                                    | Steers, queued turns, rollback, and turn-end checkpoint capture serialize per `thread_id` so file mutations never reorder out of turn sequence.                                                 |
| **Cron Coalescing Across Host Sleep (`F5`)** | `workflow_triggers (next_at)` + `background/HostPowerMonitor.ts`                             | On host wake after N missed ticks, coalesce policy runs at most 1 latest slot (`run_once_latest`) rather than firing burst catch-ups.                                                           |
| **Retry & Dead-Letter Policy**               | `attempt_count` / `attempts`, `held` column                                                  | Transient errors back off exponentially with jitter; exhausted attempts transition to `held` (`workflow_runs.held = 1`) / `DeadLettered`, releasing `KeepAwake` and raising `StatusBanner` CTA. |

---

## 4. Event & Queue Observability

- **Outbox Depth & Lease Age:** Exposed in `diagnostics` (`thesubject doctor`) to detect stuck effect lanes or dead worker leases.
- **Event Loop Lag Guard:** `observability/EventLoopMonitor.ts` flags stalls `>= 20ms` p95 caused by any synchronous handler or background `F9` corpus pass.
- **Milestone Broadcasts:** `MilestoneHub.ts` delivers terse structured progress, `F6` 80% budget warnings, and `WaitingApproval` alerts without re-sending bulky diffs.
