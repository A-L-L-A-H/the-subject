# Unfinished Work & Known Pre-Existing Observations — Prompt 07 (Milestone 1)

## 1. Deferred Transformation Waves (Prompt 04 Roadmap)

- **Wave 2–4 Features (`F2`, `F3`, `F5`, `F7`, `F8`, `F9`, `F10`):** Intentionally excluded from Wave 1 P0 delivery (`GovernanceControlPanel` and `SettingsGovernanceRouteScreen` only wire `F1`, `F4`, and `F6`).

## 2. Verification Gaps

- **Native Mobile Simulator Walkthrough (`test-subject-mobile`):** Web Desktop (`1440x900`) and Mobile (`390x844`) browser QA, production builds, unit/server tests, and React Compiler Metro compilation (`1202` checks) are verified; an interactive native iOS/Android simulator pass on `SettingsGovernanceRouteScreen` remains optional for native mobile QA.

## 3. Pre-Existing Repository Issues Observed (Outside Prompt 07 Scope)

- `bun x vp run --filter thesubject typecheck` reports pre-existing errors in untouched `apps/server` files (e.g. `TS377049` `deterministicKeys` across legacy `t3/` keys, `SubjectAccountRepository.ts`, `PolicyEngineV2.ts`, `localAuth.test.ts`, `publicConfig.ts`, `secretProviderDefinitions.test.ts`, `builtInDrivers.ts`), with 0 errors in Milestone 1 touched files (`governanceHttp.ts`, `governanceHttp.test.ts`, `server.ts`).
- `bun x vp run --filter @thesubject/mobile typecheck` reports 15 pre-existing errors in untouched files (`managedRelayTokenStore.ts`, `AppearancePreferencesProvider.tsx`, `ThemeAppearanceSection.tsx`, `showcaseEnvironmentRows.ts`, `thread-work-log.tsx`), with 0 errors in Milestone 1 touched mobile files (`Stack.tsx`, `SettingsEnvironmentDetailRouteScreen.tsx`, `SettingsGovernanceRouteScreen.tsx`, `SettingsGovernanceRouteScreen.test.tsx`).

### Resolved in Milestone 1

- **Track A1 — Live Browser & Responsive QA:** Verified Desktop (`1440x900`) and Mobile (`390x844`) on `/settings/diagnostics` (`#governance-control`) in Microsoft Edge 158 (`0px` overflow, `9/9` HTTP `200`, `PaneFrame` dark-token contrast + `flexWrap` + `p-3 sm:p-4` + `variant="outline"` fixes).
- **Track A2 — Relay Automatic DPoP Proof Renewal:** Integrated via `EnvironmentGovernanceHttpApi` (`packages/contracts/src/environmentHttp.ts`) and `@thesubject/client-runtime/state/governance`.
- **Track A3 — Native Mobile UI Surface:** Delivered in `apps/mobile/src/features/settings/SettingsGovernanceRouteScreen.tsx` + `Stack.tsx`.
- **Track B1 — `managedRelay.test.ts` Typecheck:** Updated `"t3-mobile"` literals to `"thesubject-mobile"` (`@thesubject/client-runtime typecheck` exits 0).
- **Track B2 — i18n Resolution & Catalog Drift:** Fixed Windows hoisted `gt` resolution in `scripts/i18n-check.ts` and synced 11-locale catalogs across `apps/web`, `apps/mobile`, and `apps/desktop` (`vp run i18n:check` exits 0).
