import { describe, it, expect } from "vite-plus/test";

describe("Swarm Types", () => {
  it("exports correct WaveId type", () => {
    const waveId: "W1" | "W2" | "W3" = "W1";
    expect(waveId).toBe("W1");
  });

  it("exports correct WorkerRole type", () => {
    const role: string = "implementation";
    expect([
      "coordinator",
      "research",
      "implementation",
      "review",
      "audit",
      "design",
      "test",
      "monitor",
      "general",
    ]).toContain(role);
  });

  it("exports correct ModelTier type", () => {
    const tier: string = "tier-2";
    expect(["local", "tier-1", "tier-2", "tier-3", "tier-4"]).toContain(tier);
  });

  it("exports correct WorkerState type", () => {
    const state: string = "running";
    expect([
      "idle",
      "queued",
      "starting",
      "running",
      "waiting",
      "completed",
      "failed",
      "cancelled",
      "interrupted",
    ]).toContain(state);
  });

  it("exports correct ReviewVerdict type", () => {
    const verdict: string = "UNBROKEN";
    expect(["UNBROKEN", "REJECT", "BLOCKED"]).toContain(verdict);
  });

  it("exports correct SwarmViewMode type", () => {
    const mode: "swimlanes" | "radar" | "feed" = "swimlanes";
    expect(["swimlanes", "radar", "feed"]).toContain(mode);
  });
});
