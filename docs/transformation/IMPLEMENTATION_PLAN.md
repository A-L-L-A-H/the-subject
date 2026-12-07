# Phased Implementation Execution Plan

> **Rule:** Never execute P2/P3 UI redesigns blindly. Follow each phase gate strictly with `vp test`, `effect-tsgo`, `check-brand-auth.cjs`, and live multi-surface verification (`test-subject-app` / desktop `.exe`).

## Execution Sequence

### Sprint 1 — Asset & Desktop Parity Cleanup (`P1-02`, `P4-01`)

1. Rename `assets/prod/thesubject-black-*` -> `assets/prod/subject-*` in [scripts/lib/brand-assets.ts](../../scripts/lib/brand-assets.ts) and sync `dev`/`nightly` icon variants.
2. Update remaining macOS/Linux legacy assertions in `scripts/build-desktop-artifact.test.ts` so all 57 desktop build tests pass.
3. Gate: `bun x vp test run scripts/build-desktop-artifact.test.ts` + `bun .github/scripts/check-brand-auth.cjs` green.

### Sprint 2 — Design System Primitives & Cockpit Framing (`P1-03`, `P2-01`, `P2-02`)

1. Expand `packages/design-ui/src/index.tsx` with `SectionStamp`, `PaneFrame`, and `EmptyZineState` using `--ts-*` tokens.
2. Apply editorial framing progressively across `apps/web/src/routes/welcome.tsx`, `_chat.tsx`, empty states, and permission gates — keeping diff/terminal zones visually calm.
3. Verify visual craft & contrast interactively in `test-subject-app` across both `zine-riot` (light) and `tactical-hud` (dark) modes.
4. Gate: `vp test run` on web + design packages + Core+Web typecheck + `vp lint`.

### Sprint 3 — Ecosystem Unification (`P3-01`, `P3-02`, `P4-02`)

1. Merge `mw-design` components cleanly into `packages/design-ui`.
2. Wire `mw-moonwitness` runtime adapters behind `@thesubject/intelligence` contracts (`apps/server`).
3. Implement `thesubject:*` web storage migration fallback & resolve open TODO/FIXME items across touched files.
4. Gate: Full scenario verification (`vp run scenarios:prove`), security scans (`gitleaks`, `trivy`, `bun audit`), and live server+desktop smoke tests.

### Sprint 4 — Multi-OS Tag Release (`P5-01`)

1. Tag release (`git tag -a v1.0.0-rc.2 ...` / `v1.0.0`) after full `Check` & `Security` pass on `main`.
2. Monitor `.github/workflows/release.yml` parallel build (`release` on `ubuntu-latest` + `release-desktop-win` on `windows-latest`) -> `publish` job uploading server tarball, Windows `.exe`, and combined `SHA256SUMS.txt`.
