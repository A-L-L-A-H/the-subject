import { describe, expect, it } from "vite-plus/test";
import {
  DEFAULT_DARK_GENRE_DNA,
  DEFAULT_LIGHT_GENRE_DNA,
  DEFAULT_MOTION_PROFILE,
  GENRE_DNA_PRESETS,
  RIOT_PALETTE,
  resolveGenreDna,
} from "./index.ts";

describe("@thesubject/design-tokens", () => {
  it("exposes all four genre DNA presets and defaults to subtle motion", () => {
    expect(GENRE_DNA_PRESETS).toEqual([
      "tactical-hud",
      "zine-riot",
      "shonen-anime",
      "cozy-story",
    ]);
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
});
