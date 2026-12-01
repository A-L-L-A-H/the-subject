# End-to-End Workflows — Prompt 07

All Wave 1 governance controls follow a strict schema-validated pipeline without mocked responses:

```text
React UI (GovernanceControlPanel.tsx)
  └─ Form validation & scope checks (GovernanceControlPanel.logic.ts)
       └─ Cross-surface HTTP client (@thesubject/client-runtime/governance)
            └─ HTTP Router (apps/server/src/policy/governanceHttp.ts)
                 └─ Effect Services (AuditSinkService / PolicyEngineV2 / CircuitBreakerService / WorktreeRuntimeService)
                      └─ SQLite Migration #121 + append-only JSONL audit files
```

## 1. Live Server Smoke Verification

- Executed the production server build against an isolated temporary `--base-dir` (`task-8981`):
  - Server booted with `READY=True BOOT_SEC=7.31` after wiring `SqlitePersistence.layerConfig`.
  - Unauthenticated request to `/.well-known/thesubject/environment` returned `ENV_STATUS=200`.
  - Unauthenticated request to `/api/governance/audit` returned `GOV_UNAUTH_STATUS=401`.

## 2. Verified Functional Workflows

1. **Audit Query & SHA-256 Chain Verification (`F4`)**:
   - Client checks `canReadDiagnostics && canReadAccess` before enabling `Query Audit`, and `canReadDiagnostics` for `Verify SHA-256 Chain`.
   - `fetchGovernanceAudit` validates `AuditQueryInput` via `Schema.decodeUnknownSync` (e.g., rejects `limit: 999`) before sending HTTP `GET /api/governance/audit`.
   - Server enforces `[diagnostics:read, access:read]`, queries redacted entries, and `verifyGovernanceAuditChain` validates cryptographic hash continuity across entries.
2. **Policy-as-Code Evaluation (`F4`)**:
   - Client checks non-empty `actorId` and `target`, then calls `POST /api/governance/policy/evaluate`.
   - Server evaluates protected paths, managed policy blocks, and repo rules, returning `decision`, `riskTier`, `matchedRule`, and `reason`.
3. **Circuit Breaker Policy & Human Reset (`F6`)**:
   - Client validates `maxTurns >= 1`, `maxEstimatedUsd > 0`, and `maxIdenticalFailures >= 2` to match `@thesubject/contracts`.
   - `PUT /api/governance/circuit-breakers` requires `settings:write`.
   - `POST /api/governance/circuit-breakers/reset` requires `orchestration:operate`; server derives `actorId` from the authenticated human session and rejects non-human resets with `403 human_reset_required`.
4. **Worktree Runtime Leases (`F1`)**:
   - `GET /api/governance/worktree-leases` supports filtering by `active`, `released`, or `orphaned` and renders allocated ephemeral port ranges via `formatPortRange`.

## 3. Error & Offline Recovery

- Network failures map to `GovernanceClientError` with `isOffline: true`, rendering a warning `StatusBanner` rather than crashing React state.
- `403` responses with `requiredScope` or `human_reset_required` surface explicit recovery hints without exposing server stack traces (`governanceHttp.test.ts` verifies zero stack leaks).
