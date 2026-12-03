import { useEffect, useCallback } from "react";
import { Atom } from "effect/reactivity";
import { useAtomValue } from "@effect/atom-react";
import {
  createEnvironmentRpcCommand,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@thesubject/client-runtime/state/runtime";
import {
  type EnvironmentId,
  type LlmRouterGetMetricsResult,
  type SwarmGetStateResult,
  type SwarmScopeViolation,
  type SwarmVerdictDecision,
  type SwarmVerdictRecord,
  type SwarmWorkerAssignment,
  WS_METHODS,
} from "@thesubject/contracts";
import { msg } from "gt-react-native";
import { m, type MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../state/atom-registry";
import { useAtomCommand } from "../state/use-atom-command";
import { useEnvironments } from "../state/environments";
import { connectionAtomRuntime } from "../connection/runtime";

import type {
  WaveId,
  WaveSwimlane,
  OffloadTelemetry,
  ScopeRadarData,
  ScopeNode,
  TelegraphicEntry,
  SwarmViewMode,
  ReviewVerdict,
  WorkerCard,
  WorkerState,
} from "../components/swarm/types";

const EPOCH_ISO = "1970-01-01T00:00:00.000Z";

const EMPTY_TELEMETRY: OffloadTelemetry = {
  groupLatencyMs: 0,
  neverStuckLatencyMs: 0,
  localRouterDiscoveries: 0,
  offloadRatioPercent: 0,
  tokenSavingsEstimate: 0,
  routerHealth: "down",
  lastUpdated: EPOCH_ISO,
};

function normalizeReviewVerdict(verdict: SwarmVerdictDecision): ReviewVerdict {
  if (verdict === "approve" || verdict === "UNBROKEN") return "UNBROKEN";
  if (verdict === "reject" || verdict === "REJECT") return "REJECT";
  return "BLOCKED";
}

function verdictToWorkerState(verdict: ReviewVerdict): WorkerState {
  if (verdict === "UNBROKEN") return "completed";
  if (verdict === "REJECT") return "failed";
  return "waiting";
}

function deriveScopeRadar(
  serverRadar: SwarmGetStateResult["scopeRadar"],
  swimlanes: ReadonlyArray<WaveSwimlane>,
  assignments: ReadonlyArray<SwarmWorkerAssignment>,
  violations: ReadonlyArray<SwarmScopeViolation>,
): ScopeRadarData {
  const violatingWorkers = new Set<string>([
    ...serverRadar.violations,
    ...violations.map((v) => v.workerId),
  ]);

  if (serverRadar.nodes.length > 0) {
    return {
      nodes: serverRadar.nodes.map((node) => ({
        id: node.id,
        label: node.label,
        workerId: node.workerId,
        type: node.type,
        violations: node.violations || violatingWorkers.has(node.workerId),
        dependencies: [...node.dependencies],
      })),
      violations: Array.from(violatingWorkers),
    };
  }

  const violatingFilesByWorker = new Map<string, Set<string>>();
  for (const violation of violations) {
    const files = violatingFilesByWorker.get(violation.workerId) ?? new Set<string>();
    files.add(violation.filePath);
    violatingFilesByWorker.set(violation.workerId, files);
  }

  const filesByWorker = new Map<string, ReadonlyArray<string>>();
  for (const lane of swimlanes) {
    for (const worker of lane.workers) {
      filesByWorker.set(worker.id, worker.ownerFiles);
    }
  }
  for (const assignment of assignments) {
    if (!filesByWorker.has(assignment.workerId) && assignment.ownerFiles) {
      filesByWorker.set(assignment.workerId, assignment.ownerFiles);
    }
  }

  const nodes: ScopeNode[] = [];
  const seenNodeIds = new Set<string>();

  for (const [workerId, ownerFiles] of filesByWorker.entries()) {
    const workerViolatingFiles = violatingFilesByWorker.get(workerId);
    for (const file of ownerFiles) {
      const id = `${workerId}:${file}`;
      if (seenNodeIds.has(id)) continue;
      seenNodeIds.add(id);
      nodes.push({
        id,
        label: file.split("/").pop() || file,
        workerId,
        type: file.endsWith("/**") ? "directory" : "file",
        violations: workerViolatingFiles?.has(file) ?? false,
        dependencies: [],
      });
    }
  }

  for (const violation of violations) {
    const id = `${violation.workerId}:${violation.filePath}`;
    if (seenNodeIds.has(id)) continue;
    seenNodeIds.add(id);
    nodes.push({
      id,
      label: violation.filePath.split("/").pop() || violation.filePath,
      workerId: violation.workerId,
      type: violation.filePath.endsWith("/**") ? "directory" : "file",
      violations: true,
      dependencies: [],
    });
  }

  return {
    nodes,
    violations: Array.from(violatingWorkers),
  };
}

function deriveTelegraphicEntries(
  serverEntries: SwarmGetStateResult["telegraphicEntries"],
  verdicts: ReadonlyArray<SwarmVerdictRecord>,
  violations: ReadonlyArray<SwarmScopeViolation>,
): TelegraphicEntry[] {
  if (serverEntries.length > 0) {
    return serverEntries.map((entry) => ({
      seq: entry.seq,
      agent: entry.agent,
      status: entry.status,
      delta: entry.delta,
      timestamp: entry.timestamp,
      ...(entry.fullDiff !== undefined ? { fullDiff: entry.fullDiff } : {}),
      ...(entry.testOutput !== undefined ? { testOutput: entry.testOutput } : {}),
      ...(entry.attackVectors !== undefined ? { attackVectors: [...entry.attackVectors] } : {}),
    }));
  }

  if (verdicts.length === 0 && violations.length === 0) {
    return [];
  }

  const derived: Array<Omit<TelegraphicEntry, "seq">> = [
    ...verdicts.map((v) => {
      const normalized = normalizeReviewVerdict(v.verdict);
      const summary = v.reasoning
        ? `${v.workerId} r${v.round}: ${normalized}: ${v.reasoning}`
        : `${v.workerId} r${v.round}: ${normalized}`;
      return {
        agent: v.reviewerId,
        status: verdictToWorkerState(normalized),
        delta: summary,
        timestamp: v.timestamp,
      };
    }),
    ...violations.map((v) => ({
      agent: v.workerId,
      status: "failed" as const,
      delta: `Scope violation (${v.violationType}): ${v.filePath}`,
      timestamp: v.detectedAt,
    })),
  ];

  derived.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return derived.map((entry, index) => ({
    seq: index + 1,
    ...entry,
  }));
}

export function telemetryFromRouterMetrics(
  metrics: LlmRouterGetMetricsResult,
  previous: OffloadTelemetry,
): OffloadTelemetry {
  const summary = metrics.summary;
  const totalRequests = summary.totalRequests;
  const localRequests = Math.max(
    0,
    totalRequests - summary.cachedRequests - summary.blockedRequests,
  );
  const offloadRatioPercent =
    totalRequests > 0 ? (localRequests / totalRequests) * 100 : previous.offloadRatioPercent;
  const routerHealth =
    summary.activeCircuitBreakersOpen > 0 || summary.failedRequests > summary.successfulRequests
      ? "degraded"
      : "healthy";

  return {
    groupLatencyMs: summary.averageLatencyMs,
    neverStuckLatencyMs: summary.p95LatencyMs,
    localRouterDiscoveries: metrics.banditStats.length,
    offloadRatioPercent,
    tokenSavingsEstimate: summary.totalTokensSavedByCompression,
    routerHealth,
    lastUpdated: summary.windowEnd,
  };
}

export function swarmStateFromServer(
  result: SwarmGetStateResult,
  previousTelemetry?: OffloadTelemetry,
): Pick<
  SwarmState,
  | "swimlanes"
  | "telemetry"
  | "scopeRadar"
  | "telegraphicEntries"
  | "assignments"
  | "verdicts"
  | "violations"
> {
  const assignments = result.assignments ? [...result.assignments] : [];
  const verdicts = result.verdicts ? [...result.verdicts] : [];
  const violations = result.violations ? [...result.violations] : [];

  const latestVerdictByWorker = new Map<string, SwarmVerdictRecord>();
  for (const verdict of verdicts) {
    const current = latestVerdictByWorker.get(verdict.workerId);
    if (
      !current ||
      verdict.round > current.round ||
      (verdict.round === current.round && verdict.timestamp > current.timestamp)
    ) {
      latestVerdictByWorker.set(verdict.workerId, verdict);
    }
  }

  const swimlanes: WaveSwimlane[] = result.swimlanes.map((lane) => ({
    wave: lane.wave,
    title: lane.title,
    workers: lane.workers.map((worker): WorkerCard => {
      const latestVerdict = latestVerdictByWorker.get(worker.id);
      const hasNewerVerdict =
        latestVerdict !== undefined &&
        (worker.reviewStatus === null || latestVerdict.round >= worker.reviewRounds);
      return {
        id: worker.id,
        name: worker.name,
        wave: worker.wave,
        role: worker.role,
        modelTier: worker.modelTier,
        state: worker.state,
        ownerFiles: [...worker.ownerFiles],
        reviewStatus: hasNewerVerdict
          ? normalizeReviewVerdict(latestVerdict.verdict)
          : worker.reviewStatus,
        reviewRounds: hasNewerVerdict ? latestVerdict.round : worker.reviewRounds,
        brief: worker.brief,
        assignedAt: worker.assignedAt,
        updatedAt: worker.updatedAt,
      };
    }),
  }));

  const hasLiveServerTelemetry =
    result.telemetry.lastUpdated !== EPOCH_ISO || result.telemetry.routerHealth !== "down";
  const telemetry = hasLiveServerTelemetry
    ? { ...result.telemetry }
    : previousTelemetry && previousTelemetry.lastUpdated !== EPOCH_ISO
      ? previousTelemetry
      : { ...result.telemetry };

  return {
    swimlanes,
    telemetry,
    scopeRadar: deriveScopeRadar(result.scopeRadar, swimlanes, assignments, violations),
    telegraphicEntries: deriveTelegraphicEntries(result.telegraphicEntries, verdicts, violations),
    assignments,
    verdicts,
    violations,
  };
}

export function formatSwarmCommandError(
  result: AtomCommandResult<unknown, unknown>,
  resolve: MessageResolver = m,
): string | null {
  if (result._tag === "Success" || isAtomCommandInterrupted(result)) return null;
  const failure = squashAtomCommandFailure(result);
  if (failure instanceof Error && failure.message.trim().length > 0) {
    return failure.message;
  }
  return resolve(msg("Failed to load swarm data"));
}

export interface SwarmState {
  swimlanes: WaveSwimlane[];
  telemetry: OffloadTelemetry;
  scopeRadar: ScopeRadarData;
  telegraphicEntries: TelegraphicEntry[];
  assignments: SwarmWorkerAssignment[];
  verdicts: SwarmVerdictRecord[];
  violations: SwarmScopeViolation[];
  selectedWorkerId: string | null;
  selectedEntry: TelegraphicEntry | null;
  viewMode: SwarmViewMode;
  isLoading: boolean;
  error: string | null;
}

const initialState: SwarmState = {
  swimlanes: [],
  telemetry: { ...EMPTY_TELEMETRY },
  scopeRadar: { nodes: [], violations: [] },
  telegraphicEntries: [],
  assignments: [],
  verdicts: [],
  violations: [],
  selectedWorkerId: null,
  selectedEntry: null,
  viewMode: "swimlanes",
  isLoading: true,
  error: null,
};

const swarmStateAtom = Atom.make<SwarmState>(initialState).pipe(Atom.keepAlive);

function updateSwarmState(updater: (prev: SwarmState) => SwarmState) {
  appAtomRegistry.set(swarmStateAtom, updater(appAtomRegistry.get(swarmStateAtom)));
}

const NO_PERMISSION_ATOM = Atom.make(false).pipe(Atom.keepAlive);

export function useSwarm(environmentId?: EnvironmentId) {
  const state = useAtomValue(swarmStateAtom);
  const { environments } = useEnvironments();
  const targetEnvironmentId = environmentId ?? environments[0]?.environmentId;
  const runGetState = useAtomCommand(swarmCommands.getState, {
    reportFailure: false,
    reportDefect: false,
  });
  const runGetTelemetry = useAtomCommand(swarmCommands.getTelemetry, {
    reportFailure: false,
    reportDefect: false,
  });
  const runReorderWorker = useAtomCommand(swarmCommands.reorderWorker, {
    reportFailure: false,
    reportDefect: false,
  });
  const canReadSwarm = useAtomValue(
    targetEnvironmentId
      ? swarmCommands.getState.permissionAtom(targetEnvironmentId)
      : NO_PERMISSION_ATOM,
  );
  const canReadTelemetry = useAtomValue(
    targetEnvironmentId
      ? swarmCommands.getTelemetry.permissionAtom(targetEnvironmentId)
      : NO_PERMISSION_ATOM,
  );
  const canReorder = useAtomValue(
    targetEnvironmentId
      ? swarmCommands.reorderWorker.permissionAtom(targetEnvironmentId)
      : NO_PERMISSION_ATOM,
  );

  const loadData = useCallback(async () => {
    updateSwarmState((prev) => ({ ...prev, isLoading: true, error: null }));

    if (!targetEnvironmentId) {
      updateSwarmState((prev) => ({
        ...prev,
        swimlanes: [],
        telemetry: { ...EMPTY_TELEMETRY },
        scopeRadar: { nodes: [], violations: [] },
        telegraphicEntries: [],
        assignments: [],
        verdicts: [],
        violations: [],
        isLoading: false,
        error: null,
      }));
      return;
    }

    const [stateResult, metricsResult] = await Promise.all([
      canReadSwarm
        ? runGetState({ environmentId: targetEnvironmentId, input: {} })
        : Promise.resolve(null),
      canReadTelemetry
        ? runGetTelemetry({ environmentId: targetEnvironmentId, input: { windowHours: 24 } })
        : Promise.resolve(null),
    ]);

    updateSwarmState((prev) => {
      let next: SwarmState = { ...prev, isLoading: false };
      let nextError: string | null = null;

      if (stateResult) {
        if (stateResult._tag === "Success") {
          next = {
            ...next,
            ...swarmStateFromServer(stateResult.value, prev.telemetry),
          };
        } else {
          next = {
            ...next,
            swimlanes: [],
            scopeRadar: { nodes: [], violations: [] },
            telegraphicEntries: [],
            assignments: [],
            verdicts: [],
            violations: [],
          };
          nextError = formatSwarmCommandError(stateResult, m);
        }
      }

      if (metricsResult) {
        if (metricsResult._tag === "Success") {
          next = {
            ...next,
            telemetry: telemetryFromRouterMetrics(metricsResult.value, next.telemetry),
          };
        } else if (!nextError) {
          nextError = formatSwarmCommandError(metricsResult, m);
        }
      }

      return {
        ...next,
        error: nextError,
      };
    });
  }, [canReadSwarm, canReadTelemetry, runGetState, runGetTelemetry, targetEnvironmentId]);

  // oxlint-disable-next-line thesubject/no-unreasoned-state-sync -- Loads persisted swarm state and router metrics when the target environment changes
  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectWorker = useCallback((workerId: string | null) => {
    updateSwarmState((prev) => ({ ...prev, selectedWorkerId: workerId }));
  }, []);

  const selectEntry = useCallback((entry: TelegraphicEntry | null) => {
    updateSwarmState((prev) => ({ ...prev, selectedEntry: entry }));
  }, []);

  const setViewMode = useCallback((mode: SwarmState["viewMode"]) => {
    updateSwarmState((prev) => ({ ...prev, viewMode: mode }));
  }, []);

  const reorderWorker = useCallback(
    async (workerId: string, targetWave: WaveId, targetIndex: number) => {
      if (!targetEnvironmentId || !canReorder) return;
      const result = await runReorderWorker({
        environmentId: targetEnvironmentId,
        input: { workerId, targetWave, targetIndex },
      });
      if (result._tag === "Success") {
        updateSwarmState((prev) => ({
          ...prev,
          ...swarmStateFromServer(result.value, prev.telemetry),
          error: null,
        }));
        return;
      }
      const error = formatSwarmCommandError(result, m);
      if (error) {
        updateSwarmState((prev) => ({ ...prev, error }));
      }
    },
    [canReorder, runReorderWorker, targetEnvironmentId],
  );

  return {
    ...state,
    canReorder,
    selectWorker,
    selectEntry,
    setViewMode,
    reorderWorker,
    refresh: loadData,
  };
}

export function createSwarmCommands(runtime: typeof connectionAtomRuntime) {
  return {
    getState: createEnvironmentRpcCommand(runtime, {
      label: "swarm:get-state",
      tag: WS_METHODS.swarmGetState,
    }),
    getTelemetry: createEnvironmentRpcCommand(runtime, {
      label: "swarm:get-telemetry",
      tag: WS_METHODS.llmRouterGetMetrics,
    }),
    reorderWorker: createEnvironmentRpcCommand(runtime, {
      label: "swarm:reorder-worker",
      tag: WS_METHODS.swarmReorderWorker,
    }),
  };
}

export const swarmCommands = createSwarmCommands(connectionAtomRuntime);
