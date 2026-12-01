# ADR-005: Deterministic Worktree Runtime Provisioning (`F1`)

- **Status:** Proposed (P0 Priority — Prompt 04 / 05)
- **Date:** 2026-12-02

## Context

Git worktrees today only isolate checked-out source files. Parallel agent threads running `dev` servers, Vitest integration suites, or Vite previews immediately collide on `.env`, hardcoded ports (`3000`, `5173`), and dev database paths (`FEATURE_AUDIT.md`).

## Options Considered

1. **Docker Container per Worktree:** Maximum network isolation, yet requires Docker Desktop on every Windows/macOS developer machine, breaks native Xcode/Android/host CLI tools, and adds multi-second container startup overhead.
2. **Manual Port Configuration by Developer:** Low engineering effort, defeats autonomous parallel workflows (`EADDRINUSE` failures).
3. **Deterministic Host Port Blocks + `.env.local` Template Hydration + Tracked PID Manifest (`F1`):** SQLite-backed `worktree_runtime_leases` allocates contiguous 4-port blocks (`31000..49000`) verified via socket probe, hydrates ignored `.env.local`, injects `THESUBJECT_PORT_BASE` into PTY/preview, and tracks spawned PIDs for clean teardown.

## Decision

Implement **lightweight OS-native deterministic port-block & `.env.local` provisioning (`WorktreeRuntimeService`)** inside `apps/server` with explicit PID tracking.

## Rationale

- Zero Docker dependency for Desktop Windows/macOS/Linux users while keeping `docker-compose.yml` clean for headless Linux.
- Preserves direct access to installed BYOS provider CLIs, local toolchains, and native file watchers.
- Preview browser (`apps/server/src/preview`) binds automatically to each worktree's allocated `THESUBJECT_PORT_BASE`.

## Trade-offs

- Relies on repositories reading `PORT` / `VITE_PORT` / template env variables cleanly rather than hardcoding static ports inside app code.
- Requires Windows-compatible child PID tree termination and dead-lease reconciliation (`F7 Doctor`).

## Consequences

- Adds `worktree_runtime_leases` projection table in `statev2.sqlite`.
- Never writes `.env.local` unless `.gitignore` verifies ignore coverage; never touches user's root checkout `.env`.

## Revisit Conditions

- Revisit optional container/Firecracker VM sandbox adapters only if enterprise cloud execution of untrusted repositories becomes a core requirement.
