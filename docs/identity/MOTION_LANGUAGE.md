# Motion & Interaction DNA

> **Code Source:** `MOTION_TOKENS` in [packages/design-tokens/src/index.ts](../../packages/design-tokens/src/index.ts) & `[data-motion-profile]` in [styles.css](../../packages/design-tokens/src/styles.css)

## 1. Motion Philosophy

Every transition exists to orient focus—**zero decorative flourishes, zero scroll hijacking, and zero continuously repainting GPU animations.** Continuous shimmer/pulse loops drain laptop battery and spike GPU usage on 120Hz+ monitors.

## 2. Timing & Profile Matrix

| Profile (`data-motion-profile`) | Standard Duration | Fast Micro-Feedback | Easing Curve                     | Use Case                                     |
| ------------------------------- | ----------------- | ------------------- | -------------------------------- | -------------------------------------------- |
| `"subtle"` **(Default)**        | `140ms`           | `90ms`              | `cubic-bezier(0.22, 1, 0.36, 1)` | Normal Desktop/Web/Mobile cockpit            |
| `"none"`                        | `0ms`             | `0ms`               | `linear`                         | Instant response / reduced-motion preference |
| `"full"`                        | `220ms`           | `120ms`             | `cubic-bezier(0.22, 1, 0.36, 1)` | Deliberate modal / drawer reveals            |

## 3. Interaction Rules

- **Hover & Press:** Instant border-color or `--ts-btn-shadow` offset shift (`90ms`), never floating scale zooms.
- **Loading & Agent Thinking:** Static crisp status label/badge (`WORKING`, `MIGRATING`, `WAITING FOR APPROVAL`) — zero spinning/pulsing gradient rings.
- **Accessibility Lock:** `@media (prefers-reduced-motion: reduce)` forces `--ts-motion-duration: 0ms` & `--ts-motion-duration-fast: 0ms`.
