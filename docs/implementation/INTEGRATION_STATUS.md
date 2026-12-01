# Integration Status — Prompt 07

## 1. Connection & Auth Surface Matrix

| Connection Mode                              | HTTP Transport Support                                   | Status                            | Notes                                                                                                                                                                                    |
| -------------------------------------------- | -------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loopback Browser (`httpAuthorization: null`) | `credentials: "include"` session cookie                  | **Integrated**                    | Verified in `governance.test.ts` and live smoke test.                                                                                                                                    |
| Direct Bearer (`Bearer <token>`)             | `authorization: Bearer ...` header                       | **Integrated**                    | Tested in `governance.test.ts` and `governanceHttp.test.ts`.                                                                                                                             |
| Relay / Pair DPoP (`_tag: "Dpop"`)           | `authorization: DPoP ...` + optional `dpop` proof header | **Partial (Static Proof Header)** | `buildGovernanceRequestInit` attaches `DPoP` header and `options.dpopProof`; automatic proof rotation via `EnvironmentHttpApi` / `RemoteEnvironmentAuthorization` is tracked for Wave 2. |

## 2. Client Surfaces

| Surface                                           | Status                       | Integration Point                                                                                                                   |
| ------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Web (`apps/web`)                                  | **Integrated**               | Rendered under `/settings/diagnostics` in `DiagnosticsSettings.tsx` (`#governance-control`), indexed in `settingsSearch.ts`.        |
| Desktop (`apps/desktop`)                          | **Inherited via Web Bundle** | Electron loads the built `apps/web` bundle and talks to the embedded `thesubject` server.                                           |
| Shared Client Runtime (`packages/client-runtime`) | **Integrated**               | New subpath export `@thesubject/client-runtime/governance`.                                                                         |
| Mobile (`apps/mobile`)                            | **Shared Client Only**       | `@thesubject/client-runtime/governance` is platform-agnostic (`fetch`), but native React Native UI screens have not yet been added. |
