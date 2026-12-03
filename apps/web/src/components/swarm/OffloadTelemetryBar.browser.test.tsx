import { describe, it, expect } from "vite-plus/test";
import { render } from "../../../test/render";
import { OffloadTelemetryBar } from "./OffloadTelemetryBar";

describe("OffloadTelemetryBar", () => {
  const mockTelemetry = {
    groupLatencyMs: 42,
    neverStuckLatencyMs: 18,
    localRouterDiscoveries: 3,
    offloadRatioPercent: 73.5,
    tokenSavingsEstimate: 2847000,
    routerHealth: "healthy" as const,
    lastUpdated: "2026-12-02T10:59:00.000Z",
  };

  it("renders router health indicator with correct color", async () => {
    await using screen = await render(<OffloadTelemetryBar telemetry={mockTelemetry} />);
    await expect.element(screen.getByText("Magpie Router:")).toBeInTheDocument();
    await expect.element(screen.getByText("Healthy")).toBeInTheDocument();
    const healthDot = screen.container.querySelector(".bg-emerald-500");
    expect(healthDot).not.toBeNull();
  });

  it("renders latency metrics", async () => {
    await using screen = await render(<OffloadTelemetryBar telemetry={mockTelemetry} />);
    await expect.element(screen.getByText("42ms")).toBeInTheDocument();
    await expect.element(screen.getByText("18ms")).toBeInTheDocument();
    await expect.element(screen.getByText("group latency")).toBeInTheDocument();
    await expect.element(screen.getByText("never-stuck")).toBeInTheDocument();
  });

  it("renders local router discoveries", async () => {
    await using screen = await render(<OffloadTelemetryBar telemetry={mockTelemetry} />);
    await expect.element(screen.getByText("3")).toBeInTheDocument();
    await expect.element(screen.getByText("local routers discovered")).toBeInTheDocument();
  });

  it("renders offload ratio progress bar", async () => {
    await using screen = await render(<OffloadTelemetryBar telemetry={mockTelemetry} />);
    await expect.element(screen.getByText("73.5%")).toBeInTheDocument();
    await expect.element(screen.getByText("offload ratio")).toBeInTheDocument();
  });

  it("renders token savings estimate", async () => {
    await using screen = await render(<OffloadTelemetryBar telemetry={mockTelemetry} />);
    await expect.element(screen.getByText("2,847,000")).toBeInTheDocument();
    await expect.element(screen.getByText("tokens saved")).toBeInTheDocument();
  });

  it("shows degraded health correctly", async () => {
    const degradedTelemetry = { ...mockTelemetry, routerHealth: "degraded" as const };
    await using screen = await render(<OffloadTelemetryBar telemetry={degradedTelemetry} />);
    await expect.element(screen.getByText("Degraded")).toBeInTheDocument();
    const healthDot = screen.container.querySelector(".bg-amber-500");
    expect(healthDot).not.toBeNull();
  });

  it("shows down health correctly", async () => {
    const downTelemetry = { ...mockTelemetry, routerHealth: "down" as const };
    await using screen = await render(<OffloadTelemetryBar telemetry={downTelemetry} />);
    await expect.element(screen.getByText("Down")).toBeInTheDocument();
    const healthDot = screen.container.querySelector(".bg-red-500");
    expect(healthDot).not.toBeNull();
  });
});
