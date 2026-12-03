import { describe, it, expect, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { ScopeRadar } from "./ScopeRadar";

describe("ScopeRadar", () => {
  const mockWorkers = [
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
  ];

  const mockData = {
    nodes: [
      {
        id: "node-0",
        label: "llmRouter.ts",
        workerId: "w1-coordinator",
        type: "file" as const,
        violations: false,
        dependencies: [],
      },
      {
        id: "node-1",
        label: "routing.ts",
        workerId: "w1-coordinator",
        type: "file" as const,
        violations: true,
        dependencies: ["node-0"],
      },
    ],
    violations: ["w1-coordinator"],
  };

  const mockOnWorkerSelect = vi.fn();

  it("renders SVG when there are nodes", async () => {
    await using screen = await render(
      <ScopeRadar data={mockData} workers={mockWorkers} onWorkerSelect={mockOnWorkerSelect} />,
    );
    await expect.element(screen.getByRole("img")).toBeInTheDocument();
  });

  it("renders empty state when no nodes", async () => {
    await using screen = await render(
      <ScopeRadar
        data={{ nodes: [], violations: [] }}
        workers={[]}
        onWorkerSelect={mockOnWorkerSelect}
      />,
    );
    await expect.element(screen.getByText("No scope data available")).toBeInTheDocument();
  });

  it("renders legend with file types", async () => {
    await using screen = await render(
      <ScopeRadar data={mockData} workers={mockWorkers} onWorkerSelect={mockOnWorkerSelect} />,
    );
    await expect.element(screen.getByText("Normal File")).toBeInTheDocument();
    await expect.element(screen.getByText("Scope Violation")).toBeInTheDocument();
  });

  it("renders dependency edges", async () => {
    await using screen = await render(
      <ScopeRadar data={mockData} workers={mockWorkers} onWorkerSelect={mockOnWorkerSelect} />,
    );
    await expect.element(screen.getByText("Dependency")).toBeInTheDocument();
  });

  it("renders violation edges with dashed style", async () => {
    await using screen = await render(
      <ScopeRadar data={mockData} workers={mockWorkers} onWorkerSelect={mockOnWorkerSelect} />,
    );
    await expect.element(screen.getByText("Violation Edge")).toBeInTheDocument();
  });
});
