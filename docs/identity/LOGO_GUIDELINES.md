# Logo & Brand Mark Guidelines

> **Implementation:** `BrandMark` & `BrandWordmark` in [packages/design-ui/src/index.tsx](../../packages/design-ui/src/index.tsx) · Master Assets in [assets/prod/](../../assets/prod/) & [apps/web/public/](../../apps/web/public/)

## 1. Logo System Architecture

| Asset / Component                    | Purpose                                             | Variant Rules                                                                                                                                  |
| ------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `BrandMark` (`variant="framed"`)     | Primary square symbol (32x32 viewBox)               | `2.5px` crisp frame (`rx="1"`), `0.35` diagonal slash, bold `TS` monogram                                                                      |
| `BrandMark` (`variant="monochrome"`) | Single-ink print, CLI docs, dark/light mono headers | Removes frame lightness ambiguity; slash opacity `0.5`                                                                                         |
| `BrandMark` (`variant="compact"`)    | Dense toolbars & small UI slots (`16px–20px`)       | Drops outer border rect so `TS` letterforms remain crisp below 20px                                                                            |
| `BrandWordmark`                      | Navigation header & Welcome hero horizontal lockup  | `BrandMark` + `THE SUBJECT` display type (`--ts-font-display`) + optional stage `RiotBadge`                                                    |
| Windows / Web App Icon               | OS desktop installer, taskbar, browser favicon      | Zine Riot dark `#111111` ink monogram on cream `#F4EFE6` card ([thesubject-black-windows.ico](../../assets/prod/thesubject-black-windows.ico)) |

## 2. Clear Space, Sizing & Misuse

- **Clear Space:** Minimum `0.25x` icon width clear padding around the frame in headers and hero lockups.
- **Minimum Size:** `16px` (`variant="compact"` or generated `favicon-16x16.png`); `20px+` recommended for `framed`.
- **Forbidden Misuse:**
  - Never apply blur, drop-glow, rainbow gradients, or tilted distortion.
  - Never display old `The Subject` icons inside The Subject builds.
  - Never place yellow/cyan tinted marks over cream `#f5efdf` without solid ink framing.
