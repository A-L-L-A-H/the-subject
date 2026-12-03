import { describe, expect, it, beforeEach, vi } from "vite-plus/test";
import type { SwarmGetStateResult } from "@thesubject/contracts";

const MOCK_TIMESTAMP = "2026-01-01T00:00:00.000Z";

const createBaseMockState = () => ({
  swimlanes: [
    {
      wave: "W1" as const,
      title: "Wave 1: Core Router & Scope Contracts",
      workers: [],
    },
  ],
  telemetry: {
    groupLatencyMs: 45,
    neverStuckLatencyMs: 120,
    localRouterDiscoveries: 3,
    offloadRatioPercent: 78,
    tokenSavingsEstimate: 45000,
    routerHealth: "healthy" as const,
    lastUpdated: MOCK_TIMESTAMP,
  },
  scopeRadar: { nodes: [], violations: [] },
  telegraphicEntries: [],
  assignments: [],
  verdicts: [],
  violations: [],
  selectedWorkerId: null,
  selectedEntry: null,
  viewMode: "swimlanes" as const,
  isLoading: false,
  error: null,
});

const { mockRegistryState, mockUseAtomValue, mockUseAtomCommand, mockUsePrimaryEnvironmentId } =
  vi.hoisted(() => ({
    mockRegistryState: { current: null as unknown },
    mockUseAtomValue: vi.fn(),
    mockUseAtomCommand: vi.fn(),
    mockUsePrimaryEnvironmentId: vi.fn(() => null as string | null),
  }));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: mockUseAtomValue,
}));

vi.mock("react", () => ({
  useEffect: vi.fn(),
}));

vi.mock("./useStableCallback", () => ({
  useStableCallback: <Args extends ReadonlyArray<unknown>, Result>(fn: (...args: Args) => Result) =>
    fn,
}));

vi.mock("../connection/runtime", () => ({
  connectionAtomRuntime: { _tag: "AtomRuntime", runtime: {} },
}));

vi.mock("@thesubject/client-runtime/state/runtime", () => ({
  createEnvironmentRpcCommand: vi.fn((_runtime: unknown, config: { label: string }) => ({
    label: config.label,
    execute: vi.fn(),
    permissionAtom: vi.fn((envId: string) => ({ __permissionFor: `${config.label}:${envId}` })),
    requiredScopes: [],
  })),
  isAtomCommandInterrupted: vi.fn(
    (result: { cause?: { interrupted?: boolean } }) => result.cause?.interrupted === true,
  ),
  squashAtomCommandFailure: vi.fn(() => new Error("router unavailable")),
}));

vi.mock("gt-react", () => ({
  msg: vi.fn((text: string) => text),
}));

vi.mock("../i18n/messages", () => ({
  m: vi.fn((text: string) => text),
}));

vi.mock("../rpc/atomRegistry", () => ({
  appAtomRegistry: {
    get: vi.fn(() => mockRegistryState.current),
    set: vi.fn((_atom: unknown, next: unknown) => {
      mockRegistryState.current = next;
    }),
  },
}));

vi.mock("../state/use-atom-command", () => ({
  useAtomCommand: mockUseAtomCommand,
}));

vi.mock("../state/environments", () => ({
  usePrimaryEnvironmentId: mockUsePrimaryEnvironmentId,
}));

import {
  useSwarm,
  createSwarmCommands,
  swarmCommands,
  telemetryFromRouterMetrics,
  formatSwarmCommandError,
  normalizeSwarmState,
  toReviewVerdict,
  type SwarmState,
} from "./useSwarm";

const metricsResult = (overrides: {
  totalRequests?: number;
  successfulRequests?: number;
  failedRequests?: number;
  cachedRequests?: number;
  blockedRequests?: number;
  averageLatencyMs?: number;
  p95LatencyMs?: number;
  totalTokensSavedByCompression?: number;
  activeCircuitBreakersOpen?: number;
  banditCount?: number;
}) => ({
  summary: {
    windowStart: MOCK_TIMESTAMP,
    windowEnd: MOCK_TIMESTAMP,
    totalRequests: overrides.totalRequests ?? 100,
    successfulRequests: overrides.successfulRequests ?? 90,
    failedRequests: overrides.failedRequests ?? 10,
    cachedRequests: overrides.cachedRequests ?? 20,
    blockedRequests: overrides.blockedRequests ?? 5,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCachedTokens: 0,
    totalTokensSavedByCompression: overrides.totalTokensSavedByCompression ?? 1000,
    totalEstimatedCostUsd: 0,
    averageLatencyMs: overrides.averageLatencyMs ?? 42,
    p95LatencyMs: overrides.p95LatencyMs ?? 18,
    cacheEntries: 0,
    cacheBytes: 0,
    activeCircuitBreakersOpen: overrides.activeCircuitBreakersOpen ?? 0,
  },
  banditStats: Array.from({ length: overrides.banditCount ?? 3 }, () => ({})),
});

