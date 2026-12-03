import { describe, it, expect, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { WorkerCardComponent } from "./WorkerCard";

describe("WorkerCardComponent", () => {
  const mockWorker = {
    id: "w1-coordinator",
    name: "coordinator",
    wave: "W1" as const,
    role: "coordinator" as const,
    modelTier: "local" as const,
    state: "running" as const,
    ownerFiles: ["packages/contracts/src/llmRouter.ts"],
    reviewStatus: "UNBROKEN" as const,
    reviewRounds: 2,
    brief: "Dynamic role-relative tiering & offload-first policy",
    assignedAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-02T10:59:00.000Z",
  };

  it("renders worker name and role icon", async () => {
    await using screen = await render(<WorkerCardComponent worker={mockWorker} compact />);
    await expect.element(screen.getByText("coordinator")).toBeInTheDocument();
    await expect.element(screen.getByText("🎯")).toBeInTheDocument();
  });

  it("renders brief text", async () => {
    await using screen = await render(<WorkerCardComponent worker={mockWorker} compact />);
    await expect
      .element(screen.getByText("Dynamic role-relative tiering & offload-first policy"))
      .toBeInTheDocument();
  });

  it("renders state badge with correct icon", async () => {
    await using screen = await render(<WorkerCardComponent worker={mockWorker} compact />);
    await expect.element(screen.getByText("▶️ running")).toBeInTheDocument();
  });

  it("renders review badge when enabled", async () => {
    await using screen = await render(
      <WorkerCardComponent worker={mockWorker} compact showReviewBadge />,
    );
    await expect.element(screen.getByText("UNBROKEN")).toBeInTheDocument();
    await expect.element(screen.getByText("r2")).toBeInTheDocument();
  });

  it("does not render review badge when disabled", async () => {
    await using screen = await render(
      <WorkerCardComponent worker={mockWorker} compact showReviewBadge={false} />,
    );
    await expect.element(screen.getByText("UNBROKEN")).not.toBeInTheDocument();
  });

  it("calls onClick when full card is clicked", async () => {
    const handleClick = vi.fn();
    await using screen = await render(
      <WorkerCardComponent worker={mockWorker} onClick={handleClick} />,
    );
    await screen.getByRole("button").click();
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it("renders owner files count in compact mode and file badges in full mode", async () => {
    await using compactScreen = await render(
      <WorkerCardComponent worker={mockWorker} compact showScopeBadge />,
    );
    await expect.element(compactScreen.getByText("1 files")).toBeInTheDocument();

    await using fullScreen = await render(
      <WorkerCardComponent worker={mockWorker} showScopeBadge />,
    );
    await expect
      .element(fullScreen.getByText("packages/contracts/src/llmRouter.ts"))
      .toBeInTheDocument();
  });

  it("renders model tier badge", async () => {
    await using screen = await render(<WorkerCardComponent worker={mockWorker} compact />);
    await expect.element(screen.getByText("LOCAL")).toBeInTheDocument();
  });
});
