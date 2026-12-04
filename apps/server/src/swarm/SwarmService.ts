import {
  type SwarmGetStateResult,
  SwarmModelTier,
  type SwarmReorderWorkerInput,
  type SwarmScopeViolation,
  type SwarmVerdictRecord,
  SwarmWaveId,
  type SwarmWorkerAssignment,
  type SwarmWorkerCard,
} from "@thesubject/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as SwarmAssignmentStore from "../persistence/SwarmAssignmentStore.ts";
import * as SwarmVerdictStore from "./SwarmVerdictStore.ts";
import * as SwarmViolationStore from "./SwarmViolationStore.ts";

const EPOCH_ISO = "1970-01-01T00:00:00.000Z";

const WAVE_TITLES: Readonly<Record<SwarmWaveId, string>> = {
  W1: "Wave 1: Core Router & Scope Contracts",
  W2: "Wave 2: Server Effect Services",
  W3: "Wave 3: T3→Subject Transform & Multi-Surface Wiring",
};

const isSwarmWaveId = Schema.is(SwarmWaveId);
const isSwarmModelTier = Schema.is(SwarmModelTier);

const emptyState: SwarmGetStateResult = {
  swimlanes: (["W1", "W2", "W3"] as const).map((wave) => ({
    wave,
    title: WAVE_TITLES[wave],
    workers: [],
  })),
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
};

const toWorkerCard = (assignment: SwarmWorkerAssignment): SwarmWorkerCard | undefined => {
  if (assignment.wave === undefined || !isSwarmWaveId(assignment.wave)) {
    return undefined;
  }
  if (assignment.modelTier === undefined || !isSwarmModelTier(assignment.modelTier)) {
    return undefined;
  }
  return {
    id: assignment.workerId,
    name: assignment.name ?? assignment.workerId,
    wave: assignment.wave,
    role: assignment.role ?? "general",
    modelTier: assignment.modelTier,
    state: assignment.state ?? "idle",
    ownerFiles: assignment.ownerFiles ? [...assignment.ownerFiles] : [],
    reviewStatus: null,
    reviewRounds: 0,
    brief: assignment.brief ?? "",
    assignedAt: assignment.assignedAt,
    updatedAt: assignment.updatedAt,
  };
};

const buildStateFromDurableRecords = (
  assignments: ReadonlyArray<SwarmWorkerAssignment>,
  verdicts: ReadonlyArray<SwarmVerdictRecord>,
  violations: ReadonlyArray<SwarmScopeViolation>,
): SwarmGetStateResult => {
  if (assignments.length === 0 && verdicts.length === 0 && violations.length === 0) {
    return emptyState;
  }

  const workersByWave = new Map<SwarmWaveId, Array<SwarmWorkerCard>>([
    ["W1", []],
    ["W2", []],
    ["W3", []],
  ]);

  let lastUpdated = EPOCH_ISO;
  for (const assignment of assignments) {
    if (assignment.updatedAt > lastUpdated) {
      lastUpdated = assignment.updatedAt;
    }
    const card = toWorkerCard(assignment);
    if (card !== undefined) {
      workersByWave.get(card.wave)?.push(card);
    }
  }
  for (const verdict of verdicts) {
    if (verdict.timestamp > lastUpdated) {
      lastUpdated = verdict.timestamp;
    }
  }
  for (const violation of violations) {
    if (violation.detectedAt > lastUpdated) {
      lastUpdated = violation.detectedAt;
    }
  }

  return {
    swimlanes: (["W1", "W2", "W3"] as const).map((wave) => ({
      wave,
      title: WAVE_TITLES[wave],
      workers: workersByWave.get(wave) ?? [],
    })),
    telemetry: {
      ...emptyState.telemetry,
      lastUpdated,
    },
    scopeRadar: { nodes: [], violations: [] },
    telegraphicEntries: [],
    assignments: [...assignments],
    verdicts: [...verdicts],
    violations: [...violations],
  };
};

const reorderInState = (
  current: SwarmGetStateResult,
  { workerId, targetWave, targetIndex }: SwarmReorderWorkerInput,
): SwarmGetStateResult => {
  const sourceSwimlaneIndex = current.swimlanes.findIndex((swimlane) =>
    swimlane.workers.some((worker) => worker.id === workerId),
  );
  if (sourceSwimlaneIndex === -1) return current;

  const sourceSwimlane = current.swimlanes[sourceSwimlaneIndex];
  if (!sourceSwimlane) return current;
  const workerIndex = sourceSwimlane.workers.findIndex((worker) => worker.id === workerId);
  const worker = sourceSwimlane.workers[workerIndex];
  if (!worker) return current;

  const swimlanes = current.swimlanes.map((swimlane, index) =>
    index === sourceSwimlaneIndex
      ? { ...swimlane, workers: swimlane.workers.filter((item) => item.id !== workerId) }
      : swimlane,
  );
  const targetSwimlaneIndex = swimlanes.findIndex((swimlane) => swimlane.wave === targetWave);
  const targetSwimlane = swimlanes[targetSwimlaneIndex];
  if (!targetSwimlane) return current;

  const workers = [...targetSwimlane.workers];
  workers.splice(targetIndex, 0, { ...worker, wave: targetWave });
  swimlanes[targetSwimlaneIndex] = { ...targetSwimlane, workers };
  return { ...current, swimlanes };
};

