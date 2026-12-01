# Accessibility & Human Usability Guidelines

## 1. Contrast & Readability Standards

- **WCAG AA Minimum Contrast:** All foreground/background pairs across `zine-riot` (light) and `tactical-hud` (dark) maintain readable polarity via `--ts-ink` / `--ts-paper` and dedicated paired tokens (`--ts-primary-ink: #0a0a0c` on `#ffe031`, `--ts-accent-ink: #fff9eb` on `#ff2e88`).
- **Low Cognitive Extraneous Load:** Following HCI Cognitive Load Theory & `arXiv:2605.20630`, active code diffs and streaming timelines avoid bright accent clutter and decorative animations.

## 2. Keyboard, Focus & Motion Accessibility

- **Zero Focus Traps:** Keyboard users traverse panes via `F6`, open global navigation via `Ctrl/Cmd+K`, and inspect interactive controls using `--ts-focus-ring` (`#0077a8` light / `#00b8f0` dark).
- **Reduced Motion Parity:** Both `[data-motion-profile="none"]` and `@media (prefers-reduced-motion: reduce)` enforce `--ts-motion-duration: 0ms` & `--ts-motion-duration-fast: 0ms`.
- **Semantic Status Announcements:** `StatusBanner` renders `role="status"` so runtime alerts and CLI recovery commands are announced cleanly to screen readers.
- **Native Elements First:** Shortcut indicators use semantic `<kbd>` (`KeycapHint`), panes use `<section>` + `<header>` (`PaneFrame`), and headings follow semantic order inside `EmptyZineState`.
