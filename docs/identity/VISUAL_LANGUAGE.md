# Original Visual Language

> **Code Implementation:** [packages/design-tokens/src/styles.css](../../packages/design-tokens/src/styles.css) · [packages/design-ui/src/index.tsx](../../packages/design-ui/src/index.tsx)

## 1. Geometry & Form

- **Structural Borders:** Primary containers use solid `2px` (`--ts-border-width`) ink borders (`--ts-ink`); internal panes use exposed `1px` hairline divisions (`--ts-grid-line`).
- **Corner Treatment:** Crisp mechanical corners (`--ts-radius: 2px` in `zine-riot` and `tactical-hud`; `0px` sharp cut in `shonen-anime`; `6px` softened exception only in `cozy-story`). Never `16px–24px` bubble cards.
- **Shadows & Lighting Philosophy:** Flat directional ink offset (`--ts-shadow-ink: 4px 4px 0 0 #0a0a0c`), zero soft Gaussian blur or ambient drop-glow. Lighting comes from paper vs. raised paper contrast (`#f5efdf` -> `#fff9eb` or `#09090b` -> `#121216`).

## 2. Composition & Spatial Hierarchy

- **Editorial Framing:** Major views announce themselves via numbered monospace stamps (`SectionStamp`: `01 // ENVIRONMENT`, `02 // WORKTREE`) linked to a hairline rule stretching across the container.
- **Cockpit Allocation:** Left rail (projects/threads) + dominant center timeline + docked inspector (turn diff / files / browser / terminal) separated by structural hairline rules rather than floating card islands.

## 3. Texture & Materiality

- **Print Ink Contrast:** Avoid fake 3D depth. Relies on opaque matte surface layers, tactile uppercase keycaps (`KeycapHint`), and thick left-border accents (`6px solid var(--ts-status-*)`) on `StatusBanner`.

## 4. Visual Signatures

1. **The Registration Slash:** Diagonal cut bisecting the `TS` monogram in `BrandMark` and the desktop icon pack.
2. **Uppercase High-Tracking Metadata:** `0.14em` tracking on mono pills (`RiotBadge`), panel headers (`PaneFrame`), and chapter stamps (`SectionStamp`).
3. **Calm Code Zones:** Inside diffs, terminal buffers, and streaming message prose, vivid yellow/magenta accents step aside so green/red diff hunks and syntax tokens stay 100% legible.
