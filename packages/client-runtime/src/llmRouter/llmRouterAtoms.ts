import {
  type EnvironmentId,
  type LlmRouterGetMetricsInput,
  type LlmRouterGetSnapshotInput,
  type LlmRouterListLogsInput,
  type LlmRouterListModelsInput,
  type LlmRouterModelInfo,
  type LlmRouterSettingsSnapshot,
  type LlmRouterGetMetricsResult,
} from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import { Atom, AtomRegistry } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import {
  type AtomCommand,
  createEnvironmentQueryAtomFamily,
  selectEnvironmentQueryData,
} from "../state/runtime.ts";
import { createLlmRouterCommands, type LlmRouterMutationKind } from "./llmRouterCommands.ts";

const EMPTY_MODELS: ReadonlyArray<LlmRouterModelInfo> = [];

const runCommandQuery = Effect.fn("clientRuntime.llmRouter.runCommandQuery")(function* <
  Input,
  A,
  E,
>(
  command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, E>,
  input: Input,
) {
  const registry = yield* AtomRegistry.AtomRegistry;
  const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
  return yield* command.run(registry, {
    environmentId: supervisor.target.environmentId,
    input,
  });
});

export function createLlmRouterAtoms<R, ER>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, ER>,
) {
  const snapshotRevisionAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make(0).pipe(Atom.withLabel(`llm-router:snapshot-revision:${environmentId}`)),
  );
  const metricsRevisionAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make(0).pipe(Atom.withLabel(`llm-router:metrics-revision:${environmentId}`)),
  );

  const bumpRevisions = (
    environmentId: EnvironmentId,
    kind: LlmRouterMutationKind,
    registry: AtomRegistry.AtomRegistry,
  ) => {
    if (kind === "snapshot" || kind === "both") {
      registry.update(snapshotRevisionAtom(environmentId), (count) => count + 1);
    }
    if (kind === "metrics" || kind === "both") {
      registry.update(metricsRevisionAtom(environmentId), (count) => count + 1);
    }
  };

  const commands = createLlmRouterCommands(runtime, {
    onMutated: ({ environmentId, kind }, registry) => bumpRevisions(environmentId, kind, registry),
  });

  const snapshot = createEnvironmentQueryAtomFamily(runtime, {
    label: "llm-router:snapshot",
    staleTimeMs: 15_000,
    refreshTrigger: ({ environmentId }) => snapshotRevisionAtom(environmentId),
    execute: (input: LlmRouterGetSnapshotInput) => runCommandQuery(commands.getSnapshot, input),
  });

  const models = createEnvironmentQueryAtomFamily(runtime, {
    label: "llm-router:models",
    staleTimeMs: 30_000,
    refreshTrigger: ({ environmentId }) => snapshotRevisionAtom(environmentId),
    execute: (input: LlmRouterListModelsInput) => runCommandQuery(commands.listModels, input),
  });

  const metrics = createEnvironmentQueryAtomFamily(runtime, {
    label: "llm-router:metrics",
    staleTimeMs: 15_000,
    refreshTrigger: ({ environmentId }) => metricsRevisionAtom(environmentId),
    execute: (input: LlmRouterGetMetricsInput) => runCommandQuery(commands.getMetrics, input),
  });

  const logs = createEnvironmentQueryAtomFamily(runtime, {
    label: "llm-router:logs",
    staleTimeMs: 10_000,
    refreshTrigger: ({ environmentId }) => metricsRevisionAtom(environmentId),
    execute: (input: LlmRouterListLogsInput) => runCommandQuery(commands.listLogs, input),
  });

  const snapshotValueAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get): LlmRouterSettingsSnapshot | null =>
      selectEnvironmentQueryData(
        get(snapshot({ environmentId, input: {} satisfies LlmRouterGetSnapshotInput })),
      ),
    ).pipe(Atom.withLabel(`llm-router:snapshot-value:${environmentId}`)),
  );

  const modelsValueAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make(
      (get): ReadonlyArray<LlmRouterModelInfo> =>
        selectEnvironmentQueryData(
          get(
            models({
              environmentId,
              input: { includeDisabled: true } satisfies LlmRouterListModelsInput,
            }),
          ),
        )?.models ?? EMPTY_MODELS,
    ).pipe(Atom.withLabel(`llm-router:models-value:${environmentId}`)),
  );

  const metricsValueAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get): LlmRouterGetMetricsResult | null =>
      selectEnvironmentQueryData(
        get(
          metrics({ environmentId, input: { windowHours: 24 } satisfies LlmRouterGetMetricsInput }),
        ),
      ),
    ).pipe(Atom.withLabel(`llm-router:metrics-value:${environmentId}`)),
  );

  const canReadAtom = (environmentId: EnvironmentId | null) =>
    commands.getSnapshot.permissionAtom(environmentId);
  const canManageProvidersAtom = (environmentId: EnvironmentId | null) =>
    commands.upsertProvider.permissionAtom(environmentId);
  const canWriteSettingsAtom = (environmentId: EnvironmentId | null) =>
    commands.updateSettings.permissionAtom(environmentId);

  const permissionSummaryAtom = Atom.family((environmentId: EnvironmentId | null) =>
    Atom.make((get) => ({
      canRead: get(canReadAtom(environmentId)),
      canManageProviders: get(canManageProvidersAtom(environmentId)),
      canWriteSettings: get(canWriteSettingsAtom(environmentId)),
    })).pipe(Atom.withLabel(`llm-router:permissions:${environmentId ?? "none"}`)),
  );

  return {
    commands,
    snapshot,
    models,
    metrics,
    logs,
    snapshotValueAtom,
    modelsValueAtom,
    metricsValueAtom,
    invalidate: (
      registry: AtomRegistry.AtomRegistry,
      environmentId: EnvironmentId,
      kind: LlmRouterMutationKind = "both",
    ) => bumpRevisions(environmentId, kind, registry),
    permissions: {
      canReadAtom,
      canManageProvidersAtom,
      canWriteSettingsAtom,
      summaryAtom: permissionSummaryAtom,
    },
    defaultInputs: {
      snapshot: {} satisfies LlmRouterGetSnapshotInput,
      models: { includeDisabled: true } satisfies LlmRouterListModelsInput,
      metrics: { windowHours: 24 } satisfies LlmRouterGetMetricsInput,
      logs: { limit: 200 } satisfies LlmRouterListLogsInput,
    },
  } as const;
}

export type LlmRouterAtoms = ReturnType<typeof createLlmRouterAtoms>;
