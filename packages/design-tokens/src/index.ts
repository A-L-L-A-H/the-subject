export const GENRE_DNA_PRESETS = [
  "tactical-hud",
  "zine-riot",
  "shonen-anime",
  "cozy-story",
] as const;

export type GenreDnaPreset = (typeof GENRE_DNA_PRESETS)[number];
export type DesignAppearance = "light" | "dark";
export type MotionProfile = "none" | "subtle" | "full";

export const DEFAULT_DARK_GENRE_DNA: GenreDnaPreset = "tactical-hud";
export const DEFAULT_LIGHT_GENRE_DNA: GenreDnaPreset = "zine-riot";
export const DEFAULT_MOTION_PROFILE: MotionProfile = "subtle";

export const SPACING_SCALE = {
  1: "4px",
  2: "8px",
  3: "12px",
  4: "16px",
  6: "24px",
  8: "32px",
  12: "48px",
} as const;

export const TYPOGRAPHY_SCALE = {
  xs: "0.6875rem",
  sm: "0.75rem",
  base: "0.875rem",
  md: "1rem",
  lg: "1.25rem",
  xl: "1.5rem",
  display: "2.25rem",
} as const;

export const BREAKPOINTS = {
  mobile: 0,
  tablet: 768,
  laptop: 1024,
  desktop: 1280,
} as const;

export const MOTION_TOKENS: Readonly<
  Record<
    MotionProfile,
    { readonly durationMs: number; readonly fastMs: number; readonly ease: string }
  >
> = {
  none: { durationMs: 0, fastMs: 0, ease: "linear" },
  subtle: { durationMs: 140, fastMs: 90, ease: "cubic-bezier(0.22, 1, 0.36, 1)" },
  full: { durationMs: 220, fastMs: 120, ease: "cubic-bezier(0.22, 1, 0.36, 1)" },
} as const;

export interface RiotModePalette {
  readonly paper: string;
  readonly paperRaised: string;
  readonly canvas: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly primary: string;
  readonly primaryInk: string;
  readonly accent: string;
  readonly accentInk: string;
  readonly cyanReadable: string;
  readonly danger: string;
  readonly warning: string;
  readonly border: string;
  readonly shadowInk: string;
}

export const RIOT_PALETTE: Readonly<Record<DesignAppearance, RiotModePalette>> = {
  light: {
    paper: "#f5efdf",
    paperRaised: "#fff9eb",
    canvas: "#f5efdf",
    ink: "#0a0a0c",
    inkMuted: "#4a463d",
    primary: "#ffe031",
    primaryInk: "#0a0a0c",
    accent: "#ff2e88",
    accentInk: "#fff9eb",
    cyanReadable: "#0077a8",
    danger: "#c8102e",
    warning: "#b25e00",
    border: "#0a0a0c",
    shadowInk: "4px 4px 0 0 #0a0a0c",
  },
  dark: {
    paper: "#09090b",
    paperRaised: "#121216",
    canvas: "#09090b",
    ink: "#f5efdf",
    inkMuted: "#a8a293",
    primary: "#ff2e88",
    primaryInk: "#fff9eb",
    accent: "#ffe031",
    accentInk: "#0a0a0c",
    cyanReadable: "#00b8f0",
    danger: "#ff5c77",
    warning: "#ffb020",
    border: "#2a2a32",
    shadowInk: "4px 4px 0 0 #000000",
  },
} as const;

export interface ResolvedGenreDna {
  readonly preset: GenreDnaPreset;
  readonly appearance: DesignAppearance;
  readonly motionProfile: MotionProfile;
  readonly palette: RiotModePalette;
  readonly attributes: Readonly<{
    "data-dna": GenreDnaPreset;
    "data-motion-profile": MotionProfile;
  }>;
}

export function resolveGenreDna(
  preset: GenreDnaPreset | undefined,
  appearance: DesignAppearance = "dark",
  motionProfile: MotionProfile = DEFAULT_MOTION_PROFILE,
): ResolvedGenreDna {
  const resolvedPreset =
    preset && (GENRE_DNA_PRESETS as readonly string[]).includes(preset)
      ? preset
      : appearance === "dark"
        ? DEFAULT_DARK_GENRE_DNA
        : DEFAULT_LIGHT_GENRE_DNA;
  return {
    preset: resolvedPreset,
    appearance,
    motionProfile,
    palette: RIOT_PALETTE[appearance],
    attributes: {
      "data-dna": resolvedPreset,
      "data-motion-profile": motionProfile,
    },
  };
}
