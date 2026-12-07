# Unfinished Work & Known Pre-Existing Observations — Prompt 07 & Waves 2–3

## 1. Deferred Transformation Waves (Prompt 04 Roadmap)

- **Wave 4 Feature (`F10`):** Remaining Wave 4 capability outside Wave 1–3 deliverables.

## 2. Verification Gaps

- **Native Mobile Simulator Walkthrough (`test-subject-mobile`):** Web Desktop (`1440x900`) and Mobile (`390x844`) browser QA, production builds, unit/server tests, and React Compiler Metro compilation (`1202` checks) are verified; an interactive native iOS/Android simulator pass on `SettingsGovernanceRouteScreen` remains optional for native mobile QA.
- **Playwright Browser Component Test (`SettingsSidebarNav.composition.browser.test.tsx`):** Updated for the 7-hub headings, but execution on this host requires installing Playwright's `chromium_headless_shell-1248` binary; hub structure, search coverage (`settingsSearch.test.ts`), typecheck, and React Compiler compilation (`1535` checks) are verified.

## 3. Pre-Existing Repository Issues Observed (Outside Current Scope)

- `bun x vp run --filter thesubject typecheck` reports pre-existing errors in untouched `apps/server` files (e.g. `TS377049` `deterministicKeys` across legacy `t3/` keys, `SubjectAccountRepository.ts`, `PolicyEngineV2.ts`, `localAuth.test.ts`, `publicConfig.ts`, `secretProviderDefinitions.test.ts`, `builtInDrivers.ts`), with 0 errors in Milestone 1/2/3/4 touched server files.
- `bun x vp run --filter @thesubject/mobile typecheck` reports 15 pre-existing errors in untouched files (`managedRelayTokenStore.ts`, `AppearancePreferencesProvider.tsx`, `ThemeAppearanceSection.tsx`, `showcaseEnvironmentRows.ts`, `thread-work-log.tsx`), with 0 errors in Milestone 1 touched mobile files.

### Resolved in Milestone 4 (Wave 4 P2)

- **Track F8 — Scoped Ephemeral Review Links:** Delivered in `packages/contracts/src/reviewLinks.ts`, migration `125_EphemeralReviewLinks.ts`, and `apps/server/src/guest/EphemeralReviewLinkService.ts` (time-scoped guest review tokens, single-use HMAC verification, revocation by project owner, `< 5ms` lookup, 5/5 tests).
- **Track F9 — Local FTS5 Knowledge Index:** Delivered in `packages/contracts/src/knowledgeIndex.ts`, migration `124_KnowledgeIndexFts5.ts`, and `apps/server/src/knowledge/LocalKnowledgeIndexService.ts` (incremental upserts `< 20ms`, FTS5 ranking, project isolation, provenance grounding, injection-safe parsing, 9/9 tests).

### Resolved in Milestone 3 (Wave 3 P2)

- **Track F3 — Git-native Provenance Ledger:** Delivered in `packages/contracts/src/provenance.ts`, migration `122_ProvenanceLineage.ts`, and `apps/server/src/provenance/ProvenanceLedgerService.ts` (append-only lineage, `< 50ms` lookups, 4/4 tests).
- **Track F5 — Unified Durable Automation Engine:** Delivered in `packages/contracts/src/automation.ts`, migration `123_DurableAutomation.ts`, and `apps/server/src/workflows/UnifiedAutomationService.ts` (idempotent crash-recovery dedup, policy/breaker gating, airgapped routing, 5/5 tests).

### Resolved in Milestone 2 (Wave 2 P1)

- **Track C1 — Settings 7-Hub IA Consolidation:** Consolidated `ALL_SETTINGS_NAV_GROUPS` in `settingsSearch.ts` + `SettingsSidebarNav.tsx` and synced all 11 `apps/web` i18n catalogs.
- **Track C2 — F7 Guided Doctor & Safe Auto-Heal:** Added `apps/server/src/doctor/DoctorChecks.ts` and `--dry-run` / `--heal` support in `apps/server/src/cli/doctor.ts`.
- **Track C3 — F2 Moonwitness Hybrid Intelligence Router:** Implemented local-first, fail-closed `airgapped` routing and JSON snapshot persistence in `packages/intelligence`.
- **Track C4 — Legacy Dead-Export Pruning:** Pruned unused exports across 13 legacy files, deleted dead `packages/shared/src/branding.ts`, and removed its obsolete entry from `knip.jsonc`.

### Resolved in Milestone 1

- **Track A1 — Live Browser & Responsive QA:** Verified Desktop (`1440x900`) and Mobile (`390x844`) on `/settings/diagnostics` (`#governance-control`) in Microsoft Edge 158 (`0px` overflow, `9/9` HTTP `200`, `PaneFrame` dark-token contrast + `flexWrap` + `p-3 sm:p-4` + `variant="outline"` fixes).
- **Track A2 — Relay Automatic DPoP Proof Renewal:** Integrated via `EnvironmentGovernanceHttpApi` (`packages/contracts/src/environmentHttp.ts`) and `@thesubject/client-runtime/state/governance`.
- **Track A3 — Native Mobile UI Surface:** Delivered in `apps/mobile/src/features/settings/SettingsGovernanceRouteScreen.tsx` + `Stack.tsx`.
- **Track B1 — `managedRelay.test.ts` Typecheck:** Updated `"thesubject-mobile"` literals to `"thesubject-mobile"` (`@thesubject/client-runtime typecheck` exits 0).
- **Track B2 — i18n Resolution & Catalog Drift:** Fixed Windows hoisted `gt` resolution in `scripts/i18n-check.ts` and synced 11-locale catalogs across `apps/web`, `apps/mobile`, and `apps/desktop` (`vp run i18n:check` exits 0).
