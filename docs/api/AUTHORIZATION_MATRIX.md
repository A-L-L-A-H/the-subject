# AUTHORIZATION MATRIX — The Subject (Prompt 06)

> **Enforcement Sources:** [packages/contracts/src/auth.ts](../../packages/contracts/src/auth.ts), [packages/contracts/src/clientRpcPermissions.ts](../../packages/contracts/src/clientRpcPermissions.ts), [apps/server/src/auth/RpcAuthorization.ts](../../apps/server/src/auth/RpcAuthorization.ts), and [apps/server/src/policy/governanceHttp.ts](../../apps/server/src/policy/governanceHttp.ts).

---

## 1. All 18 Scopes & Narrowing Invariant

`packages/contracts/src/auth.ts` defines 18 scopes (`17` active grantable scopes + legacy retained read-decode `review:write` granting no RPC authority):

- **Orchestration & Execution:** `orchestration:read`, `orchestration:operate`
- **Workspace & Source Control:** `filesystem:read`, `filesystem:write`, `source-control:write`
- **Terminal & Preview:** `terminal:read`, `terminal:operate`, `preview:operate`
- **Providers & Settings:** `settings:write`, `providers:manage`
- **Diagnostics & Maintenance:** `diagnostics:read`, `environment:maintain`
- **Access & Relay:** `access:read`, `access:write`, `relay:read`, `relay:write`, `relay:configure`

**Invariants:**

1. Pairing exchange intersects requested scopes with the issued grant—grants can **only narrow**, never widen.
2. `RpcAuthorization.layer` enforces scope membership on **every WebSocket RPC call** (initial handshake grants zero method authority).
3. Client UI gating (`CLIENT_GUARDED_RPC_SCOPES` + `permissionAtom`) is advisory UX only; server verification is authoritative.

---

## 2. Resource & Route Authorization Matrix

| Surface / Endpoint / RPC Group                                                                                                                               | Required Scope(s) / Credential                                                            |        Narrow Client Allowed?        |              MCP Client (`/mcp`) Allowed?               |   Guest HMAC Token Allowed?   | Automated Test Verification                                                  |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :----------------------------------: | :-----------------------------------------------------: | :---------------------------: | :--------------------------------------------------------------------------- |
| `GET /health`, `GET /.well-known/thesubject/environment`                                                                                                     | Unauthenticated                                                                           |                 Yes                  |               Yes (HTTP descriptor only)                |              Yes              | `http.test.ts`                                                               |
| `ORCHESTRATION_V2_WS_METHODS` read queries & stream subscriptions                                                                                            | `orchestration:read`                                                                      |              If granted              |               Via `/mcp` read tools only                |            **NO**             | `RpcAuthorization.ts`                                                        |
| `dispatchCommand`, `launchThread`, `forceStopThread`, `stopWorkflow`                                                                                         | `orchestration:operate` _(+ `providers:manage` if prompt triggers provider sign-out)_     |              If granted              |          Within runtime-mode ceiling on `/mcp`          |            **NO**             | `RpcAuthorization.ts`, `governanceHttp.test.ts`                              |
| `terminal:open/write/resize/close`                                                                                                                           | `terminal:operate`                                                                        |              If granted              |                         **NO**                          |            **NO**             | `RpcAuthorization.ts`                                                        |
| `workspaceApproveLayoutCommands`, `workflowsSaveDefinition`                                                                                                  | `terminal:operate` (via `CLIENT_GUARDED_RPC_SCOPES`)                                      |              If granted              | **NO** (`thesubject/no-layout-command-approval-writes`) |            **NO**             | Lint + `clientRpcPermissions.ts`                                             |
| `serverUpdateSettings`, secret references (`serverCheckSecretSource`, `secretsAnswerRequest` ref)                                                            | `settings:write` / `orchestration:operate` **+ `providers:manage`**                       |  Only if holding `providers:manage`  |                         **NO**                          |            **NO**             | `RpcAuthorization.ts:345-360`                                                |
| `serverUpdateServer`, `serverReclaimDatabaseSpace`, `serverSignalProcess`                                                                                    | `environment:maintain`                                                                    |         Rarely (admin grant)         |                         **NO**                          |            **NO**             | `RpcAuthorization.ts`                                                        |
| `GET /api/governance/audit`                                                                                                                                  | `diagnostics:read` **AND** `access:read`                                                  |         Only if holding BOTH         |                         **NO**                          |            **NO**             | **Verified in `governanceHttp.test.ts`** (`403` when missing either scope)   |
| `POST /api/governance/audit/verify`, `POST /api/governance/policy/evaluate`, `GET /api/governance/circuit-breakers/*`, `GET /api/governance/worktree-leases` | `diagnostics:read`                                                                        |    If holding `diagnostics:read`     |                         **NO**                          |            **NO**             | **Verified in `governanceHttp.test.ts`**                                     |
| `PUT /api/governance/circuit-breakers`                                                                                                                       | `settings:write`                                                                          |   Only if holding `settings:write`   |                         **NO**                          |            **NO**             | **Verified in `governanceHttp.test.ts`**                                     |
| `POST /api/governance/circuit-breakers/reset`                                                                                                                | `orchestration:operate` **+ `actorType === "user"`** (server binds `actorId = sessionId`) |          Human session only          |         **NO** (`403` for `agent` / `workflow`)         |            **NO**             | **Verified in `governanceHttp.test.ts`** (`agent` -> `403`, `user` -> `200`) |
| `POST /api/auth/pairing-token`, `revoke*`, `approveConnectDevice`, `guestShareCreate`                                                                        | `access:write` + every delegated scope                                                    | Only if holding all delegated scopes |                         **NO**                          |            **NO**             | `EnvironmentAuth.test.ts`                                                    |
| `GET /guest/*`                                                                                                                                               | Signed Share HMAC Token (no `SessionStore` session)                                       |                 N/A                  |                           N/A                           | **YES (Read & Propose only)** | `GuestShareService.test.ts`                                                  |
| `POST /webhooks/*`                                                                                                                                           | Per-task URL + optional webhook signing token                                             |                 N/A                  |                           N/A                           |              N/A              | `ScheduledTaskService` tests                                                 |

---

## 3. Repository Policy & Protected Path Overrides (`PolicyEngineV2`)

Inside an authenticated `orchestration:operate` turn, agent tool calls obey secondary boundary enforcement in [PolicyEngineV2.ts](../../apps/server/src/policy/PolicyEngineV2.ts):

1. **Protected Path Guard (Tier 0 — Always `deny`):** Blocks shell/filesystem tools referencing `${stateDir}/audit` or `.subject/userdata`.
2. **ManagedPolicy (Tier 1 — Machine Admin):** Hard denials (`worktreeLayoutCommands: false`) override repo rules.
3. **Repo `.thesubject/policy.json` (Tier 2 — Safe Fallback):** Unparseable config fails safe to `escalate` (never silently allows).
