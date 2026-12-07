# Final Brand Identity Guidelines

> **Implementation Sources:** [packages/design-tokens/src/styles.css](../../packages/design-tokens/src/styles.css), [packages/design-ui/src/index.tsx](../../packages/design-ui/src/index.tsx), [assets/prod/](../../assets/prod/), [apps/web/public/](../../apps/web/public/)

## 1. Logo & Brand Mark

- **Primary Mark (`BrandMark`):** Rectangular ink-framed monogram **`TS`** cut by a diagonal registration slash (`32x32` viewBox, `2.5px` stroke border, `rx="1"`).
- **App Icon Asset Pack (Zine Riot):**
  - Windows ICO: [assets/prod/thesubject-black-windows.ico](../../assets/prod/thesubject-black-windows.ico) (bundled into `The-Subject-0.1.13-x64.exe`).
  - macOS / Linux / iOS 1024px: `assets/prod/black-{macos,universal,ios}-1024.png`.
  - Web Favicons & PWA: `apps/web/public/{favicon.ico,favicon-16x16.png,favicon-32x32.png,apple-touch-icon.png,icon-192x192.png,icon-512x512.png}`.
- **Usage Rules:**
  1. Never add drop-blur, neon glow, or 3D bevels to `BrandMark`.
  2. Maintain at least `25%` padding around the framed `TS` square inside headers and splash screens.
  3. Use crisp high-contrast ink (`currentColor`) paired with `--ts-paper`.

---

## 2. Color Polarity & Brand Palette

| Role                    | `zine-riot` (Light Default) | `tactical-hud` (Dark Default) | Token                               |
| ----------------------- | --------------------------- | ----------------------------- | ----------------------------------- |
| Canvas / Paper          | `#f5efdf` (Cream Paper)     | `#09090b` (Obsidian)          | `--ts-paper`                        |
| Raised Surface          | `#fff9eb`                   | `#121216`                     | `--ts-paper-raised`                 |
| Primary Ink             | `#0a0a0c`                   | `#f5efdf`                     | `--ts-ink`                          |
| Muted Ink               | `#4a463d`                   | `#a8a293`                     | `--ts-ink-muted`                    |
| Primary Accent + Text   | `#ffe031` / `#0a0a0c`       | `#ff2e88` / `#fff9eb`         | `--ts-primary` / `--ts-primary-ink` |
| Secondary Accent + Text | `#ff2e88` / `#fff9eb`       | `#ffe031` / `#0a0a0c`         | `--ts-accent` / `--ts-accent-ink`   |
| Readable Info / Cyan    | `#0077a8`                   | `#00b8f0`                     | `--ts-cyan`                         |
| Structural Grid Seam    | `rgba(10, 10, 12, 0.14)`    | `rgba(245, 239, 223, 0.14)`   | `--ts-grid-line`                    |

---

## 3. Typography & Lettering

- **Display Voice (`--ts-font-display`):** `"Anton", "Space Grotesk", "Inter Variable", system-ui, sans-serif` — reserved for page headers, welcome stamps, and brand wordmarks.
- **UI Body (`--ts-font-sans`):** `"Space Grotesk", "Inter Variable", system-ui, sans-serif` — clean, high x-height readability across dense settings and agent prose.
- **Technical Mono (`--ts-font-mono`):** `"JetBrains Mono", ui-monospace, SFMono-Regular, monospace` — diffs, CLI snippets, branches, and uppercase metadata labels with `letter-spacing: 0.14em` (`--ts-label-tracking`).

---

## 4. Iconography & Brand Application

- **Brand Glyphs:** Angular custom SVGs (`TS` monogram, section stamps) with crisp corners matching `--ts-radius: 2px`.
- **Functional UI Icons:** `lucide-react` strokes must remain thin, monochrome, and secondary to label hierarchy — never used as oversized pastel illustrations.
- **Multi-Surface Packaging Identities:**
  - Desktop App Name: `The Subject` (`codes.thesubject.desktop`)
  - CLI Command: `thesubject`
  - Scheme: `thesubject://` (`thesubject-dev://` in dev)
