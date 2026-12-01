# Original Iconography Guidelines

## 1. Two-Tier Icon System

1. **Custom Identity Glyphs (`packages/design-ui` & `assets/prod/`):**
   - Slashed `TS` monogram (`BrandMark` framed / monochrome / compact) on `32x32` viewBox with `2.5px` frame & crisp angular terminals.
   - Editorial chapter stamps (`SectionStamp`) using typographic index markers (`01 //`, `02 //`) rather than generic clip-art icons.
2. **Operational UI Icons (`lucide-react`):**
   - Strictly `1.5px–2px` outline stroke matching geometric precision.
   - Never inflate generic Lucide icons as `64px` hero/empty-state illustrations.

## 2. Audit of Existing Icons & Actions

| Audit Finding                                             | Current State                                       | Decision                                                 |
| --------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------- |
| Production desktop `.ico` & web favicons                  | Updated to Zine Riot slashed `TS` pack (`9060ff4a`) | **Complete** (`assets/prod/`, `apps/web/public/`)        |
| `dev` & `nightly` icon variants (`assets/{dev,nightly}/`) | Still hold blueprint / T3 source artwork            | **Queued (`P1-02`)**                                     |
| Empty state & onboarding decorations                      | Some screens still use oversized Lucide icons       | Replace with `EmptyZineState` + `SectionStamp` (`P2-01`) |

## 3. Rules: Grid, Alignment & States

- Align functional icons on `16px`, `20px`, or `24px` integer pixel grids.
- Active state switches stroke color to `--ts-ink` or semantic accent (`--ts-cyan` / `--ts-primary`), never soft drop shadows.
- Disabled icons inherit `--ts-disabled-opacity: 0.45`.
