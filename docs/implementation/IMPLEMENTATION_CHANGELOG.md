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

## Milestone 1 — Relay DPoP, Native Mobile UI, and i18n Closure

- Modified [`packages/contracts/src/environmentHttp.ts`](../../packages/contracts/src/environmentHttp.ts) — Added `"human_reset_required"` forbidden reason, governance view/payload schemas, and `EnvironmentGovernanceHttpApi` (`HttpApiGroup.make("governance")`) registered on `EnvironmentHttpApi`.
- Modified [`apps/server/src/policy/governanceHttp.ts`](../../apps/server/src/policy/governanceHttp.ts), [`apps/server/src/policy/governanceHttp.test.ts`](../../apps/server/src/policy/governanceHttp.test.ts), and [`apps/server/src/server.ts`](../../apps/server/src/server.ts) — Migrated `/api/governance/*` handlers to `HttpApiBuilder.group(EnvironmentHttpApi, "governance", ...)`, verified `WWW-Authenticate: DPoP` on 401 and `human_reset_required` on 403, and mounted `GovernanceHttp.layer` inside `HttpApiBuilder.layer(EnvironmentHttpApi)`.
- Added [`packages/client-runtime/src/state/governance.ts`](../../packages/client-runtime/src/state/governance.ts) and modified [`packages/client-runtime/package.json`](../../packages/client-runtime/package.json) — Added Effect-backed governance client using `executeAuthenticatedEnvironmentHttpRequest` (supporting Cookie, Bearer, and Relay DPoP auto-renewal) exported as `./state/governance`.
- Modified [`apps/web/src/components/settings/GovernanceControlPanel.tsx`](../../apps/web/src/components/settings/GovernanceControlPanel.tsx) — Switched web governance panel actions to `@thesubject/client-runtime/state/governance` via `connectionAtomRuntime` + `appAtomRegistry`, added `p-3 sm:p-4` padding inside all 4 `PaneFrame` bodies, and updated `Verify SHA-256 Chain` and `Human Reset` buttons to `variant="outline"`.
- Modified [`packages/design-ui/src/index.tsx`](../../packages/design-ui/src/index.tsx) — Added `"dark"` class, `colorScheme: "dark"`, `--ts-*` CSS var overrides, `minWidth: 0`, and `flexWrap: "wrap"` header layout on `PaneFrame` to ensure dark-surface contrast and clean `390px` wrapping.
- Added [`apps/mobile/src/features/settings/SettingsGovernanceRouteScreen.tsx`](../../apps/mobile/src/features/settings/SettingsGovernanceRouteScreen.tsx) & [`SettingsGovernanceRouteScreen.test.tsx`](../../apps/mobile/src/features/settings/SettingsGovernanceRouteScreen.test.tsx), and modified [`SettingsEnvironmentDetailRouteScreen.tsx`](../../apps/mobile/src/features/settings/SettingsEnvironmentDetailRouteScreen.tsx) & [`apps/mobile/src/Stack.tsx`](../../apps/mobile/src/Stack.tsx) — Added native mobile Governance & Isolation route, navigation wiring, and unit tests (`5 tests`).
- Modified [`packages/client-runtime/src/relay/managedRelay.test.ts`](../../packages/client-runtime/src/relay/managedRelay.test.ts) — Updated legacy `"t3-mobile"` literals to `"thesubject-mobile"`.
- Modified [`scripts/i18n-check.ts`](../../scripts/i18n-check.ts) and 33 translation files across `apps/{web,mobile,desktop}/src/i18n/translations/*.json` — Fixed Windows hoisted `gt` binary resolution and synced all 11-locale catalogs.
- Updated [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md), [`INTEGRATION_STATUS.md`](./INTEGRATION_STATUS.md), [`RESPONSIVE_VALIDATION.md`](./RESPONSIVE_VALIDATION.md), [`UNFINISHED_WORK.md`](./UNFINISHED_WORK.md), and [`IMPLEMENTATION_CHANGELOG.md`](./IMPLEMENTATION_CHANGELOG.md) with Milestone 1 verification results.
