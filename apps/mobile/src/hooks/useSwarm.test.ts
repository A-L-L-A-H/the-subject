import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { SwarmGetStateResult } from "@thesubject/contracts";

const TIMESTAMP_EARLY = "2026-01-01T00:00:00.000Z";
const TIMESTAMP_LATE = "2026-01-01T01:00:00.000Z";
const EPOCH_ISO = "1970-01-01T00:00:00.000Z";

let registryState: any;
let permissionAllow = true;
const mockRunGetState = vi.fn();
const mockRunGetTelemetry = vi.fn();
const mockRunReorderWorker = vi.fn();
const mockEnvironments: Array<{ environmentId: string }> = [];

vi.mock("@effect/atom-react", () => ({
  useAtomValue: vi.fn((atom: unknown) => {
    if (
      atom &&
      typeof atom === "object" &&
      "kind" in atom &&
      (atom as { kind: string }).kind === "perm"
    ) {
      return permissionAllow;
    }
    return registryState;
  }),
  useAtomRefresh: vi.fn(),
}));

vi.mock("react", () => ({
  useEffect: vi.fn(),
  useCallback: vi.fn((fn: unknown) => fn),
}));

vi.mock("../connection/runtime", () => ({
  connectionAtomRuntime: {
    _tag: "AtomRuntime",
    runtime: {},
  },
}));

vi.mock("@thesubject/client-runtime/state/runtime", () => ({
  createEnvironmentRpcCommand: vi.fn(
    (_runtime: unknown, config: { label: string; tag: string }) => ({
      label: config.label,
      tag: config.tag,
      execute: vi.fn(),
      permissionAtom: vi.fn(() => ({ kind: "perm", label: config.label })),
      requiredScopes: [],
    }),
  ),
  isAtomCommandInterrupted: vi.fn(
    (result: { cause?: { interrupted?: boolean } }) => result.cause?.interrupted === true,
  ),
  squashAtomCommandFailure: vi.fn(() => new Error("router unavailable")),
}));

vi.mock("gt-react-native", () => ({
  msg: vi.fn((text: string) => text),
}));

vi.mock("../i18n/messages", () => ({
  m: vi.fn((text: string) => text),
}));

vi.mock("../state/atom-registry", () => ({
  appAtomRegistry: {
    get: vi.fn(() => registryState),
    set: vi.fn((_atom: unknown, value: unknown) => {
      registryState = value;
    }),
  },
}));

vi.mock("../state/use-atom-command", () => ({
  useAtomCommand: vi.fn((command: { label: string }) => {
    if (command.label === "swarm:get-state") return mockRunGetState;
    if (command.label === "swarm:get-telemetry") return mockRunGetTelemetry;
    if (command.label === "swarm:reorder-worker") return mockRunReorderWorker;
    return vi.fn();
  }),
}));

vi.mock("../state/environments", () => ({
  useEnvironments: vi.fn(() => ({ environments: mockEnvironments })),
}));

import {
  useSwarm,
  createSwarmCommands,
  swarmCommands,
  swarmStateFromServer,
  telemetryFromRouterMetrics,
  formatSwarmCommandError,
} from "./useSwarm";

const emptyServerResult = (): SwarmGetStateResult => ({
  swimlanes: [
    { wave: "W1", title: "Wave 1: Core Router & Scope Contracts", workers: [] },
    { wave: "W2", title: "Wave 2: Server Effect Services", workers: [] },
    { wave: "W3", title: "Wave 3: T3→Subject Transform & Multi-Surface Wiring", workers: [] },
  ],
  telemetry: {
    groupLatencyMs: 0,
    neverStuckLatencyMs: 0,
    localRouterDiscoveries: 0,
    offloadRatioPercent: 0,
    tokenSavingsEstimate: 0,
    routerHealth: "down",
    lastUpdated: EPOCH_ISO,
  },
  scopeRadar: { nodes: [], violations: [] },
  telegraphicEntries: [],
  assignments: [],
  verdicts: [],
  violations: [],
});