describe("useSwarm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRegistryState.current = createBaseMockState();
    mockUsePrimaryEnvironmentId.mockReturnValue(null);
    mockUseAtomCommand.mockReturnValue(vi.fn());
    mockUseAtomValue.mockImplementation((atom: unknown) => {
      if (atom && typeof atom === "object" && "__permissionFor" in atom) {
        return true;
      }
      return mockRegistryState.current;
    });
  });

  it("exposes the whole dashboard surface", () => {
    const hook = useSwarm();
    expect(Array.isArray(hook.swimlanes)).toBe(true);
    expect(Array.isArray(hook.telegraphicEntries)).toBe(true);
    expect(Array.isArray(hook.assignments)).toBe(true);
    expect(Array.isArray(hook.verdicts)).toBe(true);
    expect(Array.isArray(hook.violations)).toBe(true);
    expect(hook.telemetry).toBeDefined();
    expect(hook.scopeRadar).toBeDefined();
    expect(hook.viewMode).toBeDefined();
    expect(typeof hook.selectWorker).toBe("function");
    expect(typeof hook.selectEntry).toBe("function");
    expect(typeof hook.setViewMode).toBe("function");
    expect(typeof hook.reorderWorker).toBe("function");
    expect(typeof hook.refresh).toBe("function");
  });

  it("has telemetry with all required fields", () => {
    const { telemetry } = useSwarm();
    expect(typeof telemetry.groupLatencyMs).toBe("number");
    expect(typeof telemetry.neverStuckLatencyMs).toBe("number");
    expect(typeof telemetry.localRouterDiscoveries).toBe("number");
    expect(typeof telemetry.offloadRatioPercent).toBe("number");
    expect(typeof telemetry.tokenSavingsEstimate).toBe("number");
    expect(["healthy", "degraded", "down"]).toContain(telemetry.routerHealth);
    expect(telemetry.lastUpdated).toBeTruthy();
  });

  it("has scope radar with nodes and violations", () => {
    const { scopeRadar } = useSwarm();
    expect(Array.isArray(scopeRadar.nodes)).toBe(true);
    expect(Array.isArray(scopeRadar.violations)).toBe(true);
  });

  it("telemetry numbers are non-negative", () => {
    const { telemetry } = useSwarm();
    expect(telemetry.groupLatencyMs).toBeGreaterThanOrEqual(0);
    expect(telemetry.neverStuckLatencyMs).toBeGreaterThanOrEqual(0);
    expect(telemetry.localRouterDiscoveries).toBeGreaterThanOrEqual(0);
    expect(telemetry.offloadRatioPercent).toBeGreaterThanOrEqual(0);
    expect(telemetry.tokenSavingsEstimate).toBeGreaterThanOrEqual(0);
  });

  it("renders empty state with zero synthetic fallback cards when no environment is connected", async () => {
    mockUseAtomValue.mockImplementation((atom: unknown) => {
      if (atom && typeof atom === "object" && "__permissionFor" in atom) {
        return false;
      }
      return mockRegistryState.current;
    });

    const hook = useSwarm();
    await hook.refresh();

    const next = mockRegistryState.current as SwarmState;
    expect(next.isLoading).toBe(false);
    expect(next.error).toBeNull();
    expect(next.swimlanes).toEqual([]);
    expect(next.assignments).toEqual([]);
    expect(next.verdicts).toEqual([]);
    expect(next.violations).toEqual([]);
    expect(next.scopeRadar).toEqual({ nodes: [], violations: [] });
    expect(next.telegraphicEntries).toEqual([]);
    expect(next.telemetry.routerHealth).toBe("down");
  });

  it("loads persisted workers, verdicts, and violations from server state", async () => {
    const serverState: SwarmGetStateResult = {
      swimlanes: [
        {
          wave: "W1",
          title: "Wave 1: Core Router & Scope Contracts",
          workers: [
            {
              id: "worker-1",
              name: "router-core",
              wave: "W1",
              role: "implementation",
              modelTier: "tier-2",
              state: "completed",
              ownerFiles: ["packages/contracts/src/swarm.ts"],
              reviewStatus: null,
              reviewRounds: 0,
              brief: "Swarm contracts",
              assignedAt: MOCK_TIMESTAMP,
              updatedAt: MOCK_TIMESTAMP,
            },
          ],
        },
      ],
      telemetry: {
        groupLatencyMs: 25,
        neverStuckLatencyMs: 50,
        localRouterDiscoveries: 2,
        offloadRatioPercent: 80,
        tokenSavingsEstimate: 1200,
        routerHealth: "healthy",
        lastUpdated: MOCK_TIMESTAMP,
      },
      scopeRadar: { nodes: [], violations: [] },
      telegraphicEntries: [],
      assignments: [
        {
          swarmSessionId: "sess-1",
          workerId: "worker-1",
          name: "router-core",
          role: "implementation",
          wave: "W1",
          modelTier: "tier-2",
          brief: "Swarm contracts",
          ownerFiles: ["packages/contracts/src/swarm.ts"],
          state: "completed",
          assignedAt: MOCK_TIMESTAMP,
          updatedAt: MOCK_TIMESTAMP,
        },
        {
          swarmSessionId: "sess-1",
          workerId: "worker-partial",
          assignedAt: MOCK_TIMESTAMP,
          updatedAt: MOCK_TIMESTAMP,
        },
      ],
      verdicts: [
        {
          workerId: "worker-1",
          round: 1,
          verdict: "reject",
          reviewerId: "reviewer-1",
          timestamp: "2026-01-01T00:01:00.000Z",
        },
        {
          workerId: "worker-1",
          round: 2,
          verdict: "approve",
          reviewerId: "reviewer-1",
          timestamp: "2026-01-01T00:02:00.000Z",
        },
      ],
      violations: [
        {
          workerId: "worker-1",
          filePath: "apps/server/src/unrelated.ts",
          ownerFiles: ["packages/contracts/src/swarm.ts"],
          violationType: "outside_owner_files",
          detectedAt: MOCK_TIMESTAMP,
          guardRunId: "guard-1",
        },
      ],
    };

    const runGetState = vi.fn(async () => ({ _tag: "Success", value: serverState }));
    const runGetTelemetry = vi.fn(async () => ({
      _tag: "Failure",
      cause: { interrupted: true },
    }));
    const runReorderWorker = vi.fn();

    let commandCall = 0;
    mockUseAtomCommand.mockImplementation(() => {
      const idx = commandCall % 3;
      commandCall += 1;
      if (idx === 0) return runGetState;
      if (idx === 1) return runGetTelemetry;
      return runReorderWorker;
    });

    const hook = useSwarm("env-1" as never);
    await hook.refresh();

    const next = mockRegistryState.current as SwarmState;
    expect(next.isLoading).toBe(false);
    expect(next.error).toBeNull();
    expect(next.swimlanes[0]?.workers).toHaveLength(1);
    expect(next.swimlanes[0]?.workers[0]?.reviewStatus).toBe("UNBROKEN");
    expect(next.swimlanes[0]?.workers[0]?.reviewRounds).toBe(2);
    expect(next.assignments).toHaveLength(2);
    expect(next.assignments[1]?.wave).toBeUndefined();
    expect(next.assignments[1]?.modelTier).toBeUndefined();
    expect(next.assignments[1]?.brief).toBeUndefined();
    expect(next.verdicts).toHaveLength(2);
    expect(next.violations).toHaveLength(1);
    expect(next.scopeRadar.violations).toEqual(["worker-1"]);
    expect(next.scopeRadar.nodes).toEqual([
      {
        id: "node-0",
        label: "swarm.ts",
        workerId: "worker-1",
        type: "file",
        violations: true,
        dependencies: [],
      },
    ]);
  });

  it("clears workers and surfaces error when getState fails instead of using synthetic fallback", async () => {
    const runGetState = vi.fn(async () => ({ _tag: "Failure", cause: {} }));
    const runGetTelemetry = vi.fn();
    const runReorderWorker = vi.fn();

    let commandCall = 0;
    mockUseAtomCommand.mockImplementation(() => {
      const idx = commandCall % 3;
      commandCall += 1;
      if (idx === 0) return runGetState;
      if (idx === 1) return runGetTelemetry;
      return runReorderWorker;
    });

    const hook = useSwarm("env-1" as never);
    await hook.refresh();

    const next = mockRegistryState.current as SwarmState;
    expect(next.isLoading).toBe(false);
    expect(next.error).toBe("router unavailable");
    expect(next.swimlanes).toEqual([]);
    expect(next.assignments).toEqual([]);
    expect(next.verdicts).toEqual([]);
    expect(next.violations).toEqual([]);
  });
});