export class SwarmService extends Context.Service<
  SwarmService,
  {
    readonly getState: () => Effect.Effect<SwarmGetStateResult>;
    readonly addWorker: (
      assignment: SwarmWorkerAssignment,
    ) => Effect.Effect<SwarmWorkerAssignment, SwarmAssignmentStore.SwarmAssignmentStoreError>;
    readonly reorderWorker: (input: SwarmReorderWorkerInput) => Effect.Effect<SwarmGetStateResult>;
    readonly replaceState: (state: SwarmGetStateResult) => Effect.Effect<void>;
  }
>()("thesubject/swarm/SwarmService") {}

const make = Effect.gen(function* () {
  const assignmentStore = yield* SwarmAssignmentStore.SwarmAssignmentStore;
  const verdictStore = yield* Effect.serviceOption(SwarmVerdictStore.SwarmVerdictStore);
  const violationStore = yield* Effect.serviceOption(SwarmViolationStore.SwarmViolationStore);
  let overrideState: SwarmGetStateResult | undefined;

  const readDurableState = Effect.fn("SwarmService.readDurableState")(function* () {
    const assignments = yield* assignmentStore.listAll().pipe(
      Effect.tapError((cause) => Effect.logWarning("SwarmService.listAll failed", { cause })),
      Effect.orElseSucceed(() => [] as ReadonlyArray<SwarmWorkerAssignment>),
    );
    const verdicts = Option.isSome(verdictStore)
      ? yield* verdictStore.value.getAll().pipe(
          Effect.tapError((cause) =>
            Effect.logWarning("SwarmService.verdicts.getAll failed", { cause }),
          ),
          Effect.orElseSucceed(() => [] as ReadonlyArray<SwarmVerdictRecord>),
        )
      : ([] as ReadonlyArray<SwarmVerdictRecord>);
    const violations = Option.isSome(violationStore)
      ? yield* violationStore.value.getAll().pipe(
          Effect.tapError((cause) =>
            Effect.logWarning("SwarmService.violations.getAll failed", { cause }),
          ),
          Effect.orElseSucceed(() => [] as ReadonlyArray<SwarmScopeViolation>),
        )
      : ([] as ReadonlyArray<SwarmScopeViolation>);
    return buildStateFromDurableRecords(assignments, verdicts, violations);
  });

  return SwarmService.of({
    getState: Effect.fn("SwarmService.getState")(function* () {
      if (overrideState !== undefined) {
        return overrideState;
      }
      return yield* readDurableState();
    }),

    addWorker: Effect.fn("SwarmService.addWorker")(function* (assignment) {
      overrideState = undefined;
      return yield* assignmentStore.upsert(assignment);
    }),

    replaceState: Effect.fn("SwarmService.replaceState")((next) =>
      Effect.sync(() => {
        overrideState = next;
      }),
    ),

    reorderWorker: Effect.fn("SwarmService.reorderWorker")(function* (input) {
      if (overrideState !== undefined) {
        overrideState = reorderInState(overrideState, input);
        return overrideState;
      }

      const assignments = yield* assignmentStore.listAll().pipe(
        Effect.tapError((cause) => Effect.logWarning("SwarmService.listAll failed", { cause })),
        Effect.orElseSucceed(() => [] as ReadonlyArray<SwarmWorkerAssignment>),
      );
      const target = assignments.find((item) => item.workerId === input.workerId);
      if (target !== undefined) {
        const updatedAt = DateTime.formatIso(yield* DateTime.now);
        yield* assignmentStore
          .updateWave({
            swarmSessionId: target.swarmSessionId,
            workerId: target.workerId,
            wave: input.targetWave,
            updatedAt,
          })
          .pipe(
            Effect.tapError((cause) =>
              Effect.logWarning("SwarmService.updateWave failed", { cause }),
            ),
            Effect.ignore,
          );
      }
      const next = yield* readDurableState();
      return reorderInState(next, input);
    }),
  });
});

export const layer = Layer.effect(SwarmService, make);
