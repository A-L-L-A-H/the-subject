import { useEffect } from "react";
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
  WS_METHODS,
} from "@thesubject/contracts";
import { msg } from "gt-react";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useAtomCommand } from "../state/use-atom-command";
import { usePrimaryEnvironmentId } from "../state/environments";
import { m, type MessageResolver } from "../i18n/messages";
import { useStableCallback } from "./useStableCallback";

import type {
  ModelTier,
  OffloadTelemetry,
  ReviewVerdict,
  ScopeNode,
  ScopeRadarData,
  ScopeViolation,
  SwarmViewMode,
  TelegraphicEntry,
  VerdictDecision,
  VerdictRecord,
  WaveId,
  WaveSwimlane,
  WorkerAssignment,
  WorkerCard,
} from "../components/swarm/types";

const EPOCH_ISO = "1970-01-01T00:00:00.000Z";

function isWaveId(value: string | undefined): value is WaveId {
  return value === "W1" || value === "W2" || value === "W3";
}

function isModelTier(value: string | undefined): value is ModelTier {
  return (
    value === "local" ||
    value === "tier-1" ||
    value === "tier-2" ||
    value === "tier-3" ||
    value === "tier-4"
  );
}

export function toReviewVerdict(decision: VerdictDecision): ReviewVerdict {
  switch (decision) {
    case "approve":
    case "UNBROKEN":
      return "UNBROKEN";
    case "reject":
    case "REJECT":
      return "REJECT";
    case "request_changes":
    case "BLOCKED":
      return "BLOCKED";
  }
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
  assignments: WorkerAssignment[];
  verdicts: VerdictRecord[];
  violations: ScopeViolation[];
  selectedWorkerId: string | null;
  selectedEntry: TelegraphicEntry | null;
  viewMode: SwarmViewMode;
  isLoading: boolean;
  error: string | null;
}

function emptyTelemetry(): OffloadTelemetry {
  return {
    groupLatencyMs: 0,
    neverStuckLatencyMs: 0,
    localRouterDiscoveries: 0,
    offloadRatioPercent: 0,
    tokenSavingsEstimate: 0,
    routerHealth: "down",
    lastUpdated: EPOCH_ISO,
  };
}

function emptySwarmData(): Pick<
  SwarmState,
  | "swimlanes"
  | "telemetry"
  | "scopeRadar"
  | "telegraphicEntries"
  | "assignments"
  | "verdicts"
  | "violations"
> {
  return {
    swimlanes: [],
    telemetry: emptyTelemetry(),
    scopeRadar: { nodes: [], violations: [] },
    telegraphicEntries: [],
    assignments: [],
    verdicts: [],
    violations: [],
  };
}

function copyAssignment(
  raw: NonNullable<SwarmGetStateResult["assignments"]>[number],
): WorkerAssignment {
  const assignment: WorkerAssignment = {
    swarmSessionId: raw.swarmSessionId,
    workerId: raw.workerId,
    assignedAt: raw.assignedAt,
    updatedAt: raw.updatedAt,
  };
  if (raw.commandId !== undefined) assignment.commandId = raw.commandId;
  if (raw.name !== undefined) assignment.name = raw.name;
  if (raw.role !== undefined) assignment.role = raw.role;
  if (raw.wave !== undefined) assignment.wave = raw.wave;
  if (raw.modelTier !== undefined) assignment.modelTier = raw.modelTier;
  if (raw.brief !== undefined) assignment.brief = raw.brief;
  if (raw.ownerFiles !== undefined) assignment.ownerFiles = [...raw.ownerFiles];
  if (raw.state !== undefined) assignment.state = raw.state;
  if (raw.remoteEnvironmentId !== undefined) {
    assignment.remoteEnvironmentId = raw.remoteEnvironmentId;
  }
  if (raw.remoteThreadId !== undefined) assignment.remoteThreadId = raw.remoteThreadId;
  return assignment;
}

function copyVerdict(raw: NonNullable<SwarmGetStateResult["verdicts"]>[number]): VerdictRecord {
  const verdict: VerdictRecord = {
    workerId: raw.workerId,
    round: raw.round,
    verdict: raw.verdict,
    reviewerId: raw.reviewerId,
    timestamp: raw.timestamp,
  };
  if (raw.reasoning !== undefined) verdict.reasoning = raw.reasoning;
  if (raw.wave !== undefined) verdict.wave = raw.wave;
  if (raw.modelTier !== undefined) verdict.modelTier = raw.modelTier;
  return verdict;
}