describe("normalizeSwarmState", () => {
  it("handles empty server state without synthesizing workers or verdicts", () => {
    const emptyServer: SwarmGetStateResult = {
      swimlanes: [
        { wave: "W1", title: "Wave 1", workers: [] },
        { wave: "W2", title: "Wave 2", workers: [] },
        { wave: "W3", title: "Wave 3", workers: [] },
      ],
      telemetry: {
        groupLatencyMs: 0,
        neverStuckLatencyMs: 0,
        localRouterDiscoveries: 0,
        offloadRatioPercent: 0,
        tokenSavingsEstimate: 0,
        routerHealth: "down",
        lastUpdated: "1970-01-01T00:00:00.000Z",
      },
      scopeRadar: { nodes: [], violations: [] },
      telegraphicEntries: [],
      assignments: [],
    };

    const normalized = normalizeSwarmState(emptyServer);
    expect(normalized.swimlanes.every((lane) => lane.workers.length === 0)).toBe(true);
    expect(normalized.assignments).toEqual([]);
    expect(normalized.verdicts).toEqual([]);
    expect(normalized.violations).toEqual([]);
    expect(normalized.scopeRadar).toEqual({ nodes: [], violations: [] });
    expect(normalized.telegraphicEntries).toEqual([]);
  });

  it("maps all verdict decision variants truthfully", () => {
    expect(toReviewVerdict("approve")).toBe("UNBROKEN");
    expect(toReviewVerdict("UNBROKEN")).toBe("UNBROKEN");
    expect(toReviewVerdict("reject")).toBe("REJECT");
    expect(toReviewVerdict("REJECT")).toBe("REJECT");
    expect(toReviewVerdict("request_changes")).toBe("BLOCKED");
    expect(toReviewVerdict("BLOCKED")).toBe("BLOCKED");
  });
});

