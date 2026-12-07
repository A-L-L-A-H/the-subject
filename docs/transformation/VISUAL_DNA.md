# Visual DNA Forensic Analysis

> **Source Audit Files:** [packages/design-tokens/src/index.ts](../../packages/design-tokens/src/index.ts), [packages/design-tokens/src/styles.css](../../packages/design-tokens/src/styles.css), [packages/design-ui/src/index.tsx](../../packages/design-ui/src/index.tsx), [assets/prod/](../../assets/prod/), [apps/web/src/branding/](../../apps/web/src/branding/)

## 1. Existing DNA (Observed Baseline)

- **Token Infrastructure:** `--ts-*` custom properties (with `--mw-*` compatibility aliases) cleanly defining `paper`, `paper-raised`, `ink`, `ink-muted`, `primary`, `primary-ink`, `accent`, `accent-ink`, `cyan`, `grid-line`, `shadow-ink`, and `label-tracking`.
- **Presets Implemented:** 4 selectable DNA modes in `GENRE_DNA_PRESETS`: `tactical-hud` (dark default), `zine-riot` (light default), `shonen-anime`, and `cozy-story`.
- **Motion System:** `MotionProfile` (`"none" | "subtle" | "full"`) defaulting to `"subtle"` (`140ms cubic-bezier(0.22, 1, 0.36, 1)`).
- **App Icon & Favicon Pack:** Newly generated Zine Riot brutalist slashed `TS` monogram in `assets/prod/` and `apps/web/public/`.

## 2. Strong DNA (Preserve & Amplify)

1. **Zero Idle GPU Animation Discipline:** Enforced via review & lint rules; keeps battery/thermal profile lean even with 5+ concurrent agent threads.
2. **Dual-Polarity Signature (`tactical-hud` Dark / `zine-riot` Warm Cream Light):** Gives night-owl cockpit clarity AND print-zine editorial punch without muddy gray themes.
3. **Hard Offset Ink Shadows (`4px 4px 0 0`) & 2px Borders:** Instant tactile weight in `InkPanel` and `RiotBadge`.
4. **Slashed `TS` Monogram:** Unifies Desktop `.exe`, Windows taskbar, Web favicon, and React `BrandMark`.

## 3. Generic DNA (Eliminate Progressively)

1. **Legacy `apps/web/src/components/` Surface Defaults:** Many secondary dialogs, settings subpages, and empty states still render neutral generic spacing/radius from unmodified base components rather than Zine Riot borders and typographic contrast.
2. **Low-Distinction Status Indicators:** Plain text labels where high-tracking uppercase mono `RiotBadge` tags should separate permission states (`Supervised`, `Auto`, `Full Access`) from conversation prose.

## 4. Broken DNA (Already Fixed vs. Remaining)

- **Fixed in `da95e15c`:** `RiotBadge` previously set `color: var(--ts-paper)` on light `--ts-primary` (`#ffe031` yellow background + `#f5efdf` cream text = illegible contrast). Now fixed with `--ts-primary-ink: #0a0a0c` and `--ts-accent-ink: #fff9eb`.
- **Remaining:**
  - `assets/prod/thesubject-black-*` filenames still use legacy `thesubject-black` naming despite containing Zine Riot art (mapped in [brand-assets.ts](../../scripts/lib/brand-assets.ts)).
  - `assets/dev/` and `assets/nightly/` still hold blueprint/T3 source icons (`scripts/export-brand-icons.ts`).
  - macOS `.icns` and Linux icon variants should be regenerated from the Zine Riot master PNG in CI/build workflows for full cross-OS parity.

## 5. Missing DNA (To Define in This Blueprint)

1. **Formal Iconography Rules:** Unified stroke weight (`2px` / `2.5px` on 24/32 grids), angular terminal cuts, and rules distinguishing custom brand glyphs from operational Lucide icons.
2. **Empty, Loading & Error Illustration Grammar:** Print-editorial registration marks, brutalist ASCII/SVG stamps, and crisp actionable recovery states across routes instead of blank boxes.
3. **Dense-Work vs. Editorial Framing Boundary:** Exact rules for where print personality expresses itself (headers, badges, welcome onboarding, empty states, frames) vs. where absolute visual calm rules (code diffs, terminal output, active streaming messages).

## 6. New Creative Opportunities

- **Hairline Cockpit Grid (`--ts-grid-line`):** Expose subtle 1px architectural divider seams between sidebar, timeline, diff inspector, and terminal so panes feel engineered together.
- **Zine Chapter Stamps on Onboarding & Empty Workspaces:** Use numbered editorial stamps (`01 // ENVIRONMENT`, `02 // PROVIDERS`, `03 // WORKTREE`) in the Welcome & Setup flows without slowing down repeat power users.
- **`mw-design` Integration Seam:** Reserve `--ts-*` / `--mw-*` tokens cleanly so incoming `mw-design` components inherit polarity and contrast automatically.