const populatedServerResult = (): SwarmGetStateResult => ({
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
          brief: "Implement persisted contracts",
          assignedAt: TIMESTAMP_EARLY,
          updatedAt: TIMESTAMP_LATE,
        },
      ],
    },
    { wave: "W2", title: "Wave 2: Server Effect Services", workers: [] },
    { wave: "W3", title: "Wave 3: T3→Subject Transform & Multi-Surface Wiring", workers: [] },
  ],
  telemetry: {
    groupLatencyMs: 0,
    neverStuckLatencyMs: 0,
    localRouterDiscoveries: 0,
    offloadRatioPercent: 0,
    tokenSavingsEstimate: 0,
    routerHealth: "down",
    lastUpdated: EPOCH_ISO,
  },
  scopeRadar: { nodes: [], violations: [] },
  telegraphicEntries: [],
  assignments: [
    {
      swarmSessionId: "session-1",
      workerId: "worker-1",
      name: "router-core",
      role: "implementation",
      wave: "W1",
      modelTier: "tier-2",
      brief: "Implement persisted contracts",
      ownerFiles: ["packages/contracts/src/swarm.ts"],
      state: "completed",
      assignedAt: TIMESTAMP_EARLY,
      updatedAt: TIMESTAMP_LATE,
    },
    {
      swarmSessionId: "session-1",
      workerId: "worker-partial",
      ownerFiles: ["apps/mobile/src/hooks/useSwarm.ts"],
      assignedAt: TIMESTAMP_EARLY,
      updatedAt: TIMESTAMP_LATE,
    },
  ],
  verdicts: [
    {
      workerId: "worker-1",
      round: 1,
      verdict: "request_changes",
      reviewerId: "reviewer",
      timestamp: TIMESTAMP_EARLY,
      reasoning: "Missing test",
    },
    {
      workerId: "worker-1",
      round: 2,
      verdict: "approve",
      reviewerId: "reviewer",
      timestamp: TIMESTAMP_LATE,
      reasoning: "Verified",
    },
  ],
  violations: [
    {
      workerId: "worker-partial",
      filePath: "apps/server/src/ws.ts",
      ownerFiles: ["apps/mobile/src/hooks/useSwarm.ts"],
      violationType: "outside_owner_files",
      detectedAt: TIMESTAMP_LATE,
      guardRunId: "guard-1",
    },
  ],
});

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
    windowStart: TIMESTAMP_EARLY,
    windowEnd: TIMESTAMP_LATE,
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
    permissionAllow = true;
    mockEnvironments.length = 0;
    registryState = {
      swimlanes: [],
      telemetry: emptyServerResult().telemetry,
      scopeRadar: { nodes: [], violations: [] },
      telegraphicEntries: [],
      assignments: [],
      verdicts: [],
      violations: [],
      selectedWorkerId: null,
      selectedEntry: null,
      viewMode: "swimlanes",
      isLoading: false,
      error: null,
    };
  });

  it("initializes with empty truthful state and zero synthetic cards", () => {
    const hook = useSwarm();
    expect(hook.swimlanes).toEqual([]);
    expect(hook.assignments).toEqual([]);
    expect(hook.verdicts).toEqual([]);
    expect(hook.violations).toEqual([]);
    expect(hook.telegraphicEntries).toEqual([]);
    expect(hook.scopeRadar).toEqual({ nodes: [], violations: [] });
    expect(typeof hook.selectWorker).toBe("function");
    expect(typeof hook.selectEntry).toBe("function");
    expect(typeof hook.setViewMode).toBe("function");
    expect(typeof hook.reorderWorker).toBe("function");
    expect(typeof hook.refresh).toBe("function");
  });

  it("renders explicit empty state when no environment is connected", async () => {
    const hook = useSwarm();
    await hook.refresh();

    expect(mockRunGetState).not.toHaveBeenCalled();
    expect(registryState.swimlanes).toEqual([]);
    expect(registryState.assignments).toEqual([]);
    expect(registryState.verdicts).toEqual([]);
    expect(registryState.violations).toEqual([]);
    expect(registryState.isLoading).toBe(false);
    expect(registryState.error).toBeNull();
  });

  it("loads persisted empty server state without synthetic fallback workers", async () => {
    mockRunGetState.mockResolvedValue({ _tag: "Success", value: emptyServerResult() });
    mockRunGetTelemetry.mockResolvedValue({ _tag: "Success", value: metricsResult({}) });

    const hook = useSwarm("env-1" as never);
    await hook.refresh();

    const totalWorkers = registryState.swimlanes.reduce(
      (sum: number, lane: { workers: unknown[] }) => sum + lane.workers.length,
      0,
    );
    expect(totalWorkers).toBe(0);
    expect(registryState.assignments).toEqual([]);
    expect(registryState.verdicts).toEqual([]);
    expect(registryState.violations).toEqual([]);
    expect(registryState.scopeRadar).toEqual({ nodes: [], violations: [] });
    expect(registryState.telegraphicEntries).toEqual([]);
    expect(registryState.telemetry.routerHealth).toBe("healthy");
  });

  it("loads populated workers, partial assignments, verdicts, violations, and router metrics", async () => {
    mockRunGetState.mockResolvedValue({ _tag: "Success", value: populatedServerResult() });
    mockRunGetTelemetry.mockResolvedValue({
      _tag: "Success",
      value: metricsResult({ averageLatencyMs: 55, p95LatencyMs: 90, banditCount: 4 }),
    });

    const hook = useSwarm("env-1" as never);
    await hook.refresh();

    expect(registryState.swimlanes[0].workers[0]).toMatchObject({
      id: "worker-1",
      reviewStatus: "UNBROKEN",
      reviewRounds: 2,
    });
    expect(registryState.assignments).toHaveLength(2);
    expect(registryState.assignments[1]).toMatchObject({
      workerId: "worker-partial",
    });
    expect(registryState.assignments[1].wave).toBeUndefined();
    expect(registryState.assignments[1].modelTier).toBeUndefined();
    expect(registryState.verdicts).toHaveLength(2);
    expect(registryState.violations).toHaveLength(1);
    expect(registryState.scopeRadar.violations).toEqual(["worker-partial"]);
    expect(registryState.telegraphicEntries).toHaveLength(3);
    expect(registryState.telemetry.groupLatencyMs).toBe(55);
    expect(registryState.telemetry.localRouterDiscoveries).toBe(4);
  });

  it("reorders worker through guarded RPC when permitted", async () => {
    const updated = populatedServerResult();
    mockRunReorderWorker.mockResolvedValue({ _tag: "Success", value: updated });

    const hook = useSwarm("env-1" as never);
    await hook.reorderWorker("worker-1", "W2", 0);

    expect(mockRunReorderWorker).toHaveBeenCalledWith({
      environmentId: "env-1",
      input: { workerId: "worker-1", targetWave: "W2", targetIndex: 0 },
    });
    expect(registryState.error).toBeNull();
  });

  it("skips reorder RPC when permission is denied", async () => {
    permissionAllow = false;
    const hook = useSwarm("env-1" as never);
    await hook.reorderWorker("worker-1", "W2", 0);
    expect(mockRunReorderWorker).not.toHaveBeenCalled();
  });
});

