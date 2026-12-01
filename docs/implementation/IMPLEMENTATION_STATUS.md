# Implementation Status — Prompt 07

Date: 2026-12-02  
Branch: `main`

## 1. Executive Summary

Prompt 07 connects the Wave 1 (P0) backend governance runtime delivered in Prompt 06 (`9c8d2e05`) to the cross-surface client layer and the Zine Riot web UI, while resolving the live boot dependency gap in `apps/server/src/server.ts`.

### Delivered Scope (Wave 1 P0)

- Fixed live server composition by providing `SqlitePersistence.layerConfig` to the governance Effect layers in [`apps/server/src/server.ts`](../../apps/server/src/server.ts).
- Implemented shared, schema-validated HTTP client methods in [`packages/client-runtime/src/governance.ts`](../../packages/client-runtime/src/governance.ts) and exported `./governance` in [`packages/client-runtime/package.json`](../../packages/client-runtime/package.json).
- Built the UI presentation and pure logic module in [`GovernanceControlPanel.tsx`](../../apps/web/src/components/settings/GovernanceControlPanel.tsx) and [`GovernanceControlPanel.logic.ts`](../../apps/web/src/components/settings/GovernanceControlPanel.logic.ts) using `@thesubject/design-ui` primitives.
- Mounted the panel inside `/settings/diagnostics` via [`DiagnosticsSettings.tsx`](../../apps/web/src/components/settings/DiagnosticsSettings.tsx) and registered search terms in [`settingsSearch.ts`](../../apps/web/src/components/settings/settingsSearch.ts).

### Planned Scope Not Implemented Here

- Wave 2–4 capabilities from Prompt 04 (`F2`, `F3`, `F5`, `F7`, `F8`, `F9`, `F10`) remain out of scope for Prompt 07 and are itemized in [`UNFINISHED_WORK.md`](./UNFINISHED_WORK.md).

## 2. Verified Checks (Observed Locally)

| Check                                                                     | Outcome | Observed Result                                                                                |
| ------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| Live server boot + HTTP smoke test (`task-8981`)                          | Passed  | `READY=True BOOT_SEC=7.31`, `ENV_STATUS=200`, `GOV_UNAUTH_STATUS=401`                          |
| Targeted Vitest suite (11 files, `task-9167`)                             | Passed  | `11 passed (11)` files, `1591 passed (1591)` tests (including `reactCompilerCoverage.test.ts`) |
| `vp fmt --write` & `vp lint` (changed files)                              | Passed  | Format clean (`164ms`), lint `0 warnings and 0 errors`                                         |
| Brand & auth guardrails (`check-brand-auth.cjs`)                          | Passed  | Exit 0; `check-brand-auth.test.cjs`: `2 pass, 0 fail`                                          |
| Dead files check (`bun run knip:check:files`)                             | Passed  | Exit 0                                                                                         |
| Typecheck (`design-tokens`, `design-ui`, `intelligence`, `shared`, `web`) | Passed  | Exit 0                                                                                         |
| Production bundle (`vp run --filter thesubject build`)                    | Passed  | `vp run: 2/2 successful` (`apps/web` + `apps/server`)                                          |
