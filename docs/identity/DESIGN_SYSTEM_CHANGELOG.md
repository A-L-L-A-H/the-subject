# Design System Changelog

## `[Unreleased — Identity Forge (Prompt 03)]`

- **packages/design-tokens (`styles.css`, `index.ts`):**
  - Implemented 4-layer CSS custom property hierarchy (`--ts-primitive-*`, `--ts-bg/fg/surface/action/status-*`, component `--ts-btn/input/panel/badge/keycap-*`, plus `--mw-*` aliases).
  - Added `@media (prefers-reduced-motion: reduce)` zero-duration override.
  - Exported typed TypeScript constants `SPACING_SCALE`, `TYPOGRAPHY_SCALE`, `BREAKPOINTS`, and `MOTION_TOKENS`.
- **packages/design-ui (`index.tsx`):**
  - Added `variant?: "framed" | "monochrome" | "compact"` to `BrandMark`.
  - Added `BrandWordmark`, `SectionStamp`, `KeycapHint`, `PaneFrame`, `EmptyZineState`, and `StatusBanner`.
  - Wired `InkPanel` and `RiotBadge` to Layer 4 component tokens.
- **docs/identity/:** Authored all 15 identity, visual, token, component, accessibility, responsive, and QA specifications.

## `da95e15c` (`2026-12-02`)

- Upgraded `RiotBadge` contrast with `--ts-primary-ink` / `--ts-accent-ink`, added `--ts-grid-line` & `--ts-label-tracking: 0.14em`, and added the diagonal registration slash to `BrandMark`.

## `9060ff4a` (`2026-12-02`)

- Generated custom **Zine Riot** slashed `TS` app icon asset pack across `assets/prod/` and `apps/web/public/` (bundled into Windows NSIS installer `The-Subject-0.1.13-x64.exe`).
