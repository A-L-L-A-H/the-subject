import { describe, it, expect, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { TelegraphicFeed, TelegraphicSideDrawer } from "./TelegraphicFeed";

describe("TelegraphicFeed", () => {
  const mockEntries = [
    {
      seq: 1,
      agent: "coordinator",
      status: "running" as const,
      delta: "Wave 1 dispatched: router-core, green-anchor, reviewer",
      timestamp: "2026-12-02T10:00:00.000Z",
    },
    {
      seq: 2,
      agent: "router-core",
      status: "completed" as const,
      delta: "Implemented roleTierOffsets in LlmRouterAutoPolicy schema",
      timestamp: "2026-12-02T10:01:40.000Z",
      fullDiff:
        "+export const LlmRouterAutoPolicy = Schema.Struct({\n  roleTierOffsets: Schema.optional(Schema.Record(Schema.String, Schema.Number)),\n})",
      testOutput: "PASS packages/contracts/src/llmRouter.test.ts",
    },
    {
      seq: 3,
      agent: "reviewer",
      status: "completed" as const,
      delta: "Zero-trust review round 1: 5 attack vectors probed, 0 blockers",
      timestamp: "2026-12-02T10:05:00.000Z",
      attackVectors: ["Tier confusion", "Offload bypass", "Role escalation"],
    },
  ];

  it("renders all entries in reverse order (newest first)", async () => {
    await using screen = await render(
      <TelegraphicFeed entries={mockEntries} onSelectEntry={vi.fn()} onWorkerSelect={vi.fn()} />,
    );

    await expect.element(screen.getByText("#3")).toBeInTheDocument();
    await expect.element(screen.getByText("#2")).toBeInTheDocument();
    await expect.element(screen.getByText("#1")).toBeInTheDocument();

    const seqs = Array.from(screen.container.querySelectorAll("span.font-mono")).map((el) =>
      el.textContent?.trim(),
    );
    expect(seqs).toEqual(["#3", "#2", "#1"]);
  });

  it("renders agent name as clickable button", async () => {
    await using screen = await render(
      <TelegraphicFeed entries={mockEntries} onSelectEntry={vi.fn()} onWorkerSelect={vi.fn()} />,
    );

    await expect
      .element(screen.getByRole("button", { name: /Select worker coordinator/i }))
      .toBeInTheDocument();
  });

  it("renders status badge with correct icon", async () => {
    await using screen = await render(
      <TelegraphicFeed entries={mockEntries} onSelectEntry={vi.fn()} onWorkerSelect={vi.fn()} />,
    );

    await expect.element(screen.getByText("▶️ running")).toBeInTheDocument();
    await expect.element(screen.getByText("✅ completed").first()).toBeInTheDocument();
  });

  it("calls onSelectEntry when entry row is clicked", async () => {
    const onSelectEntry = vi.fn();
    await using screen = await render(
      <TelegraphicFeed
        entries={mockEntries}
        onSelectEntry={onSelectEntry}
        onWorkerSelect={vi.fn()}
      />,
    );

    await screen.getByText("Implemented roleTierOffsets in LlmRouterAutoPolicy schema").click();

    expect(onSelectEntry).toHaveBeenCalledWith(
      expect.objectContaining({ seq: 2, agent: "router-core" }),
    );
  });

  it("calls onWorkerSelect when agent name is clicked", async () => {
    const onWorkerSelect = vi.fn();
    await using screen = await render(
      <TelegraphicFeed
        entries={mockEntries}
        onSelectEntry={vi.fn()}
        onWorkerSelect={onWorkerSelect}
      />,
    );

    await screen.getByRole("button", { name: /Select worker coordinator/i }).click();

    expect(onWorkerSelect).toHaveBeenCalledWith("coordinator");
  });

  it("shows 'Details' indicator when entry has expanded data", async () => {
    await using screen = await render(
      <TelegraphicFeed entries={mockEntries} onSelectEntry={vi.fn()} onWorkerSelect={vi.fn()} />,
    );

    await expect.element(screen.getByText("▸ Details").first()).toBeInTheDocument();
  });

  it("renders empty state when no entries", async () => {
    await using screen = await render(
      <TelegraphicFeed entries={[]} onSelectEntry={vi.fn()} onWorkerSelect={vi.fn()} />,
    );
    await expect.element(screen.getByText("No telegraphic entries yet")).toBeInTheDocument();
  });
});

describe("TelegraphicSideDrawer", () => {
  const mockEntry = {
    seq: 2,
    agent: "router-core",
    status: "completed" as const,
    delta: "Implemented roleTierOffsets in LlmRouterAutoPolicy schema",
    timestamp: "2026-12-02T10:01:40.000Z",
    fullDiff:
      "+export const LlmRouterAutoPolicy = Schema.Struct({\n  roleTierOffsets: Schema.optional(Schema.Record(Schema.String, Schema.Number)),\n})",
    testOutput: "PASS packages/contracts/src/llmRouter.test.ts",
    attackVectors: ["Tier confusion", "Offload bypass", "Role escalation"],
  };

  it("renders null when entry is null", async () => {
    await using screen = await render(<TelegraphicSideDrawer entry={null} onClose={vi.fn()} />);
    expect(screen.container.firstChild).toBeNull();
  });

  it("renders drawer with entry data", async () => {
    await using screen = await render(
      <TelegraphicSideDrawer entry={mockEntry} onClose={vi.fn()} />,
    );

    await expect.element(screen.getByText("Entry #2")).toBeInTheDocument();
    await expect.element(screen.getByText("router-core").first()).toBeInTheDocument();
    await expect.element(screen.getByText("Summary")).toBeInTheDocument();
    await expect
      .element(screen.getByText("Implemented roleTierOffsets in LlmRouterAutoPolicy schema"))
      .toBeInTheDocument();
  });

  it("renders full diff section when present", async () => {
    await using screen = await render(
      <TelegraphicSideDrawer entry={mockEntry} onClose={vi.fn()} />,
    );

    await expect.element(screen.getByText("Full Diff")).toBeInTheDocument();
    await expect.element(screen.getByText(/roleTierOffsets/)).toBeInTheDocument();
  });

  it("renders test output section when present", async () => {
    await using screen = await render(
      <TelegraphicSideDrawer entry={mockEntry} onClose={vi.fn()} />,
    );

    await expect.element(screen.getByText("Test Output")).toBeInTheDocument();
    await expect
      .element(screen.getByText("PASS packages/contracts/src/llmRouter.test.ts"))
      .toBeInTheDocument();
  });

  it("renders attack vectors section when present", async () => {
    await using screen = await render(
      <TelegraphicSideDrawer entry={mockEntry} onClose={vi.fn()} />,
    );

    await expect.element(screen.getByText("Attack Vectors")).toBeInTheDocument();
    await expect.element(screen.getByText("Tier confusion")).toBeInTheDocument();
    await expect.element(screen.getByText("Offload bypass")).toBeInTheDocument();
    await expect.element(screen.getByText("Role escalation")).toBeInTheDocument();
  });

  it("closes when backdrop is clicked", async () => {
    const onClose = vi.fn();
    await using screen = await render(
      <TelegraphicSideDrawer entry={mockEntry} onClose={onClose} />,
    );

    const backdrop = screen.container.querySelector("[aria-hidden='true']");
    expect(backdrop).not.toBeNull();
    (backdrop as HTMLElement).click();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes when close button is clicked", async () => {
    const onClose = vi.fn();
    await using screen = await render(
      <TelegraphicSideDrawer entry={mockEntry} onClose={onClose} />,
    );

    await screen.getByRole("button", { name: "Close drawer" }).click();

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
