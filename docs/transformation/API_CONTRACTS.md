# API, RPC & Data Contracts Specification

> **Contract Package:** [packages/contracts/src/](../../packages/contracts/src/) (84+ Effect/Schema definitions)  
> **Intelligence Contracts:** [packages/intelligence/src/index.ts](../../packages/intelligence/src/index.ts)  
> **Architecture Docs:** [MIGRATION_CONTRACTS.md](../architecture/MIGRATION_CONTRACTS.md)

## 1. Transport & Authentication Surface

| Interface            | Endpoint / Channel                                                     | Contract & Security Rule                                                                                                         |
| -------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Health & Readiness   | `GET /health`                                                          | Returns `200 OK` once SQLite migrations & Effect runtime finish booting (returns `503` during migration startup)                 |
| Local Authentication | `/api/auth/*` (`sessionStore.ts`)                                      | Local password accounts hashed via `Bun.password` (`argon2id`) with `scrypt` verification fallback + HMAC signed session cookies |
| Guarded RPC & WS     | `/ws` (`rpc.ts`, `clientRpcPermissions.ts`)                            | Protected mutations declared in `CLIENT_GUARDED_RPC_SCOPES`; server enforces authorization independently of client UI gates      |
| Desktop CORS         | `httpCors.ts`                                                          | Permits `thesubject://app`, `thesubject-dev://app` (plus legacy `t3code://app` transition entries)                               |
| Deep-Link Protocol   | `thesubject://` (`promptLinks.ts`, `remote.ts`, `codexAuthHandoff.ts`) | Handles `thesubject://new`, `thesubject://threads/...`, `thesubject://pair?pairingUrl=...`, `thesubject://auth/codex`            |

---

## 2. Core Domain & Event Contracts (`@thesubject/contracts`)

- **Orchestration & Commands:** `orchestrationV2.ts`, `orchestrationDispatch.ts`, `orchestrationProject.ts`, `checkpointDiff.ts`, `review.ts`.
- **Provider Abstraction:** `provider.ts`, `providerInstance.ts`, `providerPolicy.ts`, `providerRuntime.ts`, `providerSetup.ts`, `acpRegistry.ts`, `providerUsageLimits.ts`.
- **Workspace & Tools:** `project.ts`, `git.ts`, `vcs.ts`, `terminal.ts`, `preview.ts`, `previewAutomation.ts`, `device.ts`, `mcpApps.ts`, `workflow.ts`, `scheduledTask.ts`.
- **Remote & Multi-Environment:** `environment.ts`, `environmentHttp.ts`, `peerLink.ts`, `remoteAccess.ts`, `guestShare.ts`, `guestStream.ts`.

---

## 3. Intelligence & Provenance Contracts (`@thesubject/intelligence`)

Reserved purely as typed interfaces (zero external runtime coupling) ready for `mw-moonwitness`:

- `LocalAiRuntimeContract` (`id`, `provider`, `modelId`, `endpointUrl`, `supportsStreaming`, `contextWindow`)
- `AiRoutingPolicy` & `AiRoutingDecision` (`"local" | "remote" | "hybrid"` locality selection)
- `KnowledgeRecord`, `CorpusDocumentRef`, and `ProvenanceRef` (`sourceId`, `uri`, `locator`, `capturedAtIso`)
