# Final Design System Specification

> **Package Locations:** [packages/design-tokens](../../packages/design-tokens/), [packages/design-ui](../../packages/design-ui/)  
> **App Component Boundary Rule:** `apps/web/src/components/ui/` owns structural styling (`shadcn/no-restyle`); DNA tokens control polarity, surface ink, borders, shadows, and motion profiles.

## 1. Token Architecture (`--ts-*` & `--mw-*` Compatibility)

### Surface & Border System

- `--ts-paper`, `--ts-paper-raised`, `--ts-grid-line` (1px hairline separators between panes)
- `--ts-border-width: 2px`, `--ts-radius: 2px` (or `0px` for `shonen-anime`, `6px` for `cozy-story`)
- `--ts-shadow-ink: 4px 4px 0 0 #0a0a0c` (hard offset, **zero blur**).

### Ink & Accent Contrast Contract

Every filled surface MUST pair its background token with its guaranteed contrast foreground token:

- `--ts-primary` <-> `--ts-primary-ink` (`#0a0a0c` on `#ffe031` in light; `#fff9eb` on `#ff2e88` in dark)
- `--ts-accent` <-> `--ts-accent-ink` (`#fff9eb` on `#ff2e88` in light; `#0a0a0c` on `#ffe031` in dark)

### Motion Tokens (`data-motion-profile`)

- `"none"`: `--ts-motion-duration: 0ms` (zero transitions; strict reduced-motion parity)
- `"subtle"` (**Default**): `--ts-motion-duration: 140ms`, `--ts-motion-ease: cubic-bezier(0.22, 1, 0.36, 1)`
- `"full"`: reserved for intentional page/panel reveals — **continuous infinite CSS animations are banned repo-wide**.

---

## 2. Core Primitive Contracts (`@thesubject/design-ui`)

| Export                                              | Responsibility                                                           | Invariants                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `applyGenreDna(target, preset, motion, appearance)` | SSR-safe attribute applier (`data-dna`, `data-motion-profile`)           | Never throws on `null`/`undefined` target                                 |
| `BrandMark({ size, className, title })`             | Renders Zine Riot slashed `TS` geometric SVG                             | Accessible `aria-label`, sharp `rx="1"` ink border + diagonal slash       |
| `InkPanel({ children, className })`                 | Tactile container (`--ts-paper-raised`, `2px` border, `--ts-shadow-ink`) | Static resting frame, transition only on intentional border-color changes |
| `RiotBadge({ children, tone, className })`          | High-tracking uppercase mono tag (`--ts-label-tracking: 0.14em`)         | Uses `--ts-primary-ink` / `--ts-accent-ink` for guaranteed readability    |
| `GenreDnaBadge({ preset, className })`              | Displays active DNA preset pill                                          | Wraps `RiotBadge` consistently                                            |

---

## 3. Accessibility & Layout Rules

1. **Keyboard Navigation (`F6` Cycle):** Users can move focus cleanly between Sidebar Rail -> Main Timeline -> Right Inspector -> Settings without trap states.
2. **Focus Visibility:** All interactive Zine Riot controls use high-contrast `2px solid var(--ts-ink)` or `--ts-cyan` rings (`outline-offset: 2px`), never faint shadows.
3. **Calm Code Zones:** Inside syntax-highlighted diffs and terminal outputs, strip heavy accent yellows/magentas from chrome so ANSI & diff green/red signals remain unmistakable.
