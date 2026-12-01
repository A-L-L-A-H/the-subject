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

export type BrandMarkVariant = "framed" | "monochrome" | "compact";

export type StatusBannerTone = "info" | "warning" | "error" | "success";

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

/**
 * Zine Riot slashed "TS" monogram SVG supporting framed, monochrome, and compact (>=16px) modes.
 */
export function BrandMark(props: {
  readonly size?: number | undefined;
  readonly variant?: BrandMarkVariant | undefined;
  readonly className?: string | undefined;
  readonly title?: string | undefined;
}) {
  const size = props.size ?? 24;
  const variant = props.variant ?? "framed";
  const showFrame = variant !== "compact";
  const slashOpacity = variant === "monochrome" ? 0.5 : 0.35;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-label={props.title ?? "The Subject"}
      className={props.className}
    >
      {showFrame ? (
        <rect x="2" y="2" width="28" height="28" rx="1" stroke="currentColor" strokeWidth="2.5" />
      ) : null}
      <path d="M2 27L27 2" stroke="currentColor" strokeWidth="1.5" strokeOpacity={slashOpacity} />
      <path
        d="M6.5 9H17.5V12.5H13.5V23H10.5V12.5H6.5V9ZM19.5 9H25.5V12H20.5C19.8 12 19.3 12.5 19.3 13.1C19.3 13.7 19.8 14.2 20.5 14.2H23.2C25 14.2 26.2 15.4 26.2 17.4C26.2 19.5 24.9 21 23 21H17.5V18H22.7C23.3 18 23.8 17.5 23.8 16.9C23.8 16.3 23.3 15.8 22.7 15.8H20C18.2 15.8 17 14.6 17 12.6C17 10.6 18.1 9 19.5 9Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Horizontal brand lockup combining BrandMark, display wordmark, and optional stage/channel tag.
 */
export function BrandWordmark(props: {
  readonly markSize?: number | undefined;
  readonly stageLabel?: string | undefined;
  readonly className?: string | undefined;
}) {
  const markSize = props.markSize ?? 24;
  const containerStyle: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: "var(--ts-space-2, 8px)",
    color: "var(--ts-fg, var(--ts-ink))",
  };
  const labelStyle: CSSProperties = {
    fontFamily: "var(--ts-font-display)",
    fontSize: "var(--ts-text-md, 1rem)",
    fontWeight: 700,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    lineHeight: 1,
  };
  return (
    <span className={props.className} style={containerStyle}>
      <BrandMark size={markSize} />
      <span style={labelStyle}>The Subject</span>
      {props.stageLabel ? <RiotBadge tone="primary">{props.stageLabel}</RiotBadge> : null}
    </span>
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
    fontSize: "var(--ts-text-xs, 11px)",
    fontWeight: 700,
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
    borderRadius: "var(--ts-badge-radius, var(--ts-radius, 2px))",
  };
  return (
    <span className={props.className} style={style}>
      {props.children}
    </span>
  );
}

export type MetricTileAccent = "primary" | "accent" | "cyan" | "success";

/**
 * Editorial stat tile ported from mw-design: display-font value, uppercase label, ink border.
 * Presentation only — callers own metric meaning, loading, and error states.
 */
export function MetricTile(props: {
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly detail?: ReactNode | undefined;
  readonly icon?: ReactNode | undefined;
  readonly accent?: MetricTileAccent | undefined;
  readonly className?: string | undefined;
}) {
  const accentBorder =
    props.accent === "accent"
      ? "var(--ts-accent)"
      : props.accent === "cyan"
        ? "var(--ts-cyan)"
        : props.accent === "success"
          ? "var(--ts-status-success, var(--ts-primitive-green-700))"
          : "var(--ts-primary)";
  const tileStyle: CSSProperties = {
    display: "grid",
    minWidth: 0,
    gap: "var(--ts-space-1, 4px)",
    padding: "var(--ts-space-3, 12px)",
    backgroundColor: "var(--ts-surface-elevated, var(--ts-paper-raised))",
    color: "var(--ts-fg, var(--ts-ink))",
    border: "var(--ts-border-width, 2px) solid var(--ts-ink)",
    borderLeft: `4px solid ${accentBorder}`,
    borderRadius: "var(--ts-radius, 2px)",
  };
  const headingStyle: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "var(--ts-space-2, 8px)",
  };
  const labelStyle: CSSProperties = {
    margin: 0,
    fontFamily: "var(--ts-font-display)",
    fontSize: "var(--ts-text-sm, 0.75rem)",
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
  };
  const valueStyle: CSSProperties = {
    overflowWrap: "anywhere",
    fontFamily: "var(--ts-font-display)",
    fontSize: "clamp(1.25rem, 3vw, 1.75rem)",
    fontWeight: 700,
    lineHeight: 0.95,
  };
  const detailStyle: CSSProperties = {
    margin: 0,
    fontFamily: "var(--ts-font-sans)",
    fontSize: "var(--ts-text-xs, 0.6875rem)",
    color: "var(--ts-fg-muted, var(--ts-ink-muted))",
  };
  return (
    <article className={props.className} style={tileStyle}>
      <div style={headingStyle}>
        <p style={labelStyle}>{props.label}</p>
        {props.icon ? (
          <span aria-hidden="true" style={{ display: "inline-flex" }}>
            {props.icon}
          </span>
        ) : null}
      </div>
      <strong style={valueStyle}>{props.value}</strong>
      {props.detail ? <p style={detailStyle}>{props.detail}</p> : null}
    </article>
  );
}

