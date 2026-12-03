import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  NodeId,
  type OrchestrationV2ThreadProjection,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  type ServerProvider,
  ThreadId,
} from "@thesubject/contracts";
import type * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as GitHygieneGuard from "../git/GitHygieneGuard.ts";
import type { McpInvocationScope } from "../mcp/McpInvocationContext.ts";
import * as OrchestratorMcpService from "../mcp/OrchestratorMcpService.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as RemoteDelegation from "../peer/RemoteDelegation.ts";
import Migration128 from "../persistence/Migrations/128_SwarmRuntime.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SwarmAssignmentStore from "../persistence/SwarmAssignmentStore.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as SwarmService from "./SwarmService.ts";
import * as SwarmVerdictStore from "./SwarmVerdictStore.ts";
import * as SwarmViolationStore from "./SwarmViolationStore.ts";

const makeDiskSwarmLayer = (dbPath: string) => {
  const storeLayer = SwarmAssignmentStore.layer.pipe(
    Layer.provideMerge(SqlitePersistence.layerFromPath(dbPath)),
    Layer.provide(NodeServices.layer),
  );
  return SwarmService.layer.pipe(Layer.provideMerge(storeLayer));
};

const makeMemoryPersistenceLayer = () => {
  const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });
  const migrated = Layer.effectDiscard(Migration128).pipe(Layer.provideMerge(sqlite));
  const assignmentStoreLayer = SwarmAssignmentStore.layer.pipe(Layer.provideMerge(migrated));
  const verdictStoreLayer = SwarmVerdictStore.layer.pipe(Layer.provideMerge(migrated));
  const violationStoreLayer = SwarmViolationStore.layer.pipe(Layer.provideMerge(migrated));
  const swarmLayer = SwarmService.layer.pipe(Layer.provideMerge(assignmentStoreLayer));
  const guardLayer = GitHygieneGuard.layer;
  return Layer.mergeAll(
    migrated,
    assignmentStoreLayer,
    verdictStoreLayer,
    violationStoreLayer,
    swarmLayer,
    guardLayer,
  );
};

