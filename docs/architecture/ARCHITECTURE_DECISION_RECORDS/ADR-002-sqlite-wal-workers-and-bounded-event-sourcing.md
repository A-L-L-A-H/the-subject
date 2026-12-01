# ADR-002: SQLite WAL Workers, Transactional Outbox & Bounded Event Sourcing

- **Status:** Accepted (Active Core Architecture)
- **Date:** 2026-12-02

## Context

Coding-agent turns produce bursty events, checkpoints, and diffs while Web, Desktop, and Mobile clients stay connected over WebSockets. Installing external databases (PostgreSQL) breaks zero-dependency Desktop and single-container installs.

## Options Considered

1. **External PostgreSQL + Separate Queue:** Strong concurrency, unacceptable local installation friction for end users.
2. **SQLite In-Process Sync:** Simple, but synchronous disk flushes during checkpoints/migrations stall the Bun/Node event loop and freeze streaming sockets.
3. **Pure Unbounded Event Sourcing (Replay from Event #1):** Rebuilding state from full history slows cold boots linearly over months of coding turns.
4. **SQLite WAL Off-Thread Workers + Atomic Outbox + Bounded Replay Projections:** `@thesubject/shared/nodeSqliteClient` (`readerWorker: true`, `writerWorker: true`), WAL + `NORMAL` sync, atomic `EventSink` committing events + projections + `orchestration_v2_effect_outbox`, with persisted projections as source of truth.

## Decision

Standardize on **SQLite WAL with off-thread reader/writer workers (`Sqlite.ts`), transactional outbox (`EventSink.ts` -> `EffectWorker.ts`), and bounded event retention** (`DatabaseMaintenance.ts`).

## Rationale

- Protects the WebSocket event loop even on slow/contended workstation disks (`Sqlite.ts:113-115`).
- `Orchestrator.ts` stays 100% pure (zero I/O), while `EventSink.ts` guarantees atomic commitment of domain intent and follow-up effect scheduling (`01_architecture.md`).
- Raw high-volume PTY stdout bypasses the database via `CommandOutputHub.ts`, avoiding write amplification.

## Trade-offs

- SQLite remains single-writer (`busy_timeout=5000`); sustained heavy secondary indexing (e.g., `F9` full-repo FTS5 corpus) can contend if colocated recklessly.
- Persisted projections are authoritative after pruning old events (`DatabaseMaintenance.compact`), meaning projection schema migrations must carefully preserve existing state.

## Consequences

- `ServerOwnership.holdServerOwnershipLock` prevents CLI commands from running schema migrations while a live server owns `statev2.sqlite`.
- Large optional indexes (`F9` `knowledge.sqlite`) isolate into a sibling database file when enabled.

## Revisit Conditions

- Revisit splitting high-write telemetry into a separate SQLite file if `statev2.sqlite-wal` regularly approaches the `128 MiB` `journal_size_limit` under multi-worktree load tests.
