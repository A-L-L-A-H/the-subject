import { describe, expect, it } from "vite-plus/test";
import { applyGenreDna, BrandMark, GenreDnaBadge, InkPanel, RiotBadge } from "./index.tsx";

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
    const panel = InkPanel({ children: "cockpit" });
    const badge = RiotBadge({ children: "SELF-HOST" });
    const dna = GenreDnaBadge({ preset: "zine-riot" });

    expect(mark.props.width).toBe(20);
    expect(panel.props.style.boxShadow).toBe("var(--ts-shadow-ink)");
    expect(badge.props.children).toBe("SELF-HOST");
    expect(badge.props.style.color).toBe("var(--ts-primary-ink, #0a0a0c)");
    expect(dna.props.children).toBe("zine-riot");
  });
});