export type PaperNoteAccent = "primary" | "cyan" | "accent";

/**
 * Editorial callout note ported from mw-design. Its words remain selectable HTML and its
 * shape stays non-interactive. The subtle rotation is a one-time static transform, never
 * a continuous animation.
 */
export function PaperNote(props: {
  readonly children: ReactNode;
  readonly accent?: PaperNoteAccent | undefined;
  readonly rotation?: "none" | "subtle" | undefined;
  readonly className?: string | undefined;
}) {
  const accentColor =
    props.accent === "cyan"
      ? "var(--ts-cyan)"
      : props.accent === "accent"
        ? "var(--ts-accent)"
        : "var(--ts-primary)";
  const style: CSSProperties = {
    display: "inline-block",
    maxWidth: "24rem",
    padding: "var(--ts-space-3, 12px) var(--ts-space-4, 16px)",
    backgroundColor: "var(--ts-surface-elevated, var(--ts-paper-raised))",
    color: "var(--ts-fg, var(--ts-ink))",
    border: "var(--ts-border-hairline, 1px) solid var(--ts-ink)",
    borderBottom: `4px solid ${accentColor}`,
    boxShadow: "3px 3px 0 0 var(--ts-shadow-color, var(--ts-ink))",
    fontFamily: "var(--ts-font-sans)",
    fontSize: "var(--ts-text-md, 1rem)",
    lineHeight: "var(--ts-leading-tight, 1.15)",
    transform: props.rotation === "subtle" ? "rotate(-0.5deg)" : undefined,
  };
  return (
    <aside className={props.className} style={style}>
      {props.children}
    </aside>
  );
}

export type ArtworkFrameShape = "landscape" | "portrait" | "square";

/**
 * Media figure frame ported from mw-design; callers provide optimized images and
 * accurate alt text.
 */
export function ArtworkFrame(props: {
  readonly children: ReactNode;
  readonly shape?: ArtworkFrameShape | undefined;
  readonly caption?: ReactNode | undefined;
  readonly surface?: "ink" | "paper" | undefined;
  readonly className?: string | undefined;
}) {
  const shape = props.shape ?? "landscape";
  const ratio =
    shape === "portrait" ? "3 / 4" : shape === "square" ? "1 / 1" : "16 / 9";
  const frameStyle: CSSProperties = {
    position: "relative",
    width: "9rem",
    maxWidth: "100%",
    overflow: "hidden",
    aspectRatio: ratio,
    backgroundColor:
      props.surface === "paper"
        ? "var(--ts-paper)"
        : "var(--ts-surface, var(--ts-paper))",
    border: "var(--ts-border-width, 2px) solid var(--ts-ink)",
  };
  const mediaStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    display: "flex",
  };
  const captionStyle: CSSProperties = {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    padding: "var(--ts-space-2, 8px) var(--ts-space-3, 12px)",
    backgroundColor: "var(--ts-ink)",
    color: "var(--ts-paper)",
    fontFamily: "var(--ts-font-display)",
    fontSize: "var(--ts-text-xs, 0.6875rem)",
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
  };
  return (
    <figure className={props.className} style={frameStyle}>
      <div style={mediaStyle}>{props.children}</div>
      {props.caption ? <figcaption style={captionStyle}>{props.caption}</figcaption> : null}
    </figure>
  );
}

