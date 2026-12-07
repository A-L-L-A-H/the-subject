# Transformation Roadmap (P0 — P5)

> Every issue below maps to concrete repository files, dependencies, and measurable verification gates.

## P0 — Critical Foundation _(Completed on `main` @ `da95e15c`)_

| Issue ID  | Title                               | Scope & Resolution                                                                                                                                                    | Verification Evidence                                                                          |
| --------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **P0-01** | Lazy Cloud OAuth Config Boot Fix    | `apps/server/src/cloud/publicConfig.ts`, remove `121_SubjectAccounts.ts` (`e64cf618`)                                                                                 | `publicConfig.test.ts` (4/4), `Migrations.test.ts` (11/11)                                     |
| **P0-02** | Full Bun 1.4.5 LTS Migration        | `package.json`, `bun.lock`, `bunfig.toml`, `Dockerfile`, `.github/workflows/*` (`2ff60b4a`)                                                                           | CI `Check`, `Security`, `Release` on Bun 1.4.5                                                 |
| **P0-03** | Bun JSC `HeapAttribution` O(1) Fix  | `apps/server/src/observability/HeapAttribution.ts` (`877f49c7`)                                                                                                       | Boot `/health` `200 OK` reduced >120s -> **4.28s**                                             |
| **P0-04** | Full Desktop Side-by-Side Isolation | `DesktopUserData.ts`, `DesktopStatePaths.ts`, `DesktopConfig.ts`, `ElectronProtocol.ts`, `desktopAppControl.ts`, `build-desktop-artifact.ts` (`690ea8d6`, `e367daeb`) | Live launch alongside 5 `The Subject (Beta).exe` processes (`STILL_RUNNING`) + CI `Check` pass |

---

## P1 — Brand & Design System

| Issue ID  | Title                                                                                        | Current Problem                                                                                              | Proposed Solution & Scope                                                                                  | Dependencies | Acceptance Criteria & Verification                                                          | Complexity |
| --------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------- | ---------- |
| **P1-01** | Zine Riot Master Brand Pack + Contrast Tokens                                                | **DONE (`9060ff4a`, `da95e15c`)** — `assets/prod/`, `apps/web/public/`, `design-tokens`, `design-ui`         | Complete                                                                                                   | P0-04        | `27/27` tests + `3/3` typecheck pass                                                        | M          |
| **P1-02** | Rename Internal Asset Filenames (`thesubject-black-*`) & Generate `dev`/`nightly` Zine Icons | `assets/prod/thesubject-black-*` filenames still reference `thesubject`; `assets/{dev,nightly}/` keep T3 art | Rename files + update `scripts/lib/brand-assets.ts` & export script; regenerate macOS `.icns` & Linux PNGs | P1-01        | `bun .github/scripts/check-brand-auth.cjs`, `icons:check`, green CI macOS/Linux icon checks | S          |
| **P1-03** | Typography & Layout Shell Primitives                                                         | Only base CSS tokens & 4 primitives exist in `design-ui`                                                     | Add editorial `SectionStamp`, `KeycapHint`, `PaneFrame`, and `EmptyZineState` in `packages/design-ui`      | P1-01        | Storybook/vitest tests (`0` idle GPU animations, WCAG AA contrast pass)                     | M          |

---

## P2 — Core Experience (`_chat`, Onboarding & Settings)

| Issue ID  | Title                                                | Current Problem                                       | Proposed Solution & Scope                                                                                                          | Dependencies | Acceptance Criteria & Verification                                                                       | Complexity |
| --------- | ---------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------- | ---------- |
| **P2-01** | Welcome Flow Editorial Overhaul (`/welcome`)         | Generic card progression; weak visual storytelling    | Implement numbered chapter flow (`01 // SCAN CLI`, `02 // PICK DNA`, `03 // SPAWN WORKTREE`) using `InkPanel` & `BrandMark`        | P1-03        | Playwright browser test (`await using screen = await render(...)`) + visual check via `test-subject-app` | M          |
| **P2-02** | Primary Cockpit Hairline Chrome & Permission Banners | Generic rounded surfaces inside `ChatView` & composer | Apply `--ts-grid-line` pane borders & high-contrast `RiotBadge` state pills to permission gates without adding noise to code/diffs | P1-03        | Visual & keyboard focus (`F6`) verification in `test-subject-app`                                        | L          |

---

## P3 — Feature Transformation (`mw-design` & `mw-moonwitness`)

| Issue ID  | Title                                               | Current Problem                                              | Proposed Solution & Scope                                                                                                    | Dependencies | Acceptance Criteria & Verification                                                      | Complexity |
| --------- | --------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------- | ---------- |
| **P3-01** | Integrate `mw-design` Rich Components               | `mw-design` sits in sibling repo outside The Subject         | Port components cleanly into `packages/design-ui` wired exclusively via `--ts-*` / `--mw-*` tokens                           | P1-03        | `vp test`, `@thesubject/web typecheck`, visual pass in `test-subject-app`               | L          |
| **P3-02** | Integrate `mw-moonwitness` Local AI & Corpus Engine | `packages/intelligence` has contracts only (no live adapter) | Implement `apps/server` intelligence service implementing `LocalAiRuntimeContract`, `AiRoutingPolicy`, and `KnowledgeRecord` | P0-02        | Unit & integration tests proving local routing + provenance tracking + offline fallback | XL         |

---

## P4 — Refinement, Cleanup & Cross-OS Polish

| Issue ID  | Title                                                                                        | Current Problem                                          | Proposed Solution & Scope                                                                                       | Dependencies | Acceptance Criteria & Verification                                   | Complexity |
| --------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------- | ---------- |
| **P4-01** | Clean 4 Stale Tests in `build-desktop-artifact.test.ts` & Linux `com.t3tools.*` SnapShot IDs | Legacy workflow path & Clerk env assertions fail 4 tests | Update `build-desktop-artifact.test.ts` & align Linux desktop entry/SnapShot IDs (`codes.thesubject.*`)         | P0-04        | `bun x vp test run scripts/build-desktop-artifact.test.ts` 100% pass | M          |
| **P4-02** | Triage 31 `TODO`/`FIXME` Files & `localStorage` Key Migration Shim                           | Legacy `subjectcode:*` web storage keys & 31 TODOs       | Migrate web storage read-fallback (`thesubject:*` primary, read `subjectcode:*` fallback) & close/resolve TODOs | P2-02        | Zero broken upgrade migrations; green `check:changed`                | M          |

---

## P5 — Production Readiness

| Issue ID  | Title                                                          | Current Problem                                                            | Proposed Solution & Scope                                                                                                  | Dependencies | Acceptance Criteria & Verification                                                                  | Complexity |
| --------- | -------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------- | ---------- |
| **P5-01** | Tag & Publish Full Multi-OS Release (`v1.0.0-rc.2` / `v1.0.0`) | `v1.0.0-rc.1` published server tarball only; Windows `.exe` CI added after | Push signed/verified tag once P1–P4 milestone is hit; publish server `.tar.gz` + Windows `.exe` + unified `SHA256SUMS.txt` | P4-01        | Green `Check`, `Security`, and `Release` (`ubuntu-latest` + `windows-latest` + `publish`) workflows | S          |