const makeOrchestratorLayer = <E>(input: {
  readonly assignmentStoreLayer: Layer.Layer<SwarmAssignmentStore.SwarmAssignmentStore, E>;
  readonly parentThreadId: ThreadId;
  readonly childThreadId: ThreadId;
  readonly parentRunId: RunId;
  readonly parentNodeId: NodeId;
  readonly projectId: ProjectId;
  readonly codexInstanceId: ProviderInstanceId;
  readonly remoteEnvId: EnvironmentId;
  readonly remoteThreadId: ThreadId;
}) => {
  const recordedCommands: Array<unknown> = [];
  const receiptCommandIds = new Set<string>();
  const subagents: Array<Record<string, unknown>> = [];
  let taskCounter = 0;

  const provider: ServerProvider = {
    instanceId: input.codexInstanceId,
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: "test",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-03T00:00:00.000Z",
    models: [{ slug: "gpt-5.4", name: "gpt-5.4", isCustom: false, capabilities: null }],
    slashCommands: [],
    skills: [],
  };

  const parentProjection = () =>
    ({
      thread: {
        id: input.parentThreadId,
        projectId: input.projectId,
        title: "Swarm coordinator",
        createdBy: "user",
        creationSource: "web",
        modelSelection: { instanceId: input.codexInstanceId, model: "gpt-5.4" },
        runtimeMode: "full-access",
        interactionMode: "default",
      },
      runs: [
        {
          id: input.parentRunId,
          ordinal: 1,
          status: "running",
          rootNodeId: input.parentNodeId,
          providerInstanceId: input.codexInstanceId,
          modelSelection: { instanceId: input.codexInstanceId, model: "gpt-5.4" },
        },
      ],
      contextTransfers: [],
      subagents,
    }) as unknown as OrchestrationV2ThreadProjection;

  const childProjection = {
    thread: { id: input.childThreadId, title: "Child worker" },
    runs: [],
    contextTransfers: [],
    messages: [],
    subagents: [],
    providerThreads: [],
    providerTurns: [],
    runtimeRequests: [],
    turnItems: [],
  } as unknown as OrchestrationV2ThreadProjection;

  const dependencies = Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    input.assignmentStoreLayer,
    Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
    Layer.mock(GitVcsDriver.GitVcsDriver)({}),
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      hasReceipt: (commandId) => Effect.succeed(receiptCommandIds.has(commandId)),
      delegatedTaskResultPending: () => Effect.succeed(false),
      getThreadRecords: (threadId) =>
        Effect.succeed(threadId === input.parentThreadId ? parentProjection() : childProjection),
      dispatch: (command) =>
        Effect.sync(() => {
          recordedCommands.push(command);
          const commandId = (command as { readonly commandId: string }).commandId;
          if (!receiptCommandIds.has(commandId)) {
            receiptCommandIds.add(commandId);
            taskCounter += 1;
            subagents.push({
              id: NodeId.make(`node:matrix-local-${taskCounter}`),
              threadId: input.parentThreadId,
              origin: "app_owned",
              childThreadId: input.childThreadId,
              providerInstanceId: input.codexInstanceId,
              driver: "codex",
              model: "gpt-5.4",
              status: "queued",
              result: null,
            });
          }
          const latest = subagents[subagents.length - 1]!;
          return {
            sequence: recordedCommands.length,
            storedEvents: [{ event: { type: "subagent.updated", payload: latest } }],
          } as never;
        }),
    }),
    ServerSettings.layerTest(),
    Layer.mock(ProviderRegistry.ProviderRegistry)({
      getProviders: Effect.succeed([provider]),
      refreshInstance: () => Effect.succeed([provider]),
    }),
    Layer.succeed(
      ProviderAdapterRegistry.ProviderAdapterRegistryV2,
      ProviderAdapterRegistry.ProviderAdapterRegistryV2.of({
        list: () => Effect.succeed([input.codexInstanceId]),
        get: (instanceId) =>
          Effect.succeed({
            instanceId,
          } as unknown as ProviderAdapter.ProviderAdapterV2["Service"]),
      }),
    ),
    Layer.mock(ProjectService.ProjectService)({ getById: () => Effect.succeedNone }),
    Layer.mock(SecretRequests.SecretRequests)({}),
    Layer.mock(ScheduledTaskService.ScheduledTaskService)({}),
    Layer.mock(RemoteDelegation.RemoteDelegation)({
      delegate: () =>
        Effect.sync(() => {
          const remoteTaskId = NodeId.make("node:matrix-remote-1");
          subagents.push({
            id: remoteTaskId,
            threadId: input.parentThreadId,
            origin: "app_owned",
            childThreadId: null,
            remoteChild: {
              environmentId: input.remoteEnvId,
              threadId: input.remoteThreadId,
              label: "Linked Remote",
            },
            providerInstanceId: input.codexInstanceId,
            driver: "remote",
            model: "claude-sonnet-4-6",
            status: "running",
            result: null,
          });
          return { taskId: remoteTaskId };
        }),
      runStatus: () => Effect.succeed("running"),
    }),
  );

  return {
    layer: OrchestratorMcpService.layer.pipe(Layer.provideMerge(dependencies)),
    recordedCommands,
  };
};

