# Unfinished Work & Known Pre-Existing Observations — Prompt 07

## 1. Deferred Transformation Waves (Prompt 04 Roadmap)

- **Wave 2–4 Features (`F2`, `F3`, `F5`, `F7`, `F8`, `F9`, `F10`):** Intentionally excluded from Wave 1 P0 delivery (`GovernanceControlPanel` only wires `F1`, `F4`, and `F6`).
- **Relay Automatic DPoP Proof Renewal:** `buildGovernanceRequestInit` accepts an explicit `options.dpopProof` header for `_tag: "Dpop"` connections, whereas automatic DPoP nonce/token renewal through `RemoteEnvironmentAuthorization` / `EnvironmentHttpApi` remains to be integrated in Wave 2.
- **Native Mobile UI Surface:** `@thesubject/client-runtime/governance` is shared and platform-agnostic, but dedicated React Native screens in `apps/mobile` are not yet built.

## 2. Verification Gaps

- **Live Browser Multi-Viewport Walkthrough:** Build, typecheck, lint, React Compiler coverage, and unit/server tests are verified; an interactive multi-viewport browser QA pass (`test-subject-app`) has not yet been executed against a logged-in web session.

## 3. Pre-Existing Repository Issues Observed (Outside Prompt 07 Scope)

- `bun x vp run i18n:check` (`task-9135`) reported:
  - `apps/web`: Windows binary resolution failure (`Module not found "node_modules/gt/bin/main.js"`) when invoking `gt` from `apps/web`.
  - `apps/mobile` and `apps/desktop`: pre-existing `en.json` catalog strings still referencing `T3 Code` / `T3 Connect` / `t3` instead of `The Subject` / `thesubject`.
- `bun x vp run check:changed` (`task-9143`) reported:
  - `packages/client-runtime/src/relay/managedRelay.test.ts` (lines 31, 73, 239): 3 pre-existing TypeScript errors comparing `"t3-mobile"` to `"thesubject-mobile" | "thesubject-web"`.
  - `vp knip 2/2`: 22 pre-existing unused exports in unrelated modules (zero in Prompt 07 files).
  - Running `bun scripts/check-changed.ts` directly on Windows hits `TypeError: child.channel?.unref is not a function` in Vitest's forks pool under Bun child processes (direct `bun x vp test run` passes cleanly).
