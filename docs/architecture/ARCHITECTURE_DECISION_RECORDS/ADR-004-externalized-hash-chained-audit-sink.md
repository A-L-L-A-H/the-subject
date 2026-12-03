# ADR-004: Externalized Hash-Chained Audit Sink & Policy-as-Code (`F4`)

- **Status:** Proposed (P0 Priority — Prompt 04 / 05)
- **Date:** 2026-12-02

## Context

Autonomous coding agents run shell and filesystem tools inside repository workspaces. Storing audit logs inside the workspace or solely in mutable tables allows misbehaving or prompt-injected workspace commands to alter or erase execution records. Simultaneously, binary "allow-all vs prompt-everything" modes frustrate power users.

## Options Considered

1. **Workspace-local `.thesubject/audit.log`:** Trivial for an autonomous agent to truncate or overwrite.
2. **SQLite-Only Audit Table:** Resistant to casual edits, yet shares transaction lifecycle and can be rewritten if an agent escapes or runs unguarded CLI SQLite commands.
3. **Externalized Append-Only Hash-Chained JSONL (`THESUBJECT_HOME/audit/YYYY-MM.jsonl`) + Declarative `.thesubject/policy.json`:** Physical path separation blocked by `PolicyEngineV2` path guard, cryptographic `prev_sha256` -> `entry_sha256` chaining, plus indexed SQLite `audit_index` mirror for UI filtering.

## Decision

Adopt an **Externalized Hash-Chained JSONL Audit Sink (`F4`) stored strictly under `THESUBJECT_HOME/audit/`** paired with a tiered **Policy-as-Code** engine (`ManagedPolicy Hard Deny > Repo .thesubject/policy.json > Session Grant`).

## Rationale

- Ensures forensic tamper detection (`thesubject audit verify` detects 1-byte modification or line deletion).
- Separating human-approved safe rules (e.g., `vitest` / `vp test`) in `.thesubject/policy.json` from `critical` escalations keeps flow crisp without compromising least-privilege governance.
- Mandatory precondition for unattended `F5` workflows.

## Trade-offs

- Slight synchronous `fsync` overhead (`PRE_EXEC`) before `critical` tool calls (negligible vs human approval or sub-second shell startup).
- Requires log rotation chaining (`genesis_prev_hash`) across month boundaries.

## Consequences

- `PolicyEngineV2` blocks any agent write/shell command targeting `THESUBJECT_HOME/audit/` or `~/.subject/userdata`.
- `SecretCheck.ts` redaction MUST execute prior to serialization and SHA-256 hashing.

## Revisit Conditions

- Revisit adding optional remote syslog/OTLP forwarding for enterprise compliance fleets after core local sink is verified in Wave 1.