function copyViolation(
  raw: NonNullable<SwarmGetStateResult["violations"]>[number],
): ScopeViolation {
  const violation: ScopeViolation = {
    workerId: raw.workerId,
    filePath: raw.filePath,
    ownerFiles: [...raw.ownerFiles],
    violationType: raw.violationType,
    detectedAt: raw.detectedAt,
    guardRunId: raw.guardRunId,
  };
  if (raw.swarmSessionId !== undefined) violation.swarmSessionId = raw.swarmSessionId;
  if (raw.wave !== undefined) violation.wave = raw.wave;
  return violation;
}

function selectLatestVerdicts(verdicts: ReadonlyArray<VerdictRecord>): Map<string, VerdictRecord> {
  const latestByWorker = new Map<string, VerdictRecord>();
  for (const record of verdicts) {
    const existing = latestByWorker.get(record.workerId);
    if (
      !existing ||
      record.round > existing.round ||
      (record.round === existing.round && record.timestamp >= existing.timestamp)
    ) {
      latestByWorker.set(record.workerId, record);
    }
  }
  return latestByWorker;
}

function deriveScopeNodesFromOwners(
  owners: ReadonlyArray<{ workerId: string; ownerFiles: ReadonlyArray<string> }>,
  violatedWorkerIds: ReadonlySet<string>,
): ScopeNode[] {
  const nodes: ScopeNode[] = [];
  let index = 0;
  for (const owner of owners) {
    for (const file of owner.ownerFiles) {
      nodes.push({
        id: `node-${index++}`,
        label: file.split("/").pop() || file,
        workerId: owner.workerId,
        type: file.endsWith("/**") ? "directory" : "file",
        violations: violatedWorkerIds.has(owner.workerId),
        dependencies: [],
      });
    }
  }
  return nodes;
}

export function normalizeSwarmState(
  data: SwarmGetStateResult,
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
  const assignments = (data.assignments ?? []).map(copyAssignment);
  const verdicts = (data.verdicts ?? []).map(copyVerdict);
  const violations = (data.violations ?? []).map(copyViolation);
  const latestVerdictByWorker = selectLatestVerdicts(verdicts);

  const swimlanes: WaveSwimlane[] = data.swimlanes.map((swimlane) => ({
    wave: swimlane.wave,
    title: swimlane.title,
    workers: swimlane.workers.map((worker) => {
      const latestVerdict = latestVerdictByWorker.get(worker.id);
      const reviewStatus =
        latestVerdict &&
        (worker.reviewStatus === null || latestVerdict.round >= worker.reviewRounds)
          ? toReviewVerdict(latestVerdict.verdict)
          : worker.reviewStatus;
      const reviewRounds =
        latestVerdict && (worker.reviewRounds === 0 || latestVerdict.round > worker.reviewRounds)
          ? latestVerdict.round
          : worker.reviewRounds;
      return {
        ...worker,
        ownerFiles: [...worker.ownerFiles],
        reviewStatus,
        reviewRounds,
      };
    }),
  }));

  const seenWorkerIds = new Set(
    swimlanes.flatMap((swimlane) => swimlane.workers.map((worker) => worker.id)),
  );

  // Materialize swimlane cards only when persisted metadata includes a valid wave and model tier.
  for (const assignment of assignments) {
    if (seenWorkerIds.has(assignment.workerId)) continue;
    if (!isWaveId(assignment.wave) || !isModelTier(assignment.modelTier)) continue;

    const latestVerdict = latestVerdictByWorker.get(assignment.workerId);
    const card: WorkerCard = {
      id: assignment.workerId,
      name: assignment.name ?? assignment.workerId,
      wave: assignment.wave,
      role: assignment.role ?? "general",
      modelTier: assignment.modelTier,
      state: assignment.state ?? "idle",
      ownerFiles: assignment.ownerFiles ? [...assignment.ownerFiles] : [],
      reviewStatus: latestVerdict ? toReviewVerdict(latestVerdict.verdict) : null,
      reviewRounds: latestVerdict ? latestVerdict.round : 0,
      brief: assignment.brief ?? "",
      assignedAt: assignment.assignedAt,
      updatedAt: assignment.updatedAt,
    };

    const existingLane = swimlanes.find((lane) => lane.wave === assignment.wave);
    if (existingLane) {
      existingLane.workers.push(card);
    } else {
      swimlanes.push({
        wave: assignment.wave,
        title: assignment.wave,
        workers: [card],
      });
    }
    seenWorkerIds.add(assignment.workerId);
  }

  const violatedWorkerIds = new Set<string>([
    ...data.scopeRadar.violations,
    ...violations.map((violation) => violation.workerId),
  ]);

  const ownerSources: Array<{ workerId: string; ownerFiles: ReadonlyArray<string> }> =
    assignments.length > 0
      ? assignments.map((assignment) => ({
          workerId: assignment.workerId,
          ownerFiles: assignment.ownerFiles ?? [],
        }))
      : swimlanes.flatMap((swimlane) =>
          swimlane.workers.map((worker) => ({
            workerId: worker.id,
            ownerFiles: worker.ownerFiles,
          })),
        );

  const nodes =
    data.scopeRadar.nodes.length > 0
      ? data.scopeRadar.nodes.map((node) => ({
          ...node,
          violations: node.violations || violatedWorkerIds.has(node.workerId),
          dependencies: [...node.dependencies],
        }))
      : deriveScopeNodesFromOwners(ownerSources, violatedWorkerIds);

  return {
    swimlanes,
    telemetry: { ...data.telemetry },
    scopeRadar: {
      nodes,
      violations: Array.from(violatedWorkerIds),
    },
    telegraphicEntries: data.telegraphicEntries.map((entry) => {
      const normalized: TelegraphicEntry = {
        seq: entry.seq,
        agent: entry.agent,
        status: entry.status,
        delta: entry.delta,
        timestamp: entry.timestamp,
      };
      if (entry.fullDiff !== undefined) normalized.fullDiff = entry.fullDiff;
      if (entry.testOutput !== undefined) normalized.testOutput = entry.testOutput;
      if (entry.attackVectors !== undefined) normalized.attackVectors = [...entry.attackVectors];
      return normalized;
    }),
    assignments,
    verdicts,
    violations,
  };
}