describe("Swarm Verification Matrix", () => {
  it.effect("coldRestart: assignments persist across SwarmService cold restarts", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "swarm-matrix-cold-" });
        const dbPath = path.join(tempDir, "state.sqlite");

        yield* Effect.gen(function* () {
          const swarm = yield* SwarmService.SwarmService;
          const workers = [
            {
              swarmSessionId: "swarm-cold-matrix",
              workerId: "worker-w1",
              commandId: "cmd-w1",
              name: "contracts-ops",
              role: "implementation" as const,
              wave: "W1",
              modelTier: "tier-1",
              brief: "Add swarm contracts",
              ownerFiles: ["packages/contracts/src/swarm.ts"],
              state: "completed" as const,
              assignedAt: "2026-12-03T10:00:00.000Z",
              updatedAt: "2026-12-03T10:01:00.000Z",
            },
            {
              swarmSessionId: "swarm-cold-matrix",
              workerId: "worker-w2",
              commandId: "cmd-w2",
              name: "store-ops",
              role: "implementation" as const,
              wave: "W2",
              modelTier: "tier-2",
              brief: "Implement assignment store",
              ownerFiles: ["apps/server/src/persistence/SwarmAssignmentStore.ts"],
              state: "running" as const,
              assignedAt: "2026-12-03T10:02:00.000Z",
              updatedAt: "2026-12-03T10:03:00.000Z",
            },
            {
              swarmSessionId: "swarm-cold-matrix",
              workerId: "worker-w3",
              commandId: "cmd-w3",
              name: "ui-ops",
              role: "design" as const,
              wave: "W3",
              modelTier: "tier-3",
              brief: "Wire dashboard hook",
              ownerFiles: ["apps/web/src/hooks/useSwarm.ts"],
              state: "queued" as const,
              assignedAt: "2026-12-03T10:04:00.000Z",
              updatedAt: "2026-12-03T10:05:00.000Z",
            },
          ];

          for (const worker of workers) {
            yield* swarm.addWorker(worker);
          }

          const beforeRestart = yield* swarm.getState();
          expect(beforeRestart.assignments).toHaveLength(3);
          expect(beforeRestart.swimlanes.flatMap((lane) => lane.workers)).toHaveLength(3);
        }).pipe(Effect.provide(makeDiskSwarmLayer(dbPath)));

        yield* Effect.gen(function* () {
          const swarm = yield* SwarmService.SwarmService;
          const afterRestart = yield* swarm.getState();

          expect(afterRestart.assignments).toHaveLength(3);
          const allCards = afterRestart.swimlanes.flatMap((lane) => lane.workers);
          expect(allCards).toHaveLength(3);
          expect(
            allCards.map((card) => ({
              id: card.id,
              wave: card.wave,
              modelTier: card.modelTier,
              brief: card.brief,
            })),
          ).toEqual([
            {
              id: "worker-w1",
              wave: "W1",
              modelTier: "tier-1",
              brief: "Add swarm contracts",
            },
            {
              id: "worker-w2",
              wave: "W2",
              modelTier: "tier-2",
              brief: "Implement assignment store",
            },
            {
              id: "worker-w3",
              wave: "W3",
              modelTier: "tier-3",
              brief: "Wire dashboard hook",
            },
          ]);
        }).pipe(Effect.provide(makeDiskSwarmLayer(dbPath)));
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  );

  it.effect(
    "missingPartialMetadata: handles omitted wave/modelTier/brief without fabrication",
    () =>
      Effect.gen(function* () {
        const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;
        const swarm = yield* SwarmService.SwarmService;

        yield* store.upsert({
          swarmSessionId: "swarm-partial",
          workerId: "worker-legacy",
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });
        yield* store.upsert({
          swarmSessionId: "swarm-partial",
          workerId: "worker-wave-only",
          wave: "W1",
          assignedAt: "2026-12-03T10:01:00.000Z",
          updatedAt: "2026-12-03T10:01:00.000Z",
        });
        yield* store.upsert({
          swarmSessionId: "swarm-partial",
          workerId: "worker-full",
          wave: "W2",
          modelTier: "tier-2",
          brief: "Complete assignment",
          assignedAt: "2026-12-03T10:02:00.000Z",
          updatedAt: "2026-12-03T10:02:00.000Z",
        });

        const state = yield* swarm.getState();
        expect(state.assignments).toHaveLength(3);

        const legacy = state.assignments?.find((item) => item.workerId === "worker-legacy");
        expect(legacy?.wave).toBeUndefined();
        expect(legacy?.modelTier).toBeUndefined();
        expect(legacy?.brief).toBeUndefined();

        const waveOnly = state.assignments?.find((item) => item.workerId === "worker-wave-only");
        expect(waveOnly?.wave).toBe("W1");
        expect(waveOnly?.modelTier).toBeUndefined();
        expect(waveOnly?.brief).toBeUndefined();

        const full = state.assignments?.find((item) => item.workerId === "worker-full");
        expect(full?.wave).toBe("W2");
        expect(full?.modelTier).toBe("tier-2");
        expect(full?.brief).toBe("Complete assignment");

        // Only assignments with both valid wave and modelTier materialize swimlane cards.
        expect(state.swimlanes.flatMap((lane) => lane.workers).map((card) => card.id)).toEqual([
          "worker-full",
        ]);
      }).pipe(Effect.provide(makeMemoryPersistenceLayer())),
  );

  it.effect(
    "idempotentRetry: duplicate OrchestratorMcpService.delegateTask with same clientRequestId preserves original record",
    () =>
      Effect.gen(function* () {
        const parentThreadId = ThreadId.make("thread:matrix-retry-parent");
        const childThreadId = ThreadId.make("thread:matrix-retry-child");
        const parentRunId = RunId.make("run:matrix-retry-parent");
        const parentNodeId = NodeId.make("node:matrix-retry-root");
        const projectId = ProjectId.make("project:matrix-retry");
        const codexInstanceId = ProviderInstanceId.make("codex");
        const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });
        const migrated = Layer.effectDiscard(Migration128).pipe(Layer.provideMerge(sqlite));
        const storeLayer = SwarmAssignmentStore.layer.pipe(Layer.provideMerge(migrated));
        const { layer: orchestratorLayer } = makeOrchestratorLayer({
          assignmentStoreLayer: storeLayer,
          parentThreadId,
          childThreadId,
          parentRunId,
          parentNodeId,
          projectId,
          codexInstanceId,
          remoteEnvId: EnvironmentId.make("env:matrix-remote"),
          remoteThreadId: ThreadId.make("thread:matrix-remote"),
        });

        const scope: McpInvocationScope = {
          environmentId: EnvironmentId.make("env:matrix-local"),
          requestNamespace: "session-matrix-retry",
          thread: {
            threadId: parentThreadId,
            providerSessionId: "provider-session:matrix-retry",
            providerInstanceId: codexInstanceId,
          },
          client: undefined,
          capabilities: new Set(["orchestration"]),
          issuedAt: 1,
        };

        yield* Effect.gen(function* () {
          const mcp = yield* OrchestratorMcpService.OrchestratorMcpService;
          const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;

          const first = yield* mcp.delegateTask(scope, {
            task: "Persist initial worker assignment.",
            title: "Retry Worker",
            role: "implementation",
            wave: "W2",
            modelTier: "tier-2",
            brief: "Original brief",
            ownerFiles: ["apps/server/src/persistence/SwarmAssignmentStore.ts"],
            mode: "async",
            clientRequestId: "cmd-123",
          });

          const second = yield* mcp.delegateTask(scope, {
            task: "Persist initial worker assignment.",
            title: "Retry Worker",
            role: "implementation",
            wave: "W2",
            modelTier: "tier-2",
            brief: "Original brief",
            ownerFiles: ["apps/server/src/persistence/SwarmAssignmentStore.ts"],
            mode: "async",
            clientRequestId: "cmd-123",
          });

          const thirdMutated = yield* mcp.delegateTask(scope, {
            task: "Attempt overwriting existing assignment.",
            title: "Mutated Worker",
            role: "review",
            wave: "W3",
            modelTier: "tier-4",
            brief: "Mutated brief should not overwrite",
            ownerFiles: ["apps/web/src/hooks/useSwarm.ts"],
            mode: "async",
            clientRequestId: "cmd-123",
          });

          expect(second.taskId).toBe(first.taskId);
          expect(thirdMutated.taskId).toBe(first.taskId);

          const stored = yield* store.getAll(parentThreadId);
          expect(stored).toHaveLength(1);
          expect(stored[0]?.workerId).toBe(first.taskId);
          expect(stored[0]?.wave).toBe("W2");
          expect(stored[0]?.modelTier).toBe("tier-2");
          expect(stored[0]?.brief).toBe("Original brief");
          expect(stored[0]?.role).toBe("implementation");
          expect(stored[0]?.ownerFiles).toEqual([
            "apps/server/src/persistence/SwarmAssignmentStore.ts",
          ]);
        }).pipe(Effect.provide(orchestratorLayer));
      }),
  );

  it.effect(
    "verdictPersistence: SwarmVerdictStore persists ordered rounds idempotently across queries",
    () =>
      Effect.gen(function* () {
        const assignmentStore = yield* SwarmAssignmentStore.SwarmAssignmentStore;
        const verdictStore = yield* SwarmVerdictStore.SwarmVerdictStore;

        yield* assignmentStore.upsert({
          swarmSessionId: "swarm-verdicts",
          workerId: "worker-1",
          wave: "W2",
          modelTier: "tier-2",
          brief: "Assignment store",
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });

        const round1 = yield* verdictStore.upsert({
          workerId: "worker-1",
          round: 1,
          verdict: "approve",
          reviewerId: "reviewer-1",
          timestamp: "2026-12-03T10:05:00.000Z",
          reasoning: "Good work",
        });

        const round1Duplicate = yield* verdictStore.upsert({
          workerId: "worker-1",
          round: 1,
          verdict: "reject",
          reviewerId: "reviewer-other",
          timestamp: "2026-12-03T10:06:00.000Z",
          reasoning: "Must not overwrite round 1",
        });
        expect(round1Duplicate).toEqual(round1);

        yield* verdictStore.upsert({
          workerId: "worker-1",
          round: 2,
          verdict: "request_changes",
          reviewerId: "reviewer-1",
          timestamp: "2026-12-03T10:07:00.000Z",
          reasoning: "Add cold restart test",
        });

        const byWorker = yield* verdictStore.getByWorker("worker-1");
        expect(byWorker).toHaveLength(2);
        expect(byWorker.map((entry) => [entry.round, entry.verdict, entry.reasoning])).toEqual([
          [1, "approve", "Good work"],
          [2, "request_changes", "Add cold restart test"],
        ]);

        const bySession = yield* verdictStore.getAll("swarm-verdicts");
        expect(bySession).toHaveLength(2);
      }).pipe(Effect.provide(makeMemoryPersistenceLayer())),
  );

  it.effect(
    "violationProvenance: GitHygieneGuard persists real outside_owner_files violations to SwarmViolationStore",
    () =>
      Effect.gen(function* () {
        const guard = yield* GitHygieneGuard.GitHygieneGuard;
        const violationStore = yield* SwarmViolationStore.SwarmViolationStore;

        const audit = yield* guard.audit({
          paths: ["src/allowed.ts", "src/forbidden.ts"],
          ownerFiles: ["src/allowed.ts"],
          workerId: "worker-1",
          guardRunId: "run-456",
          swarmSessionId: "swarm-violations",
          wave: "W4",
          detectedAt: "2026-12-03T10:10:00.000Z",
        });

        expect(audit.ok).toBe(false);
        expect(audit.violations.some((item) => item.category === "outside_owner_files")).toBe(true);

        // Repeat the same guard run id to verify idempotency.
        yield* guard.audit({
          paths: ["src/allowed.ts", "src/forbidden.ts"],
          ownerFiles: ["src/allowed.ts"],
          workerId: "worker-1",
          guardRunId: "run-456",
          swarmSessionId: "swarm-violations",
          wave: "W4",
          detectedAt: "2026-12-03T10:10:00.000Z",
        });

        const workerViolations = yield* violationStore.getByWorker("worker-1");
        expect(workerViolations).toHaveLength(1);
        expect(workerViolations[0]).toEqual({
          workerId: "worker-1",
          filePath: "src/forbidden.ts",
          ownerFiles: ["src/allowed.ts"],
          violationType: "outside_owner_files",
          detectedAt: "2026-12-03T10:10:00.000Z",
          guardRunId: "run-456",
          swarmSessionId: "swarm-violations",
          wave: "W4",
        });

        const sessionViolations = yield* violationStore.getAll("swarm-violations");
        expect(sessionViolations).toEqual(workerViolations);
      }).pipe(Effect.provide(makeMemoryPersistenceLayer())),
  );

  it.effect(
    "remoteDelegation: preserves RemoteDelegation identity and result semantics alongside persisted assignment metadata",
    () =>
      Effect.gen(function* () {
        const parentThreadId = ThreadId.make("thread:matrix-remote-parent");
        const childThreadId = ThreadId.make("thread:matrix-remote-local-child");
        const parentRunId = RunId.make("run:matrix-remote-parent");
        const parentNodeId = NodeId.make("node:matrix-remote-root");
        const projectId = ProjectId.make("project:matrix-remote");
        const codexInstanceId = ProviderInstanceId.make("codex");
        const remoteEnvId = EnvironmentId.make("env:matrix-linked-mac");
        const remoteThreadId = ThreadId.make("thread:matrix-linked-remote");

        const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });
        const migrated = Layer.effectDiscard(Migration128).pipe(Layer.provideMerge(sqlite));
        const storeLayer = SwarmAssignmentStore.layer.pipe(Layer.provideMerge(migrated));
        const { layer: orchestratorLayer } = makeOrchestratorLayer({
          assignmentStoreLayer: storeLayer,
          parentThreadId,
          childThreadId,
          parentRunId,
          parentNodeId,
          projectId,
          codexInstanceId,
          remoteEnvId,
          remoteThreadId,
        });

        const scope: McpInvocationScope = {
          environmentId: EnvironmentId.make("env:matrix-local"),
          requestNamespace: "session-matrix-remote",
          thread: {
            threadId: parentThreadId,
            providerSessionId: "provider-session:matrix-remote",
            providerInstanceId: codexInstanceId,
          },
          client: undefined,
          capabilities: new Set(["orchestration"]),
          issuedAt: 1,
        };

        yield* Effect.gen(function* () {
          const mcp = yield* OrchestratorMcpService.OrchestratorMcpService;
          const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;

          const localResult = yield* mcp.delegateTask(scope, {
            task: "Run local task.",
            title: "Local Worker",
            role: "implementation",
            wave: "W3",
            modelTier: "tier-1",
            brief: "Local co-located worker",
            ownerFiles: ["apps/server/src/swarm/SwarmService.ts"],
            mode: "async",
            clientRequestId: "local-cmd-1",
          });

          const remoteResult = yield* mcp.delegateTask(scope, {
            task: "Run remote task.",
            title: "Remote Worker",
            role: "test",
            wave: "W3",
            modelTier: "tier-2",
            brief: "Remote linked worker",
            ownerFiles: ["apps/web/src/hooks/useSwarm.ts"],
            target: {
              environmentId: remoteEnvId,
              model: "claude-sonnet-4-6",
            },
            mode: "async",
            clientRequestId: "remote-cmd-1",
          });

          expect(remoteResult.childThreadId).toBeNull();
          expect(remoteResult.remoteChild).toEqual({
            environmentId: remoteEnvId,
            threadId: remoteThreadId,
            label: "Linked Remote",
          });

          const storedRemote = yield* store.get(parentThreadId, remoteResult.taskId);
          expect(Option.isSome(storedRemote)).toBe(true);
          if (Option.isSome(storedRemote)) {
            expect(storedRemote.value.workerId).toBe(remoteResult.taskId);
            expect(storedRemote.value.remoteEnvironmentId).toBe(remoteEnvId);
            expect(storedRemote.value.remoteThreadId).toBe(remoteThreadId);
            expect(storedRemote.value.wave).toBe("W3");
            expect(storedRemote.value.modelTier).toBe("tier-2");
            expect(storedRemote.value.brief).toBe("Remote linked worker");
            expect(storedRemote.value.role).toBe("test");
            expect(storedRemote.value.ownerFiles).toEqual(["apps/web/src/hooks/useSwarm.ts"]);
          }

          const allInSession = yield* store.getAll(parentThreadId);
          expect(allInSession.map((item) => item.workerId)).toEqual([
            localResult.taskId,
            remoteResult.taskId,
          ]);
        }).pipe(Effect.provide(orchestratorLayer));
      }),
  );
});
