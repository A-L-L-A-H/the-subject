import { describe, it, expect } from "vite-plus/test";
import { render } from "../../../test/render";
import { UnbrokenBadge, WorkerReviewBadge } from "./UnbrokenBadge";

describe("UnbrokenBadge", () => {
  it("renders 'No Review' when verdict is null", async () => {
    await using screen = await render(<UnbrokenBadge verdict={null} rounds={0} />);
    await expect.element(screen.getByText("No Review")).toBeInTheDocument();
  });

  it("renders UNBROKEN with r1 badge for 1 round", async () => {
    await using screen = await render(<UnbrokenBadge verdict="UNBROKEN" rounds={1} />);
    await expect.element(screen.getByText("UNBROKEN")).toBeInTheDocument();
    await expect.element(screen.getByText("Round 1")).toBeInTheDocument();
  });

  it("renders UNBROKEN with r2 badge for 2 rounds", async () => {
    await using screen = await render(<UnbrokenBadge verdict="UNBROKEN" rounds={2} />);
    await expect.element(screen.getByText("UNBROKEN")).toBeInTheDocument();
    await expect.element(screen.getByText("Round 2")).toBeInTheDocument();
    await expect.element(screen.getByText("r2 reached")).toBeInTheDocument();
  });

  it("renders REJECT with red variant", async () => {
    await using screen = await render(<UnbrokenBadge verdict="REJECT" rounds={1} />);
    await expect.element(screen.getByText("REJECT")).toBeInTheDocument();
  });

  it("renders BLOCKED with warning variant", async () => {
    await using screen = await render(<UnbrokenBadge verdict="BLOCKED" rounds={1} />);
    await expect.element(screen.getByText("BLOCKED")).toBeInTheDocument();
  });

  it("renders compact mode with round counter", async () => {
    await using screen = await render(<UnbrokenBadge verdict="UNBROKEN" rounds={2} compact />);
    await expect.element(screen.getByText("UNBROKEN")).toBeInTheDocument();
    await expect.element(screen.getByText("r2")).toBeInTheDocument();
  });

  it("renders WorkerReviewBadge with worker data", async () => {
    const worker = {
      id: "w1",
      name: "test-worker",
      wave: "W1" as const,
      role: "implementation" as const,
      modelTier: "tier-2" as const,
      state: "completed" as const,
      ownerFiles: [],
      reviewStatus: "UNBROKEN" as const,
      reviewRounds: 2,
      brief: "Test brief",
      assignedAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:59:00.000Z",
    };
    await using screen = await render(<WorkerReviewBadge worker={worker} />);
    await expect.element(screen.getByText("UNBROKEN")).toBeInTheDocument();
    await expect.element(screen.getByText("r2")).toBeInTheDocument();
  });
});