describe("swarmStateFromServer", () => {
  it("preserves empty lists when server state has no persisted records", () => {
    const state = swarmStateFromServer(emptyServerResult());
    expect(state.assignments).toEqual([]);
    expect(state.verdicts).toEqual([]);
    expect(state.violations).toEqual([]);
    expect(state.scopeRadar).toEqual({ nodes: [], violations: [] });
    expect(state.telegraphicEntries).toEqual([]);
  });

  it("maps latest verdict round onto worker card and derives scope nodes from violations", () => {
    const state = swarmStateFromServer(populatedServerResult());
    expect(state.swimlanes[0]?.workers[0]?.reviewStatus).toBe("UNBROKEN");
    expect(state.swimlanes[0]?.workers[0]?.reviewRounds).toBe(2);
    expect(
      state.scopeRadar.nodes.some((n) => n.workerId === "worker-partial" && n.violations),
    ).toBe(true);
  });
});

describe("telemetryFromRouterMetrics", () => {
  const previous = emptyServerResult().telemetry;

  it("maps router summary fields onto swarming telemetry", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ averageLatencyMs: 42, p95LatencyMs: 18, banditCount: 3 }) as never,
      previous,
    );
    expect(telemetry.groupLatencyMs).toBe(42);
    expect(telemetry.neverStuckLatencyMs).toBe(18);
    expect(telemetry.localRouterDiscoveries).toBe(3);
    expect(telemetry.tokenSavingsEstimate).toBe(1000);
    expect(telemetry.lastUpdated).toBe(TIMESTAMP_LATE);
  });

  it("computes the offload ratio from non-cached, non-blocked requests", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({
        totalRequests: 100,
        cachedRequests: 20,
        blockedRequests: 5,
      }) as never,
      previous,
    );
    expect(telemetry.offloadRatioPercent).toBe(75);
  });

  it("keeps the previous ratio instead of dividing by zero", () => {
    const telemetry = telemetryFromRouterMetrics(
      metricsResult({ totalRequests: 0, cachedRequests: 0, blockedRequests: 0 }) as never,
      { ...previous, offloadRatioPercent: 78 },
    );
    expect(telemetry.offloadRatioPercent).toBe(78);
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
    expect(
      formatSwarmCommandError({
        _tag: "Failure",
        cause: {},
      } as never),
    ).toBe("router unavailable");
  });
});

describe("createSwarmCommands", () => {
  it("exposes guarded swarm state, telemetry, and reorder commands", () => {
    const commands = createSwarmCommands({} as never);
    expect(Object.keys(commands)).toEqual(["getState", "getTelemetry", "reorderWorker"]);
  });

  it("swarmCommands is exported and has all methods", () => {
    expect(swarmCommands).toBeDefined();
    expect(typeof swarmCommands.getState).toBe("object");
    expect(typeof swarmCommands.getTelemetry).toBe("object");
    expect(typeof swarmCommands.reorderWorker).toBe("object");
  });

  it("each command has permissionAtom and requiredScopes", () => {
    for (const cmd of Object.values(swarmCommands)) {
      expect(typeof cmd.permissionAtom).toBe("function");
      expect(Array.isArray(cmd.requiredScopes)).toBe(true);
    }
  });
});
