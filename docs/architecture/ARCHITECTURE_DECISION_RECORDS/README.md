# ARCHITECTURE DECISION RECORDS — The Subject

This directory records the binding architectural decisions governing **The Subject** across runtime topology, SQLite persistence, security boundaries, Prompt 04 innovations (`F1`–`F9`), and desktop/client isolation.

| ID                                                                      | Decision Title                                                         | Status        | Primary Impact                                                               |
| :---------------------------------------------------------------------- | :--------------------------------------------------------------------- | :------------ | :--------------------------------------------------------------------------- |
| [ADR-001](./ADR-001-modular-local-first-effect-monolith.md)             | Modular Local-First Effect Monolith with Child/Worker Isolation        | Accepted      | System topology, Effect services, Desktop & Docker bundling                  |
| [ADR-002](./ADR-002-sqlite-wal-workers-and-bounded-event-sourcing.md)   | SQLite WAL Workers + Transactional Outbox + Bounded Event Sourcing     | Accepted      | `persistence/Sqlite.ts`, `orchestration-v2`, startup & write latency         |
| [ADR-003](./ADR-003-local-first-argon2id-dpop-over-saas-auth.md)        | Self-Hosted Argon2id + DPoP + Scoped Sessions over SaaS Identity       | Accepted      | `auth/`, zero cloud lock-in, device pairing & revocation                     |
| [ADR-004](./ADR-004-externalized-hash-chained-audit-sink.md)            | Externalized Hash-Chained JSONL Audit Sink + Policy-as-Code (`F4`)     | Proposed (P0) | Tamper-resistant audit outside writable agent workspaces                     |
| [ADR-005](./ADR-005-deterministic-worktree-runtime-provisioning.md)     | Deterministic Ephemeral Port Blocks + `.env.local` Hydration (`F1`)    | Proposed (P0) | Parallel agent worktree isolation without Docker-per-branch bloat            |
| [ADR-006](./ADR-006-moonwitness-hybrid-intelligence-router.md)          | Persisted Moonwitness Hybrid AI Router + Hard `airgapped` Guard (`F2`) | Proposed (P1) | Local/cloud routing & zero leakage guarantees (`packages/intelligence`)      |
| [ADR-007](./ADR-007-unified-durable-automation-over-sqlite.md)          | Consolidated SQLite-Backed Durable Automation Engine (`F5`)            | Proposed (P2) | Unifying `workflows` + `scheduledTasks` + `scheduling` under `F4`/`F6`       |
| [ADR-008](./ADR-008-side-by-side-desktop-isolation-and-wire-budgets.md) | Side-by-Side Desktop Isolation & Enforced Wire Transfer Budgets        | Accepted      | Electron isolation (`THESUBJECT_HOME`, `thesubject://`) & `transferBudgetV2` |
