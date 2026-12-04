import { describe, expect, it } from "@effect/vitest";

import { rankIntents, routeWorld, scoreIntent } from "./cognitiveCore.js";

describe("cognitiveCore", () => {
  it("scores lexical grounding and clamps confidence", () => {
    const scored = scoreIntent(
      { id: "a", intent: "repair navigation", confidence: 0.8, signals: ["repair"] },
      { goal: "repair navigation system", tags: ["repair"] },
    );
    expect(scored.score).toBeGreaterThan(0);
    expect(scored.score).toBeLessThanOrEqual(1);
    expect(scoreIntent({ id: "b", intent: "x", confidence: 2 }, {}).score).toBeLessThanOrEqual(1);
  });

  it("ranks intents deterministically", () => {
    const ranked = rankIntents(
      [
        { id: "b", intent: "navigation", confidence: 0.9 },
        { id: "a", intent: "navigation", confidence: 0.9 },
        { id: "c", intent: "other", confidence: 0.1 },
      ],
      { goal: "navigation" },
    );
    expect(ranked.slice(0, 2).map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("routes to preferred worlds and handles empty input", () => {
    const route = routeWorld([{ id: "a", intent: "navigation", confidence: 0.9, score: 0.9 }], {
      preferredWorlds: ["navigation", "general"],
    });
    expect(route?.world).toBe("navigation");
    expect((route?.confidence ?? 0) > 0).toBe(true);
    expect(routeWorld([], {})).toBeNull();
  });
});