const initialState: SwarmState = {
  ...emptySwarmData(),
  selectedWorkerId: null,
  selectedEntry: null,
  viewMode: "swimlanes",
  isLoading: true,
  error: null,
};

const swarmStateAtom = Atom.make<SwarmState>(initialState).pipe(Atom.keepAlive);

/** No permission atom to read when there is no environment to ask about. */
const noTelemetryPermissionAtom = Atom.make(false).pipe(Atom.keepAlive);

function updateSwarmState(updater: (prev: SwarmState) => SwarmState) {
  appAtomRegistry.set(swarmStateAtom, updater(appAtomRegistry.get(swarmStateAtom)));
}

export function useSwarm(environmentId?: EnvironmentId) {
  const state = useAtomValue(swarmStateAtom);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const targetEnvironmentId = environmentId ?? primaryEnvironmentId ?? null;
  const resolve = m;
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
  const canReadState = useAtomValue(
    targetEnvironmentId
      ? swarmCommands.getState.permissionAtom(targetEnvironmentId)
      : noTelemetryPermissionAtom,
  );
  const canReadTelemetry = useAtomValue(
    targetEnvironmentId
      ? swarmCommands.getTelemetry.permissionAtom(targetEnvironmentId)
      : noTelemetryPermissionAtom,
  );
  const canReorderWorker = useAtomValue(
    targetEnvironmentId
      ? swarmCommands.reorderWorker.permissionAtom(targetEnvironmentId)
      : noTelemetryPermissionAtom,
  );

  const loadForTarget = useStableCallback(
    async (envId: EnvironmentId | null, readState: boolean, readTelemetry: boolean) => {
      updateSwarmState((prev) => ({ ...prev, isLoading: true, error: null }));

      if (envId && readState) {
        const result = await runGetState({
          environmentId: envId,
          input: {},
        });
        if (result._tag === "Success") {
          const normalized = normalizeSwarmState(result.value);
          let nextTelemetry = normalized.telemetry;
          if (readTelemetry) {
            const telemetryResult = await runGetTelemetry({
              environmentId: envId,
              input: { windowHours: 24 },
            });
            if (telemetryResult._tag === "Success") {
              nextTelemetry = telemetryFromRouterMetrics(
                telemetryResult.value,
                normalized.telemetry,
              );
            }
          }
          updateSwarmState((prev) => ({
            ...prev,
            ...normalized,
            telemetry: nextTelemetry,
            isLoading: false,
          }));
          return;
        }
        const error = formatSwarmCommandError(result, resolve);
        updateSwarmState((prev) => ({
          ...prev,
          ...emptySwarmData(),
          isLoading: false,
          error: error ?? prev.error,
        }));
        return;
      }

      const empty = emptySwarmData();
      let nextTelemetry = empty.telemetry;
      if (envId && readTelemetry) {
        const result = await runGetTelemetry({
          environmentId: envId,
          input: { windowHours: 24 },
        });
        if (result._tag === "Success") {
          nextTelemetry = telemetryFromRouterMetrics(result.value, empty.telemetry);
        }
      }
      updateSwarmState((prev) => ({
        ...prev,
        ...empty,
        telemetry: nextTelemetry,
        isLoading: false,
      }));
    },
  );

  // oxlint-disable-next-line thesubject/no-unreasoned-state-sync -- Loads persisted swarm state and router telemetry whenever environment or permissions change
  useEffect(() => {
    void loadForTarget(targetEnvironmentId, canReadState, canReadTelemetry);
  }, [canReadState, canReadTelemetry, loadForTarget, targetEnvironmentId]);

  const refresh = () => loadForTarget(targetEnvironmentId, canReadState, canReadTelemetry);

  const selectWorker = (workerId: string | null) => {
    updateSwarmState((prev) => ({ ...prev, selectedWorkerId: workerId }));
  };

  const selectEntry = (entry: TelegraphicEntry | null) => {
    updateSwarmState((prev) => ({ ...prev, selectedEntry: entry }));
  };

  const setViewMode = (mode: SwarmViewMode) => {
    updateSwarmState((prev) => ({ ...prev, viewMode: mode }));
  };

  const reorderWorker = (workerId: string, targetWave: WaveId, targetIndex: number) => {
    updateSwarmState((prev) => {
      const sourceSwimlaneIndex = prev.swimlanes.findIndex((s) =>
        s.workers.some((w) => w.id === workerId),
      );
      if (sourceSwimlaneIndex === -1) return prev;

      const sourceSwimlane = prev.swimlanes[sourceSwimlaneIndex];
      if (!sourceSwimlane) return prev;
      const workerIndex = sourceSwimlane.workers.findIndex((w) => w.id === workerId);
      if (workerIndex === -1) return prev;

      const worker = sourceSwimlane.workers[workerIndex];
      if (!worker) return prev;

      const newSwimlanes = [...prev.swimlanes];
      newSwimlanes[sourceSwimlaneIndex] = {
        ...sourceSwimlane,
        workers: sourceSwimlane.workers.filter((w) => w.id !== workerId),
      };

      const targetSwimlaneIndex = newSwimlanes.findIndex((s) => s.wave === targetWave);
      if (targetSwimlaneIndex !== -1) {
        const targetSwimlane = newSwimlanes[targetSwimlaneIndex];
        if (targetSwimlane) {
          const newWorkers = [...targetSwimlane.workers];
          newWorkers.splice(targetIndex, 0, { ...worker, wave: targetWave });
          newSwimlanes[targetSwimlaneIndex] = { ...targetSwimlane, workers: newWorkers };
        }
      }

      return { ...prev, swimlanes: newSwimlanes };
    });

    if (targetEnvironmentId && canReorderWorker) {
      void runReorderWorker({
        environmentId: targetEnvironmentId,
        input: { workerId, targetWave, targetIndex },
      }).then((result) => {
        if (result._tag === "Success") {
          updateSwarmState((prev) => ({
            ...prev,
            ...normalizeSwarmState(result.value),
          }));
          return;
        }
        const error = formatSwarmCommandError(result, resolve);
        if (error) {
          updateSwarmState((prev) => ({ ...prev, error }));
        }
      });
    }
  };

  return {
    ...state,
    canReadState,
    canReadTelemetry,
    canReorderWorker,
    selectWorker,
    selectEntry,
    setViewMode,
    reorderWorker,
    refresh,
  };
}

/** Swarm commands: getState/reorderWorker use the real swarm RPCs; telemetry uses router metrics. */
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
