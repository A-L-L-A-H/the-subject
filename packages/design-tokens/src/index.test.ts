import { describe, expect, it } from "vite-plus/test";
import {
  BREAKPOINTS,
  DEFAULT_DARK_GENRE_DNA,
  DEFAULT_LIGHT_GENRE_DNA,
  DEFAULT_MOTION_PROFILE,
  GENRE_DNA_PRESETS,
  MOTION_TOKENS,
  RIOT_PALETTE,
  SPACING_SCALE,
  TYPOGRAPHY_SCALE,
  resolveGenreDna,
} from "./index.ts";

describe("@thesubject/design-tokens", () => {
  it("exposes all four genre DNA presets and defaults to subtle motion", () => {
    expect(GENRE_DNA_PRESETS).toEqual(["tactical-hud", "zine-riot", "shonen-anime", "cozy-story"]);
    expect(DEFAULT_DARK_GENRE_DNA).toBe("tactical-hud");
    expect(DEFAULT_LIGHT_GENRE_DNA).toBe("zine-riot");
    expect(DEFAULT_MOTION_PROFILE).toBe("subtle");
  });

  it("resolves appearance-matched presets and attributes", () => {
    const dark = resolveGenreDna(undefined, "dark");
    expect(dark.preset).toBe("tactical-hud");
    expect(dark.palette).toEqual(RIOT_PALETTE.dark);
    expect(dark.attributes).toEqual({
      "data-dna": "tactical-hud",
      "data-motion-profile": "subtle",
    });

    const light = resolveGenreDna(undefined, "light", "none");
    expect(light.preset).toBe("zine-riot");
    expect(light.palette).toEqual(RIOT_PALETTE.light);
    expect(light.attributes).toEqual({
      "data-dna": "zine-riot",
      "data-motion-profile": "none",
    });
  });

  it("exposes deterministic spacing, typography, breakpoint, and motion scales", () => {
    expect(SPACING_SCALE[4]).toBe("16px");
    expect(TYPOGRAPHY_SCALE.display).toBe("2.25rem");
    expect(BREAKPOINTS.desktop).toBe(1280);
    expect(MOTION_TOKENS.none.durationMs).toBe(0);
    expect(MOTION_TOKENS.subtle.durationMs).toBe(140);
    expect(RIOT_PALETTE.light.primaryInk).toBe("#0a0a0c");
    expect(RIOT_PALETTE.dark.accentInk).toBe("#0a0a0c");
  });
});
