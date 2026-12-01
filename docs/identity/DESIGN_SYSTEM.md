# Design System Architecture (`@thesubject/design-tokens` + `@thesubject/design-ui`)

> **Code Contract Rule (`AGENTS.md`):** `apps/web/src/components/ui/` primitives keep their structural look (`shadcn/no-restyle`); DNA tokens and `@thesubject/design-ui` editorial primitives define The Subject's unmistakable identity across onboarding, frames, badges, empty states, and feedback banners.

## 1. Layer Stack

```text
Layer 1: Brand DNA (`zine-riot`, `tactical-hud`, `shonen-anime`, `cozy-story`)
   v
Layer 2: Primitive CSS & TS Scales (`SPACING_SCALE`, `TYPOGRAPHY_SCALE`, `--ts-primitive-*`)
   v
Layer 3: Semantic Theme Polarities (`--ts-bg`, `--ts-fg`, `--ts-action-*`, `--ts-status-*`)
   v
Layer 4: Component Tokens (`--ts-panel-*`, `--ts-btn-*`, `--ts-keycap-*`, `--ts-badge-*`)
   v
Layer 5: Experience Patterns (`BrandWordmark`, `SectionStamp`, `PaneFrame`, `EmptyZineState`, `StatusBanner`)
```

## 2. Experience Pattern Rules

- **No Raw Hex Literals Inside Feature Views:** UI components must consume `--ts-*` / Tailwind theme variables rather than hardcoded hex values.
- **No Ad-Hoc Motion Strings:** Use `--ts-motion-duration` (`140ms`) and `--ts-motion-ease` or `MOTION_TOKENS`.
- **Cross-Surface Reuse:** `applyGenreDna`, `resolveGenreDna`, and `RIOT_PALETTE` are framework-agnostic TypeScript exports shared by Web, Desktop, and Mobile theme mappers.
