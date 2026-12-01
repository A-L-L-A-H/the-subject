# Color System & Polarity Architecture

> **Verified Palette Source:** `RIOT_PALETTE` in [packages/design-tokens/src/index.ts](../../packages/design-tokens/src/index.ts) & [styles.css](../../packages/design-tokens/src/styles.css)

## 1. Color Primitives (Layer 2)

- Paper: `#fff9eb` (`paper-100`), `#f5efdf` (`paper-200`)
- Ink: `#0a0a0c` (`ink-950`), `#09090b` (`ink-900`), `#4a463d` (`ink-700`), `#a8a293` (`ink-300`)
- Accents: `#ffe031` (`acid-400`), `#ff2e88` (`riot-500`), `#0077a8` (`cyan-500`), `#00b8f0` (`cyan-400`)
- Semantics: Green (`#116b3b` light / `#38d399` dark), Amber (`#b25e00` / `#ffb020`), Red (`#c8102e` / `#ff5c77`)

## 2. Theme Polarity Matrix (Layer 3)

| Semantic Role                     | `zine-riot` (Light Default) | `tactical-hud` (Dark Default) | Purpose                            |
| --------------------------------- | --------------------------- | ----------------------------- | ---------------------------------- |
| `--ts-bg` / `--ts-paper`          | `#f5efdf`                   | `#09090b`                     | Main cockpit canvas                |
| `--ts-surface-elevated`           | `#fff9eb`                   | `#121216`                     | `InkPanel`, modals, banners        |
| `--ts-fg` / `--ts-ink`            | `#0a0a0c`                   | `#f5efdf`                     | High-contrast body & borders       |
| `--ts-fg-muted`                   | `#4a463d`                   | `#a8a293`                     | Timestamps, secondary metadata     |
| `--ts-action-primary` / `-fg`     | `#ffe031` / `#0a0a0c`       | `#ff2e88` / `#fff9eb`         | Primary CTA & active `RiotBadge`   |
| `--ts-accent` / `--ts-accent-ink` | `#ff2e88` / `#fff9eb`       | `#ffe031` / `#0a0a0c`         | Secondary highlight & DNA pills    |
| `--ts-focus-ring` / `--ts-cyan`   | `#0077a8`                   | `#00b8f0`                     | Keyboard focus rings & info status |

## 3. Strict Contrast Rules

- Never pair light cream (`#f5efdf`) text on bright yellow (`#ffe031`): always pair `--ts-primary` with `--ts-primary-ink` and `--ts-accent` with `--ts-accent-ink`.
- Diff greens/reds stay exclusive to code hunks and Git status rather than ambient panel backgrounds.
