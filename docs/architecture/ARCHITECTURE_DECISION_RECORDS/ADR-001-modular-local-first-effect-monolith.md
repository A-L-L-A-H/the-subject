# ADR-001: Modular Local-First Effect Monolith with Child/Worker Isolation

- **Status:** Accepted (Active Core Architecture)
- **Date:** 2026-12-02

## Context

The Subject supervises coding agents operating directly on a developer's local files, Git repositories, PTY terminals, and local dev servers across Windows Desktop (`apps/desktop`), headless Linux/Docker containers (`Dockerfile`), and Web/Mobile remote clients (`apps/web`, `apps/mobile`).

## Options Considered

1. **Microservices (separate Auth, Git, Orchestrator, Scheduler containers):** Heavy operational burden, impossible 1-click Electron `.exe` installation, high IPC/serialization overhead.
2. **Serverless Cloud Backend:** Violates offline-first usage, introduces latency for local shell/git commands, and requires cloud credential delegation.
3. **Unstructured Single-Process Node Server:** Easy to bundle, but blocking native calls, SQLite writes, or Electron main-process native imports freeze UI interaction.
4. **Modular Local-First Effect Monolith + Child/Worker Isolation:** Strict Effect module boundaries (`Context.Service`, `Layer`), SQLite `readerWorker`/`writerWorker`, isolated OS child processes for provider CLIs/PTYs, and zero native modules on Electron main startup.

## Decision

Adopt a **Modular Local-First Effect Monolith with Child/Worker Isolation** implemented in `apps/server` and typed across `packages/contracts`.

## Rationale

- Matches solo/maintainer workstation reality: 1 process (`bun /app/apps/server/dist/bin.mjs` or Electron bundled server) boots in `4.28s`.
- Effect dependency injection keeps 45 server domains decoupled without network hops.
- Child process boundaries contain crashes in provider CLIs, shells, or Electron accessibility/capture helpers.

## Trade-offs

- Modules share one OS memory space in the control-plane server (mitigated by `HeapAttribution.ts` & `EventLoopMonitor.ts`).
- Horizontal scaling requires running independent environment instances linked via `peer` / Tailscale rather than stateless horizontal pods.

## Consequences

- Every feature must remain an Effect service (`Effect.fn("Service.op")`) with domain boundaries enforced via lint rules and `packages/contracts`.
- `apps/server` stays bundleable for both Electron Desktop and single-container Docker deployments.

## Revisit Conditions

- Revisit only if multi-tenant hosted cloud SaaS becomes an explicit product goal (currently an explicit non-goal).
