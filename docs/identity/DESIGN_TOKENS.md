# Layered Design Tokens Reference

> **Single Source of Truth:** [packages/design-tokens/src/styles.css](../../packages/design-tokens/src/styles.css) & [packages/design-tokens/src/index.ts](../../packages/design-tokens/src/index.ts)

## 1. Four-Layer Architecture

1. **Layer 1 & 2 — Primitives:** Raw hex scales (`--ts-primitive-paper-{100,200}`, `--ts-primitive-ink-{300,700,900,950}`, `--ts-primitive-acid-400`, `--ts-primitive-riot-500`, `--ts-primitive-cyan-{400,500}`), spacing (`--ts-space-{1,2,3,4,6,8,12}` = `4px..48px`), type scale (`--ts-text-xs..display`), z-index (`0, 20, 40, 60, 80`), and motion timings (`90ms`, `140ms`).
2. **Layer 3 — Semantics:** Theme-aware polarity roles (`--ts-bg`, `--ts-fg`, `--ts-fg-muted`, `--ts-surface`, `--ts-surface-elevated`, `--ts-border`, `--ts-action-primary`, `--ts-action-primary-fg`, `--ts-action-secondary`, `--ts-action-secondary-fg`, `--ts-focus-ring`, `--ts-status-{success,warning,error,info}`, `--ts-disabled-opacity`).
3. **Layer 4 — Component Tokens:** `--ts-btn-{radius,border,shadow}`, `--ts-input-{bg,border}`, `--ts-panel-{bg,border,shadow}`, `--ts-badge-radius`, `--ts-keycap-{bg,border}`.
4. **Compatibility Aliases:** `--mw-*` mirrors `--ts-*` for `mw-design` integration without duplication.

## 2. Preset Rules

- `:root.dark` & `[data-dna="tactical-hud"]`: Obsidian paper (`#09090b`), cream ink (`#f5efdf`), riot-500 primary (`#ff2e88`), cyan-400 focus (`#00b8f0`).
- `[data-dna="zine-riot"]`: Cream paper (`#f5efdf`), obsidian ink (`#0a0a0c`), acid-400 primary (`#ffe031` + `#0a0a0c` text), riot-500 accent.
- `[data-dna="shonen-anime"]`: `0px` crisp corners, heavier `5px 5px` ink offset.
- `[data-dna="cozy-story"]`: `6px` softened frame, calmer `2px 2px` shadow.
