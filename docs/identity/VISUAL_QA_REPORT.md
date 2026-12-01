# Visual QA & Craft Review Report

> **Review Scope:** Design Token Contrast, Logo Scalability, Brand Assets, Component Anatomy & Reduced-Motion Integrity

## 1. Visual Inspection & Automated Checks Matrix

| Check Area                      | Condition Tested                                                                                    | Outcome  | Evidence / Notes                                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| Logo Scalability (`BrandMark`)  | `20px` framed, `16px` compact, monochrome                                                           | **PASS** | `compact` hides outer `2.5px` stroke box below 20px so `TS` monogram stays sharp (`BrandMark` SVG verified)               |
| App Icon & Favicon Render       | Windows `.ico` in NSIS `.exe` + Web 16/32/180/192/512 PNGs                                          | **PASS** | Bundled into [The-Subject-0.1.13-x64.exe](../../release/The-Subject-0.1.13-x64.exe) (`assets/prod/` + `apps/web/public/`) |
| Color Polarity & Badge Contrast | Light `zine-riot` (`#ffe031` bg + `#0a0a0c` fg) & Dark `tactical-hud` (`#ff2e88` bg + `#fff9eb` fg) | **PASS** | Previously broken `#f5efdf`-on-`#ffe031` contrast fixed via `--ts-primary-ink` (`RiotBadge` unit assertion verified)      |
| Idle Motion / GPU Discipline    | Static resting state across `InkPanel`, `PaneFrame`, `EmptyZineState`, `StatusBanner`               | **PASS** | Zero continuous `@keyframes` or pulse classes; `prefers-reduced-motion` forces `0ms`                                      |
| SSR Safety (`applyGenreDna`)    | `null` / mock root target                                                                           | **PASS** | Verified in [index.test.tsx](../../packages/design-ui/src/index.test.tsx)                                                 |

## 2. Known Remaining Visual Work (Next Stage — Prompt 04)

- **Secondary App Screens:** `packages/design-ui` & `packages/design-tokens` are ready; propagating `EmptyZineState`, `SectionStamp`, `StatusBanner`, and `PaneFrame` into all 47 web routes (`apps/web/src/routes/`) plus Playwright/visual screenshot verification in `test-subject-app` is scheduled for Prompt 04 (Full Product Transformation).
- **Channel Asset Separation:** `assets/{dev,nightly}/` still hold legacy `T3` placeholder art (tracked under `P1-02`).
