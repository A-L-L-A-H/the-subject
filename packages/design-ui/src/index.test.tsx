import { describe, expect, it } from "vite-plus/test";
import {
  applyGenreDna,
  ArtworkFrame,
  BrandMark,
  BrandWordmark,
  EmptyZineState,
  GenreDnaBadge,
  InkPanel,
  KeycapHint,
  MetricTile,
  PaneFrame,
  PaperNote,
  RiotBadge,
  SectionStamp,
  StatusBanner,
} from "./index.tsx";

describe("@thesubject/design-ui", () => {
  it("applies DNA and subtle motion profile attributes cleanly and safely on SSR", () => {
    const attrs = new Map<string, string>();
    const target = {
      setAttribute: (name: string, value: string) => {
        attrs.set(name, value);
      },
    };
    const resolved = applyGenreDna(target, "tactical-hud", "subtle");
    expect(resolved.preset).toBe("tactical-hud");
    expect(attrs.get("data-dna")).toBe("tactical-hud");
    expect(attrs.get("data-motion-profile")).toBe("subtle");

    expect(() => applyGenreDna(null, "zine-riot", "none")).not.toThrow();
  });

  it("creates static elements without continuous animation classes", () => {
    const mark = BrandMark({ size: 20 });
    const compactMark = BrandMark({ size: 16, variant: "compact" });
    const wordmark = BrandWordmark({ stageLabel: "BETA" });
    const panel = InkPanel({ children: "cockpit" });
    const badge = RiotBadge({ children: "SELF-HOST" });
    const dna = GenreDnaBadge({ preset: "zine-riot" });
    const stamp = SectionStamp({ index: "01", label: "ENVIRONMENT" });
    const keycap = KeycapHint({ keys: "Ctrl+K" });
    const pane = PaneFrame({ title: "TIMELINE", children: "content" });
    const empty = EmptyZineState({
      stampIndex: "01",
      stampLabel: "THREADS",
      title: "No active threads",
      description: "Spawn a worktree thread to begin.",
    });
    const banner = StatusBanner({
      tone: "error",
      title: "HOST UNREACHABLE",
      message: "Check local daemon status.",
      recoveryHint: "thesubject doctor",
    });

    expect(mark.props.width).toBe(20);
    expect(compactMark.props.children[0]).toBeNull();
    expect(wordmark.props.style.display).toBe("inline-flex");
    expect(panel.props.style.boxShadow).toBe("var(--ts-panel-shadow, var(--ts-shadow-ink))");
    expect(badge.props.children).toBe("SELF-HOST");
    expect(badge.props.style.color).toBe("var(--ts-primary-ink, #0a0a0c)");
    expect(dna.props.children).toBe("zine-riot");
    expect(stamp.props.children[0].props.children).toBe("01 // ENVIRONMENT");
    expect(keycap.props.children).toBe("Ctrl+K");
    expect(pane.type).toBe("section");
    expect(empty.type).toBe(InkPanel);
    expect(banner.props.role).toBe("status");
  });

  it("ports mw-design visuals without continuous animation classes", () => {
    const tile = MetricTile({ label: "RUNS", value: "12", detail: "last hour" });
    const tileAccent = MetricTile({ label: "LATENCY", value: "4ms", accent: "cyan" });
    const note = PaperNote({ children: "hand-off note" });
    const noteAccent = PaperNote({ children: "pinned", accent: "cyan" });
    const noteFlat = PaperNote({ children: "flat", rotation: "none" });
    const frame = ArtworkFrame({ children: "img", caption: "SCHEMA" });
    const portrait = ArtworkFrame({ children: "img", shape: "portrait" });

    expect(tile.type).toBe("article");
    expect(tile.props.style.borderLeft).toBe("4px solid var(--ts-primary)");
    expect(tileAccent.props.style.borderLeft).toBe("4px solid var(--ts-cyan)");
    expect(note.type).toBe("aside");
    expect(note.props.style.borderBottom).toBe("4px solid var(--ts-primary)");
    expect(noteAccent.props.style.borderBottom).toBe("4px solid var(--ts-cyan)");
    expect(noteFlat.props.style.transform).toBeUndefined();
    expect(frame.type).toBe("figure");
    expect(frame.props.style.aspectRatio).toBe("16 / 9");
    expect(portrait.props.style.aspectRatio).toBe("3 / 4");
  });
});
