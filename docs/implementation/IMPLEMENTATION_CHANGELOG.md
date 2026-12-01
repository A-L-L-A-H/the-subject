# Implementation Changelog — Prompt 07

## Backend

- Modified [`apps/server/src/server.ts`](../../apps/server/src/server.ts) — Added `Layer.provide(SqlitePersistence.layerConfig)` to the governance runtime services layer so `SqlClient` is provided during live server startup.

## Shared Client Runtime (`@thesubject/client-runtime`)

- Added [`packages/client-runtime/src/governance.ts`](../../packages/client-runtime/src/governance.ts) — Typed HTTP governance client with `@thesubject/contracts` schema validation, `GovernanceClientError` (`Schema.TaggedError` + `isGovernanceClientError`), cookie/Bearer/DPoP header builder, and offline error mapping.
- Added [`packages/client-runtime/src/governance.test.ts`](../../packages/client-runtime/src/governance.test.ts) — Unit tests covering auth headers, client-side validation rejections, happy paths, `403`, and offline errors (`3 tests`).
- Modified [`packages/client-runtime/package.json`](../../packages/client-runtime/package.json) — Exported `./governance` subpath.

## Web Frontend (`apps/web`)

- Added [`apps/web/src/components/settings/GovernanceControlPanel.logic.ts`](../../apps/web/src/components/settings/GovernanceControlPanel.logic.ts) — Pure permission scoping (`resolveGovernancePermissions`), contract-aligned form validators, localized `msg()` error banner mapping, and port/tone formatters.
- Added [`apps/web/src/components/settings/GovernanceControlPanel.logic.test.ts`](../../apps/web/src/components/settings/GovernanceControlPanel.logic.test.ts) — Unit tests (`6 tests`).
- Added [`apps/web/src/components/settings/GovernanceControlPanel.tsx`](../../apps/web/src/components/settings/GovernanceControlPanel.tsx) — Interactive Wave 1 governance control panel using `@thesubject/design-ui` primitives and React Compiler-safe action helper (`runGovernanceAction`).
- Modified [`apps/web/src/components/settings/DiagnosticsSettings.tsx`](../../apps/web/src/components/settings/DiagnosticsSettings.tsx) — Mounted `<GovernanceControlPanel environmentId={environmentId} />` under `#governance-control` (`SettingsSection`).
- Modified [`apps/web/src/components/settings/settingsSearch.ts`](../../apps/web/src/components/settings/settingsSearch.ts) — Added `governance-control` search entry targeting `/settings/diagnostics`.

## Documentation (`docs/implementation/`)

- Added 9 Prompt 07 implementation & verification documents under `docs/implementation/`.