export function InkPanel(props: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  const style: CSSProperties = {
    backgroundColor: "var(--ts-panel-bg, var(--ts-paper-raised))",
    color: "var(--ts-fg, var(--ts-ink))",
    border: "var(--ts-panel-border, var(--ts-border-width, 2px) solid var(--ts-ink))",
    boxShadow: "var(--ts-panel-shadow, var(--ts-shadow-ink))",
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

/**
 * Editorial numbered chapter header (e.g. "01 // ENVIRONMENT") with a hairline divider rule.
 */
export function SectionStamp(props: {
  readonly index: string;
  readonly label: string;
  readonly className?: string | undefined;
}) {
  const rowStyle: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "var(--ts-space-2, 8px)",
    fontFamily: "var(--ts-font-mono)",
    fontSize: "var(--ts-text-xs, 0.6875rem)",
    fontWeight: 700,
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
    color: "var(--ts-fg-muted, var(--ts-ink-muted))",
  };
  const ruleStyle: CSSProperties = {
    flex: 1,
    height: "var(--ts-border-hairline, 1px)",
    backgroundColor: "var(--ts-grid-line)",
  };
  return (
    <div className={props.className} style={rowStyle}>
      <span>{`${props.index} // ${props.label}`}</span>
      <span aria-hidden="true" style={ruleStyle} />
    </div>
  );
}

/**
 * Tactile keyboard shortcut cap rendered in monospace with hairline structural framing.
 */
export function KeycapHint(props: {
  readonly keys: string;
  readonly className?: string | undefined;
}) {
  const style: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    padding: "1px 6px",
    backgroundColor: "var(--ts-keycap-bg, var(--ts-paper-raised))",
    color: "var(--ts-fg, var(--ts-ink))",
    border: "var(--ts-keycap-border, 1px solid var(--ts-ink))",
    borderRadius: "var(--ts-radius, 2px)",
    fontFamily: "var(--ts-font-mono)",
    fontSize: "var(--ts-text-xs, 0.6875rem)",
    fontWeight: 600,
    lineHeight: 1.4,
  };
  return (
    <kbd className={props.className} style={style}>
      {props.keys}
    </kbd>
  );
}

/**
 * Exposed-grid cockpit pane container for sidebars, inspectors, and dense workspaces.
 */
export function PaneFrame(props: {
  readonly title?: string | undefined;
  readonly headerAction?: ReactNode | undefined;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  const frameStyle = {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    colorScheme: "dark",
    backgroundColor: "var(--ts-surface, var(--ts-paper))",
    color: "var(--ts-fg, var(--ts-ink))",
    border: "var(--ts-border-hairline, 1px) solid var(--ts-grid-line)",
    borderRadius: "var(--ts-radius, 2px)",
    "--foreground": "var(--ts-fg, var(--ts-ink))",
    "--color-foreground": "var(--ts-fg, var(--ts-ink))",
    "--contrast-foreground": "var(--ts-fg, var(--ts-ink))",
    "--muted-foreground": "var(--ts-fg-muted, var(--ts-ink-muted))",
    "--color-muted-foreground": "var(--ts-fg-muted, var(--ts-ink-muted))",
    "--contrast-muted-foreground": "var(--ts-fg-muted, var(--ts-ink-muted))",
    "--color-placeholder": "var(--ts-fg-muted, var(--ts-ink-muted))",
    "--color-secondary-label": "var(--ts-fg-muted, var(--ts-ink-muted))",
    "--color-icon-muted": "var(--ts-fg-muted, var(--ts-ink-muted))",
    "--background": "var(--ts-surface, var(--ts-paper))",
    "--color-background": "var(--ts-surface, var(--ts-paper))",
    "--muted": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--color-muted": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--card": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--color-card": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--card-foreground": "var(--ts-fg, var(--ts-ink))",
    "--color-card-foreground": "var(--ts-fg, var(--ts-ink))",
    "--secondary": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--color-secondary": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--secondary-foreground": "var(--ts-fg, var(--ts-ink))",
    "--color-secondary-foreground": "var(--ts-fg, var(--ts-ink))",
    "--accent": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--color-accent": "var(--ts-surface-elevated, var(--ts-paper-raised))",
    "--accent-foreground": "var(--ts-fg, var(--ts-ink))",
    "--color-accent-foreground": "var(--ts-fg, var(--ts-ink))",
    "--border": "var(--ts-grid-line)",
    "--color-border": "var(--ts-grid-line)",
    "--input": "var(--ts-border, var(--ts-grid-line))",
    "--color-input": "var(--ts-border, var(--ts-grid-line))",
  } as CSSProperties;
  const headerStyle: CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "var(--ts-space-2, 8px)",
    minWidth: 0,
    padding: "var(--ts-space-2, 8px) var(--ts-space-3, 12px)",
    borderBottom: "var(--ts-border-hairline, 1px) solid var(--ts-grid-line)",
    fontFamily: "var(--ts-font-mono)",
    fontSize: "var(--ts-text-xs, 0.6875rem)",
    fontWeight: 700,
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
  };
  const bodyStyle: CSSProperties = {
    minWidth: 0,
  };
  return (
    <section className={props.className ? `dark ${props.className}` : "dark"} style={frameStyle}>
      {props.title || props.headerAction ? (
        <header style={headerStyle}>
          <span>{props.title ?? ""}</span>
          {props.headerAction ?? null}
        </header>
      ) : null}
      <div style={bodyStyle}>{props.children}</div>
    </section>
  );
}

