# Responsive & Multi-Surface Guidelines

> **Breakpoint Constants:** `BREAKPOINTS` in [packages/design-tokens/src/index.ts](../../packages/design-tokens/src/index.ts) (`mobile: 0`, `tablet: 768`, `laptop: 1024`, `desktop: 1280`)

## 1. Deliberate Multi-Device Adaptation

| Surface / Width                   | Navigation Model                                             | Pane Layout                                                                    | Touch / Precision Rules                                                |
| --------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Desktop (`>=1280px`) & Electron   | Persistent project/thread rail + `Ctrl/Cmd+K` palette        | 3-pane hairline cockpit (`PaneFrame`: Rail + Timeline + Diff/Terminal/Preview) | Hover border feedback, `F6` pane focus cycle, `KeycapHint` visible     |
| Laptop / Narrow (`1024–1279px`)   | Collapsible left rail                                        | Timeline primary + slide-over Inspector drawer                                 | Prioritize composer + Turn Diff badge                                  |
| Tablet (`768–1023px`)             | Bottom/drawer switcher                                       | Single primary active pane at a time                                           | `>=40px` hit areas on tabs & actions                                   |
| Mobile (`<768px` & `apps/mobile`) | Dedicated stack (`Environments -> Threads -> Timeline/Diff`) | Thumb-first bottom Composer + prominent Approve/Reject permission gate cards   | `>=44px` minimum touch targets; hide desktop `KeycapHint` tags cleanly |

## 2. Overflow & Density Invariants

- Never shrink multi-pane desktop code tables directly onto mobile — switch diff & terminal views into focused segmented tabs.
- Preserve word/path wrapping inside `StatusBanner` `<code>` blocks (`word-break: break-word` where needed on narrow viewports).
