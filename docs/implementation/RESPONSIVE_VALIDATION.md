# Responsive Validation — Prompt 07 (Milestone 1)

## 1. Responsive Structure & Design System Alignment

### Web (`apps/web`)

`GovernanceControlPanel.tsx` uses `@thesubject/design-ui` primitives (`SectionStamp`, `KeycapHint`, `PaneFrame`, `StatusBanner`, `EmptyZineState`) and standard Tailwind grid/overflow utilities inside `DiagnosticsSettings.tsx`:

- **Header Controls:** `flex flex-wrap items-center justify-between gap-2` prevents button overlap across narrow modal widths.
- **Form Grids:** Filter and policy inputs stack at single-column width on narrow screens and expand via `sm:grid-cols-2`, `sm:grid-cols-3`, and `lg:grid-cols-4`.
- **Ledger & Lease Tables:** Wrapped in `overflow-x-auto border border-border/70` so long SHA-256 hashes, `redactedTarget`, and `envHash` columns scroll horizontally without breaking parent container layout.
- **Scale & Lint Guardrails:** `vp lint` verified zero `shadcn/no-restyle`, zero `shadcn/no-arbitrary-values` (using `text-2xs` token), zero `thesubject/no-unreasoned-state-sync`, and React Compiler compilation passed (`apps/web/src/reactCompilerCoverage.test.ts`: `1535` checks).

### Native Mobile (`apps/mobile`)

`SettingsGovernanceRouteScreen.tsx` follows mobile layout conventions using `SettingsScreen`, `SettingsSection`, `ScreenScrollView`, `ListActionRow`, `Chip`, `Notice`, `ErrorBanner`, `EmptyState`, `AppTextInput`, `useEnvironmentScope`, and `usePreparedConnection`:

- **Scope & Connection Gating:** Disconnected state renders `EmptyState`, while `diagnostics:read`, `access:read`, `settings:write`, and `orchestration:operate` scopes gate interactive controls cleanly.
- **React Compiler & Unit Coverage:** `apps/mobile/src/reactCompilerCoverage.test.ts` (`1202` checks, including `compiles src/features/settings/SettingsGovernanceRouteScreen.tsx`) and `SettingsGovernanceRouteScreen.test.tsx` (`5` tests) both passed after Milestone 1 edits.

## 2. Verification Status & Honest Caveats

- **Verified in Live Browser (`test-subject-app`, Microsoft Edge 158):** Interactive Desktop (`1440x900`) and Mobile (`390x844`) walkthrough of `/settings/diagnostics` (`#governance-control`) against an isolated local server passed with 0px horizontal overflow (`scrollWidth === clientWidth` on both viewports), `pageErrors: []`, and `9/9` live `/api/governance/*` HTTP `200` responses (`audit/verify`, `policy/evaluate`, `audit`, `circuit-breakers` GET/PUT/RESET, `worktree-leases` GET). Visual QA caught and resolved dark-surface label/input contrast (`PaneFrame` `"dark"` class + `--ts-*` CSS vars in `packages/design-ui/src/index.tsx`), `390px` header wrapping (`flexWrap: "wrap"` + `minWidth: 0`), `p-3 sm:p-4` pane padding, and `variant="outline"` contrast on `Verify SHA-256 Chain` and `Human Reset` (`GovernanceControlPanel.tsx`).
- **Verified Automatically:** Vite + server production build (`thesubject build`), `effect-tsgo` typecheck (`@thesubject/design-ui`, `@thesubject/contracts`, `@thesubject/client-runtime`, `@thesubject/web`), `vp lint` (`0` warnings/errors), web + mobile React Compiler coverage (`1535` + `1202` checks), `packages/design-ui` tests (`2` tests), `SettingsGovernanceRouteScreen.test.tsx` (`5` tests), and `GovernanceControlPanel.logic.test.ts` (`6` tests).
- **Native Mobile Visual Caveat:** Native iOS/Android Expo simulator walkthrough (`test-subject-mobile`) was not run; native mobile coverage rests on unit tests, React Compiler Metro compilation (`1202` checks), and `11`-locale i18n catalog verification.