describe("telemetryFromRouterMetrics", () => {
  const previous = createBaseMockState().telemetry;

  it("maps router summary fields onto swarm telemetry", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ averageLatencyMs: 42, p95LatencyMs: 18, banditCount: 3 }) as never,
      previous,
    );
    expect(telemetry.groupLatencyMs).toBe(42);
    expect(telemetry.neverStuckLatencyMs).toBe(18);
    expect(telemetry.localRouterDiscoveries).toBe(3);
    expect(telemetry.tokenSavingsEstimate).toBe(1000);
    expect(telemetry.lastUpdated).toBe(MOCK_TIMESTAMP);
  });

  it("computes the offload ratio from non-cached, non-blocked requests", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ totalRequests: 100, cachedRequests: 20, blockedRequests: 5 }) as never,
      previous,
    );
    expect(telemetry.offloadRatioPercent).toBe(75);
  });

  it("keeps the previous ratio instead of dividing by zero", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ totalRequests: 0, cachedRequests: 0, blockedRequests: 0 }) as never,
      previous,
    );
    expect(telemetry.offloadRatioPercent).toBe(previous.offloadRatioPercent);
  });

  it("reports degraded when a circuit breaker is open", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ activeCircuitBreakersOpen: 1 }) as never,
      previous,
    );
    expect(telemetry.routerHealth).toBe("degraded");
  });

  it("reports degraded when failures outnumber successes", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ failedRequests: 60, successfulRequests: 40 }) as never,
      previous,
    );
    expect(telemetry.routerHealth).toBe("degraded");
  });

  it("reports healthy otherwise", () => {
    const telemetry = telemetryFromRouterMetrics(metricsResult({}) as never, previous);
    expect(telemetry.routerHealth).toBe("healthy");
  });
});

describe("formatSwarmCommandError", () => {
  it("returns null for a successful result", () => {
    expect(formatSwarmCommandError({ _tag: "Success" } as never)).toBeNull();
  });

  it("returns null for an interrupted result", () => {
    expect(
      formatSwarmCommandError({ _tag: "Failure", cause: { interrupted: true } } as never),
    ).toBeNull();
  });

  it("returns the failure message when there is one", () => {
    expect(formatSwarmCommandError({ _tag: "Failure", cause: {} } as never)).toBe(
      "router unavailable",
    );
  });
});

describe("createSwarmCommands", () => {
  it("exposes the three swarm RPC commands", () => {
    const commands = createSwarmCommands({} as never);
    expect(Object.keys(commands)).toEqual(["getState", "getTelemetry", "reorderWorker"]);
  });

  it("exports swarmCommands with all three commands", () => {
    expect(swarmCommands).toBeDefined();
    expect(typeof swarmCommands.getState).toBe("object");
    expect(typeof swarmCommands.getTelemetry).toBe("object");
    expect(typeof swarmCommands.reorderWorker).toBe("object");
  });

  it("gives each command a permissionAtom and requiredScopes", () => {
    for (const command of Object.values(swarmCommands)) {
      expect(typeof command.permissionAtom).toBe("function");
      expect(Array.isArray(command.requiredScopes)).toBe(true);
    }
  });
});
