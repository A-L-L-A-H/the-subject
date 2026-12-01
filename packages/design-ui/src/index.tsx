import {
  DEFAULT_DARK_GENRE_DNA,
  DEFAULT_MOTION_PROFILE,
  resolveGenreDna,
  type DesignAppearance,
  type GenreDnaPreset,
  type MotionProfile,
} from "@thesubject/design-tokens";
import type { CSSProperties, ReactNode } from "react";

export interface DnaRootTarget {
  setAttribute: (name: string, value: string) => void;
}

/**
 * Applies data-dna and data-motion-profile attributes on the host root element safely (SSR-safe).
 */
export function applyGenreDna(
  root: DnaRootTarget | null | undefined,
  preset: GenreDnaPreset = DEFAULT_DARK_GENRE_DNA,
  motionProfile: MotionProfile = DEFAULT_MOTION_PROFILE,
  appearance: DesignAppearance = preset === "zine-riot" || preset === "cozy-story"
    ? "light"
    : "dark",
) {
  const resolved = resolveGenreDna(preset, appearance, motionProfile);
  if (root) {
    root.setAttribute("data-dna", resolved.attributes["data-dna"]);
    root.setAttribute("data-motion-profile", resolved.attributes["data-motion-profile"]);
  }
  return resolved;
}

export function BrandMark(props: {
  readonly size?: number | undefined;
  readonly className?: string | undefined;
  readonly title?: string | undefined;
}) {
  const size = props.size ?? 24;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-label={props.title ?? "The Subject"}
      className={props.className}
    >
      <rect x="2" y="2" width="28" height="28" rx="1" stroke="currentColor" strokeWidth="2.5" />
      <path d="M2 27L27 2" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.35" />
      <path
        d="M6.5 9H17.5V12.5H13.5V23H10.5V12.5H6.5V9ZM19.5 9H25.5V12H20.5C19.8 12 19.3 12.5 19.3 13.1C19.3 13.7 19.8 14.2 20.5 14.2H23.2C25 14.2 26.2 15.4 26.2 17.4C26.2 19.5 24.9 21 23 21H17.5V18H22.7C23.3 18 23.8 17.5 23.8 16.9C23.8 16.3 23.3 15.8 22.7 15.8H20C18.2 15.8 17 14.6 17 12.6C17 10.6 18.1 9 19.5 9Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function RiotBadge(props: {
  readonly children: ReactNode;
  readonly tone?: "primary" | "accent" | "cyan" | undefined;
  readonly className?: string | undefined;
}) {
  const bgVar =
    props.tone === "accent"
      ? "var(--ts-accent)"
      : props.tone === "cyan"
        ? "var(--ts-cyan)"
        : "var(--ts-primary)";
  const fgVar =
    props.tone === "accent"
      ? "var(--ts-accent-ink, #fff9eb)"
      : props.tone === "cyan"
        ? "#fff9eb"
        : "var(--ts-primary-ink, #0a0a0c)";
  const style: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 8px",
    border: "var(--ts-border-width, 2px) solid var(--ts-ink)",
    backgroundColor: bgVar,
    color: fgVar,
    fontFamily: "var(--ts-font-mono)",
    fontSize: "11px",
    fontWeight: 700,
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
    borderRadius: "var(--ts-radius, 2px)",
  };
  return (
    <span className={props.className} style={style}>
      {props.children}
    </span>
  );
}

export function InkPanel(props: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  const style: CSSProperties = {
    backgroundColor: "var(--ts-paper-raised)",
    color: "var(--ts-ink)",
    border: "var(--ts-border-width, 2px) solid var(--ts-ink)",
    boxShadow: "var(--ts-shadow-ink)",
    borderRadius: "var(--ts-radius, 2px)",
    transition: "border-color var(--ts-motion-duration, 140ms) var(--ts-motion-ease)",
  };
  return (
    <div className={props.className} style={style}>
      {props.children}
    </div>
  );
}

export function GenreDnaBadge(props: {
  readonly preset?: GenreDnaPreset | undefined;
  readonly className?: string | undefined;
}) {
  const preset = props.preset ?? DEFAULT_DARK_GENRE_DNA;
  return (
    <RiotBadge tone="accent" className={props.className}>
      {preset}
    </RiotBadge>
  );
}
