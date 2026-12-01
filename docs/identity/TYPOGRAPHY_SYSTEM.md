# Typography System

> **CSS & JS Exports:** [packages/design-tokens/src/styles.css](../../packages/design-tokens/src/styles.css) · `TYPOGRAPHY_SCALE` in [packages/design-tokens/src/index.ts](../../packages/design-tokens/src/index.ts)

## 1. Three-Voice Font Stack

| Role                 | Token               | Stack                                                               | Intention                                                             |
| -------------------- | ------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Display              | `--ts-font-display` | `"Anton", "Space Grotesk", "Inter Variable", system-ui, sans-serif` | Condensed editorial punch on hero headers & `BrandWordmark`           |
| Interface & Body     | `--ts-font-sans`    | `"Space Grotesk", "Inter Variable", system-ui, sans-serif`          | High x-height clarity across settings, composer, and prose            |
| Technical & Metadata | `--ts-font-mono`    | `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace`         | Code, diffs, CLI hints, keycaps, uppercase `--ts-label-tracking` tags |

## 2. Modular Type Scale & Rhythm

| Token               | Value              | Line Height (`--ts-leading-*`) | Usage                                                                    |
| ------------------- | ------------------ | ------------------------------ | ------------------------------------------------------------------------ |
| `--ts-text-xs`      | `0.6875rem` (11px) | `1.4`                          | Uppercase metadata stamps (`0.14em` tracking), `RiotBadge`, `KeycapHint` |
| `--ts-text-sm`      | `0.75rem` (12px)   | `1.45`                         | Secondary captions, recovery commands                                    |
| `--ts-text-base`    | `0.875rem` (14px)  | `1.45` (`normal`)              | Core UI controls, dense lists, body copy                                 |
| `--ts-text-md`      | `1rem` (16px)      | `1.45`                         | `BrandWordmark`, message prose                                           |
| `--ts-text-lg`      | `1.25rem` (20px)   | `1.15` (`tight`)               | Section headers, `EmptyZineState` titles                                 |
| `--ts-text-xl`      | `1.5rem` (24px)    | `1.15`                         | Page route headings                                                      |
| `--ts-text-display` | `2.25rem` (36px)   | `1.15`                         | Welcome onboarding display anchors                                       |

## 3. Discipline Rules

- Limit active type families to the 3 canonical tokens above — no unapproved decorative fonts.
- All uppercase mono metadata tags MUST apply `letter-spacing: var(--ts-label-tracking)` (`0.14em`).
