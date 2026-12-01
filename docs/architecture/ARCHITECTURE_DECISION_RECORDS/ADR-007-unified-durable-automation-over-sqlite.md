# ADR-007: Consolidated SQLite-Backed Durable Automation Engine (`F5`)

- **Status:** Proposed (P2 Priority — Prompt 04 / 05)
- **Date:** 2026-12-02

## Context

Currently `apps/server/src/workflows/` (`workflow_runs`, `workflow_steps`, `workflow_waits`, `workflow_triggers`, `workflow_hooks`, `workflow_mail`, `workflow_marks`, `workflow_signals`), `apps/server/src/scheduledTasks/` (`scheduled_tasks` + webhook delivery/replay tables), and `apps/server/src/scheduling/` run overlapping scheduler, cron trigger, webhook, and delivery-proof infrastructure.

## Options Considered

1. **Keep Both Engines Separate:** Ongoing duplicate maintenance across backend + `_chat.workflows.tsx` vs `_chat.settings.scheduled-tasks.tsx`.
2. **Adopt Temporal / Redis + BullMQ:** Introduces heavy external JVM/Go/Redis server infrastructure incompatible with standalone Desktop and compact Docker hosting.
3. **Unified SQLite-Backed Durable Automation Engine (`F5`):** Fold cron & scheduled task triggers directly into `workflow_*` durable step/wait/signal machinery guarded by `F4` Policy-as-Code and `F6` Circuit Breakers.

## Decision

Consolidate `scheduledTasks` and `scheduling` into **`workflows`** as unified trigger adapters sharing one durable SQLite state machine.

## Rationale

- `110_Workflows.ts` already implements idempotency keys (`workflow_runs_key`), step checkpoints (`workflow_steps`), signal deduplication (`workflow_signals`), and wake waits (`workflow_waits`) cleanly in SQLite.
- Eliminates redundant scheduler ticks, duplicate webhook tables, and split user navigation.

## Trade-offs

- Requires a careful non-destructive data backfill migration moving active `scheduled_tasks` rows into unified trigger definitions (`MIGRATION_STRATEGY.md`).

## Consequences

- Unattended scheduled jobs automatically inherit `F6` token/loop circuit breakers and `F4` headless policy gating (`WaitingApproval` pause rather than blind privileged shell run).
- `scheduled_task_*` tables follow deprecated shadow lifecycle before cleanup.

## Revisit Conditions

- Revisit external distributed workflow queues only if cluster-wide multi-host task workers executing outside single-host SQLite ever become required.
