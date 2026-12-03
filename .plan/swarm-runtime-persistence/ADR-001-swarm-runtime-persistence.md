# ADR-001 - Durable Swarm Runtime Persistence

- **Plan ID:** `swarm-runtime-persistence`

## Summary

Persist durable Swarm worker assignments, prosecutor review verdicts, and GitHygieneGuard scope violations in SQLite via Effect services so SwarmService, OrchestratorMcpService, and Web/Mobile UIs render truthful runtime state without synthetic fallbacks.
