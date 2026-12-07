# ADR-008: Side-by-Side Desktop Isolation & Enforced Wire Transfer Budgets

- **Status:** Accepted (Active Invariant)
- **Date:** 2026-12-02

## Context

Running rebuilt The Subject desktop binaries alongside an active upstream `The Subject (Beta).exe` caused Electron `SingletonLock` crashes until full path/protocol isolation (`e367daeb`). Simultaneously, raw tool stdout and unpaged thread snapshots risk saturating WebSockets and spiking React/Hermes CPU (`docs/internals/16_performance-regressions.md`).

## Options Considered

1. **Share `%APPDATA%` / Default Paths:** Breaks side-by-side coexistence and risks corrupting live `~/.subject/userdata`.
2. **Full In-Band Thread Snapshots:** Simpler client sync, blows memory/CPU budgets on multi-thousand-line command output or multi-device mobile reconnects.
3. **Strict Host Isolation + Enforced Bounded Wire Budgets:** Isolate all state (`THESUBJECT_HOME`, `~/.thesubject`, `%APPDATA%\thesubject`, `thesubject://`, `\\.\pipe\thesubject-app-*`), never touch `~/.subject/userdata`, route raw stdout through `CommandOutputHub.ts` bypassing SQLite events, and gate wire contracts with `transferBudgetV2.integration.test.ts`.

## Decision

Treat **side-by-side runtime isolation** and **bounded wire transfer budgets** as non-negotiable architectural invariants across server, desktop, web, and mobile.

## Rationale

- Protects developers contributing to The Subject from within running agent/editor environments (`AGENTS.md`).
- Preserves mobile battery, Hermes heap limits, and sub-second thread switching under high streaming load.

## Trade-offs

- Schema changes affecting shell/thread sync require explicit `Required` opt-in updates and CI budget verification (`transferBudgetV2`).
- Electron main process cannot use eager top-level `require()` of unstable native addons (`01_architecture.md`).

## Consequences

- `F1`–`F9` projections follow incremental delta + on-demand fetch patterns (e.g., `audit_index` and `provenance_ledger` never embed huge raw diffs or prompt transcripts in initial shell sync).

## Revisit Conditions

- Invariant never relaxed; individual payload caps in `transferBudgetV2` may be tuned solely with A/B `report:server`, `report:client`, and `mobile:metrics` evidence.