/**
 * Intentional Zine Riot empty state replacing generic SaaS blank illustrations.
 */
export function EmptyZineState(props: {
  readonly stampIndex: string;
  readonly stampLabel: string;
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode | undefined;
  readonly className?: string | undefined;
}) {
  const bodyStyle: CSSProperties = {
    padding: "var(--ts-space-6, 24px)",
    display: "flex",
    flexDirection: "column",
    gap: "var(--ts-space-3, 12px)",
  };
  const headingStyle: CSSProperties = {
    margin: 0,
    fontFamily: "var(--ts-font-sans)",
    fontSize: "var(--ts-text-lg, 1.25rem)",
    fontWeight: 700,
    color: "var(--ts-fg, var(--ts-ink))",
  };
  const copyStyle: CSSProperties = {
    margin: 0,
    fontFamily: "var(--ts-font-sans)",
    fontSize: "var(--ts-text-base, 0.875rem)",
    lineHeight: "var(--ts-leading-normal, 1.45)",
    color: "var(--ts-fg-muted, var(--ts-ink-muted))",
  };
  return (
    <InkPanel className={props.className}>
      <div style={bodyStyle}>
        <SectionStamp index={props.stampIndex} label={props.stampLabel} />
        <h3 style={headingStyle}>{props.title}</h3>
        <p style={copyStyle}>{props.description}</p>
        {props.action ? <div>{props.action}</div> : null}
      </div>
    </InkPanel>
  );
}

/**
 * High-contrast status banner for runtime feedback, error recovery, and permission gates.
 */
export function StatusBanner(props: {
  readonly tone: StatusBannerTone;
  readonly title: string;
  readonly message: string;
  readonly recoveryHint?: string | undefined;
  readonly className?: string | undefined;
}) {
  const accentColor =
    props.tone === "error"
      ? "var(--ts-status-error)"
      : props.tone === "warning"
        ? "var(--ts-status-warning)"
        : props.tone === "success"
          ? "var(--ts-status-success)"
          : "var(--ts-status-info)";
  const style: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: "var(--ts-space-1, 4px)",
    padding: "var(--ts-space-3, 12px) var(--ts-space-4, 16px)",
    backgroundColor: "var(--ts-surface-elevated, var(--ts-paper-raised))",
    color: "var(--ts-fg, var(--ts-ink))",
    border: "var(--ts-border-hairline, 1px) solid var(--ts-border, var(--ts-ink))",
    borderLeftWidth: "6px",
    borderLeftColor: accentColor,
    borderRadius: "var(--ts-radius, 2px)",
  };
  const titleStyle: CSSProperties = {
    fontFamily: "var(--ts-font-mono)",
    fontSize: "var(--ts-text-xs, 0.6875rem)",
    fontWeight: 700,
    letterSpacing: "var(--ts-label-tracking, 0.14em)",
    textTransform: "uppercase",
    color: accentColor,
  };
  const codeStyle: CSSProperties = {
    fontFamily: "var(--ts-font-mono)",
    fontSize: "var(--ts-text-sm, 0.75rem)",
    color: "var(--ts-fg, var(--ts-ink))",
  };
  return (
    <div role="status" className={props.className} style={style}>
      <span style={titleStyle}>{props.title}</span>
      <span>{props.message}</span>
      {props.recoveryHint ? <code style={codeStyle}>{props.recoveryHint}</code> : null}
    </div>
  );
}
