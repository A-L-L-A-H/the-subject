# Component Specifications

> **Source Code:** [packages/design-ui/src/index.tsx](../../packages/design-ui/src/index.tsx) · Verified by [index.test.tsx](../../packages/design-ui/src/index.test.tsx)

## 1. Identity & Editorial Primitives

| Component        | Purpose                                 | Variants / Props                                                      | Accessibility & Interaction Contract                                                                   |
| ---------------- | --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `BrandMark`      | Square `TS` slashed brand glyph         | `variant`: `"framed" \| "monochrome" \| "compact"`; `size`            | Sets `aria-label` (defaults to `"The Subject"`); use `"compact"` at `<=20px`                           |
| `BrandWordmark`  | Horizontal header lockup                | `markSize`, `stageLabel`                                              | Combines `BrandMark` + `"The Subject"` display text + `RiotBadge`                                      |
| `InkPanel`       | Raised Zine Riot structural container   | `children`, `className`                                               | `2px` `--ts-panel-border` + hard `--ts-panel-shadow`; transitions border color cleanly in `140ms`      |
| `RiotBadge`      | Uppercase monospace status/category tag | `tone`: `"primary" \| "accent" \| "cyan"`                             | Pairs guaranteed readable ink (`--ts-primary-ink`, `--ts-accent-ink`) with high-tracking `0.14em` caps |
| `GenreDnaBadge`  | Active preset pill                      | `preset` (`tactical-hud`, `zine-riot`, etc.)                          | Wraps `RiotBadge tone="accent"`                                                                        |
| `SectionStamp`   | Numbered editorial chapter divider      | `index` (`"01"`), `label` (`"WORKTREE"`)                              | Monospace uppercase header + `aria-hidden` `1px` `--ts-grid-line` rule                                 |
| `PaneFrame`      | Exposed-grid workspace container        | `title`, `headerAction`, `children`                                   | Semantic `<section>` + hairline `--ts-grid-line` border for sidebars/inspectors                        |
| `KeycapHint`     | Keyboard shortcut indicator             | `keys` (e.g. `"Ctrl+K"`, `"F6"`)                                      | Native `<kbd>` element styled with `--ts-keycap-bg` & `--ts-keycap-border`                             |
| `EmptyZineState` | Editorial empty state without fluff     | `stampIndex`, `stampLabel`, `title`, `description`, `action`          | Composes `InkPanel` + `SectionStamp` + crisp heading & CTA slot                                        |
| `StatusBanner`   | Runtime/error/permission alert          | `tone`: `"info" \| "warning" \| "error" \| "success"`, `recoveryHint` | `role="status"` live region with `6px` semantic left bar + `<code>` recovery command                   |

## 2. Do & Don't

- **Do** use `EmptyZineState` and `StatusBanner` for empty timelines and daemon recovery states.
- **Don't** add pulsing CSS animations to `RiotBadge` or `StatusBanner` during idle waits.
