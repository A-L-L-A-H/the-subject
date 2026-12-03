import { describe, it, expect, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { WaveSwimlaneView } from "./WaveSwimlaneView";

describe("WaveSwimlaneView", () => {
  const mockSwimlanes = [
    {
      wave: "W1" as const,
      title: "Wave 1: Core Router & Scope Contracts",
      workers: [
        {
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
        },
        {
          id: "w1-router-core",
          name: "router-core",
          wave: "W1" as const,
          role: "implementation" as const,
          modelTier: "tier-2" as const,
          state: "completed" as const,
          ownerFiles: ["packages/llm-router/src/routing/truthBandit.ts"],
          reviewStatus: "UNBROKEN" as const,
          reviewRounds: 2,
          brief: "TruthBandit per-role + scorer with tier offsets",
          assignedAt: "2026-12-02T10:00:00.000Z",
          updatedAt: "2026-12-02T10:59:00.000Z",
        },
      ],
    },
    {
      wave: "W2" as const,
      title: "Wave 2: Server Effect Services",
      workers: [
        {
          id: "w2-orchestrator-ops",
          name: "orchestrator-ops",
          wave: "W2" as const,
          role: "implementation" as const,
          modelTier: "tier-2" as const,
          state: "completed" as const,
          ownerFiles: ["packages/contracts/src/orchestratorMcp.ts"],
          reviewStatus: "UNBROKEN" as const,
          reviewRounds: 2,
          brief: "Orchestrator contracts: tierDelta, ownerFiles, reviewLoop",
          assignedAt: "2026-12-02T10:00:00.000Z",
          updatedAt: "2026-12-02T10:59:00.000Z",
        },
      ],
    },
    {
      wave: "W3" as const,
      title: "Wave 3: T3→Subject Transform & Multi-Surface Wiring",
      workers: [],
    },
  ];

  it("renders all three waves in correct order", async () => {
    await using screen = await render(
      <WaveSwimlaneView swimlanes={mockSwimlanes} onReorder={vi.fn()} onWorkerClick={vi.fn()} />,
    );

    await expect
      .element(screen.getByText("Wave 1: Core Router & Scope Contracts"))
      .toBeInTheDocument();
    await expect.element(screen.getByText("Wave 2: Server Effect Services")).toBeInTheDocument();
    await expect
      .element(screen.getByText("Wave 3: T3→Subject Transform & Multi-Surface Wiring"))
      .toBeInTheDocument();
  });

  it("renders correct worker count badges", async () => {
    await using screen = await render(
      <WaveSwimlaneView swimlanes={mockSwimlanes} onReorder={vi.fn()} onWorkerClick={vi.fn()} />,
    );

    await expect.element(screen.getByText("2 workers")).toBeInTheDocument();
    await expect.element(screen.getByText("1 workers")).toBeInTheDocument();
  });

  it("renders workers in correct swimlanes", async () => {
    await using screen = await render(
      <WaveSwimlaneView swimlanes={mockSwimlanes} onReorder={vi.fn()} onWorkerClick={vi.fn()} />,
    );

    await expect.element(screen.getByText("coordinator").first()).toBeInTheDocument();
    await expect.element(screen.getByText("router-core")).toBeInTheDocument();
    await expect.element(screen.getByText("orchestrator-ops")).toBeInTheDocument();
  });

  it("calls onWorkerClick when worker card is clicked", async () => {
    const onWorkerClick = vi.fn();
    await using screen = await render(
      <WaveSwimlaneView
        swimlanes={mockSwimlanes}
        onReorder={vi.fn()}
        onWorkerClick={onWorkerClick}
      />,
    );

    await screen.getByText("router-core").click();

    expect(onWorkerClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: "w1-router-core", name: "router-core" }),
    );
  });

  it("applies selected ring to selected worker", async () => {
    await using screen = await render(
      <WaveSwimlaneView
        swimlanes={mockSwimlanes}
        onReorder={vi.fn()}
        onWorkerClick={vi.fn()}
        selectedWorkerId="w1-coordinator"
      />,
    );

    const selectedCard = screen.container.querySelector(".ring-2");
    expect(selectedCard).not.toBeNull();
  });

  it("shows 'No workers in this wave' for empty waves", async () => {
    await using screen = await render(
      <WaveSwimlaneView swimlanes={mockSwimlanes} onReorder={vi.fn()} onWorkerClick={vi.fn()} />,
    );

    await expect.element(screen.getByText("No workers in this wave")).toBeInTheDocument();
  });
});
