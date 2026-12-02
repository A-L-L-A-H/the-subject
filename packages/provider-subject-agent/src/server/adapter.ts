import {
  ProviderDriverKind,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ProviderCapabilities,
  type OrchestrationV2ProviderRef,
  type OrchestrationV2ProviderSession,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2ProviderTurn,
  type ProviderInstanceId,
} from "@thesubject/contracts";
import { extractMessageText, type CanonicalMessage } from "@thesubject/llm-router/types";
import * as IdAllocator from "@thesubject/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import * as ProviderHost from "@thesubject/provider-core/server/ProviderHost";
import {
  ProviderAdapterDriverCreateError,
  type ProviderAdapterDriver,
  type ProviderAdapterDriverCreateInput,
} from "@thesubject/provider-core/server/adapterDriver";
import { makeProviderFailureTurnItem } from "@thesubject/provider-core/server/failure";
import { turnScopedSelectionTransition } from "@thesubject/provider-core/server/selectionTransition";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { SubjectAgentSettings } from "../settings.ts";
import { startSubjectAgentTurn, type ActiveTurnHandle } from "./agentLoop.ts";
import { makeSubjectAgentApprovalController } from "./permissionGate.ts";
import {
  SubjectAgentRouterPort,
  SubjectAgentSessionPort,
  type SubjectAgentSessionPortError,
} from "./routerPort.ts";
import type { McpFetchLike } from "./tools/mcpBridgeTool.ts";

export const SUBJECT_AGENT_PROVIDER = ProviderDriverKind.make("subjectAgent");
const DEFAULT_SUBJECT_AGENT_SETTINGS = Schema.decodeSync(SubjectAgentSettings)({});

export const SubjectAgentCapabilitiesV2 = {
  runtimePolicy: { enforcement: "native" },
  sessions: {
    supportsMultipleProviderThreadsPerSession: true,
    supportsModelSwitchInSession: true,
    supportsProviderSwitchingViaHandoff: true,
    supportsRuntimeModeSwitchInSession: true,
    pendingRequestsSurviveRestart: false,
  },
  threads: {
    canCreateEmptyThread: true,
    canReadThreadSnapshot: true,
    canRollbackThread: true,
    canForkThread: true,
    canForkFromTurn: true,
    canForkFromSubagentThread: false,
    exposesNativeThreadId: true,
  },
  turns: {
    exposesNativeTurnId: true,
    emitsTurnStarted: true,
    emitsTurnCompleted: true,
    supportsInterrupt: true,
    supportsNativeResume: false,
    supportsActiveSteering: true,
    supportsSteeringByInterruptRestart: false,
    supportsQueuedMessages: true,
    terminalStatusQuality: "strong",
  },
  streaming: {
    streamsAssistantText: true,
    streamsReasoning: true,
    streamsToolOutput: true,
    streamsPlanText: false,
    emitsMessageCompleted: true,
  },
  tools: {
    exposesToolItemIds: true,
    emitsToolStarted: true,
    emitsToolCompleted: true,
    emitsToolOutput: true,
    supportsMcpTools: true,
    supportsDynamicToolCallbacks: false,
  },
  approvals: {
    supportsCommandApproval: true,
    supportsFileReadApproval: false,
    supportsFileChangeApproval: true,
    supportsApplyPatchApproval: false,
    approvalsHaveNativeRequestIds: true,
    approvalCallbacksAreLiveOnly: true,
    approvalsCanOriginateFromSubagents: true,
  },
  planning: {
    emitsPlanUpdated: true,
    emitsTodoList: true,
    emitsProposedPlan: true,
    supportsStructuredQuestions: false,
    planDeltasHaveItemIds: true,
  },
  subagents: {
    supportsSubagents: true,
    exposesSubagentThreadIds: false,
    emitsSubagentLifecycle: true,
    canWaitForSubagents: false,
    canCloseSubagents: true,
    canForkSubagentThread: false,
  },
  context: {
    acceptsSystemContext: true,
    acceptsDeveloperContext: false,
    acceptsSyntheticUserContext: true,
    canGenerateSummaries: true,
    canConsumeHandoffSummaries: true,
    supportsDeltaHandoff: true,
    supportsFullThreadHandoff: true,
    maxRecommendedHandoffChars: null,
  },
  checkpointing: {
    appCanCheckpointFilesystem: true,
    supportsNestedCheckpointScopes: false,
    providerCanRollbackConversation: true,
    providerRollbackReturnsSnapshot: true,
    providerCanReadConversationSnapshot: true,
  },
  identity: {
    nativeThreadIds: "strong",
    nativeTurnIds: "strong",
    nativeItemIds: "strong",
    nativeRequestIds: "strong",
  },
} satisfies OrchestrationV2ProviderCapabilities;

export interface SubjectAgentAdapterV2Options {
  readonly instanceId: ProviderInstanceId;
  readonly settings: SubjectAgentSettings;
  readonly mcpFetch?: McpFetchLike | undefined;
}

function providerRef(nativeId: string): OrchestrationV2ProviderRef {
  return { driver: SUBJECT_AGENT_PROVIDER, nativeId, strength: "strong" };
}

function parseSnapshotMessageText(contentJson: string): string {
  try {
    const parsed = JSON.parse(contentJson) as CanonicalMessage;
    if (typeof parsed === "object" && parsed !== null && "content" in parsed) {
      return extractMessageText(parsed);
    }
  } catch {
    // Raw string fallback
  }
  return contentJson;
}

export type SubjectAgentAdapterV2DriverEnv =
  | SubjectAgentRouterPort
  | SubjectAgentSessionPort
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | IdAllocator.IdAllocatorV2
  | McpProviderSessions.McpProviderSessions
  | ProviderHost.ProviderHost;

export const makeSubjectAgentAdapterV2 = Effect.fn("makeSubjectAgentAdapterV2")(function* (
  options: SubjectAgentAdapterV2Options,
): Effect.fn.Return<
  ProviderAdapter.ProviderAdapterV2["Service"],
  never,
  SubjectAgentAdapterV2DriverEnv
> {
  const router = yield* SubjectAgentRouterPort;
  const sessionPort = yield* SubjectAgentSessionPort;
  const idAllocator = yield* IdAllocator.IdAllocatorV2;
  const host = yield* ProviderHost.ProviderHost;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const mcpSessions = yield* McpProviderSessions.McpProviderSessions;

  const protocolError = (detail: string, payload?: unknown) =>
    new ProviderAdapter.ProviderAdapterProtocolError({
      driver: SUBJECT_AGENT_PROVIDER,
      detail,
      ...(payload === undefined ? {} : { payload }),
    });

  return ProviderAdapter.ProviderAdapterV2.of({
    instanceId: options.instanceId,
    driver: SUBJECT_AGENT_PROVIDER,
    getCapabilities: Effect.fn("SubjectAgentAdapter.getCapabilities")(function () {
      return Effect.succeed(SubjectAgentCapabilitiesV2);
    }),
    planSelectionTransition: Effect.fn("SubjectAgentAdapter.planSelectionTransition")(function () {
      return Effect.succeed(turnScopedSelectionTransition());
    }),
    openSession: Effect.fn("SubjectAgentAdapterV2.openSession")(function* (input) {
      const scope = yield* Effect.scope;
      const cwd = input.runtimePolicy.cwd ?? host.paths.cwd;
      const now = yield* DateTime.now;

      let sessionEntity: OrchestrationV2ProviderSession = {
        id: input.providerSessionId,
        driver: SUBJECT_AGENT_PROVIDER,
        providerInstanceId: options.instanceId,
        status: "ready",
        cwd,
        model: input.modelSelection.model || options.settings.defaultModel,
        capabilities: SubjectAgentCapabilitiesV2,
        extensionStatuses: [],
        createdAt: now,
        updatedAt: now,
        lastError: null,
      };

      const events = yield* Queue.unbounded<
        ProviderAdapter.ProviderAdapterV2Event,
        ProviderAdapter.ProviderAdapterV2Error | Cause.Done
      >();
      const threads = new Map<string, OrchestrationV2ProviderThread>();
      const activeTurns = new Map<string, ActiveTurnHandle>();
      const modelContextWindows = new Map<string, number>([
        ["auto/coding", 200_000],
        ["auto/reasoning", 200_000],
        ["auto/fast", 128_000],
      ]);

      const discoveredModels = yield* router
        .listModels({ includeDisabled: false })
        .pipe(Effect.orElseSucceed(() => []));
      for (const model of discoveredModels) {
        if (model.contextWindow !== null) {
          modelContextWindows.set(model.id, model.contextWindow);
        }
      }

      const emit = (event: ProviderAdapter.ProviderAdapterV2Event) =>
        Queue.offer(events, event).pipe(Effect.asVoid);

      const updateSession = Effect.fn("SubjectAgentAdapter.updateSession")(function* (
        status: OrchestrationV2ProviderSession["status"],
        lastError: string | null = sessionEntity.lastError,
        model: string | null = sessionEntity.model,
      ) {
        sessionEntity = {
          ...sessionEntity,
          status,
          lastError,
          model,
          updatedAt: yield* DateTime.now,
        };
        yield* emit({
          type: "provider_session.updated",
          driver: SUBJECT_AGENT_PROVIDER,
          providerSession: sessionEntity,
        });
      });

      const approvalController = yield* makeSubjectAgentApprovalController({
        driver: SUBJECT_AGENT_PROVIDER,
        providerSessionId: input.providerSessionId,
        emitEvent: emit,
      }).pipe(Effect.provideService(IdAllocator.IdAllocatorV2, idAllocator));

      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          const running = Array.from(activeTurns.values());
          activeTurns.clear();
          for (const handle of running) {
            yield* handle.interrupt().pipe(Effect.ignore);
          }
          yield* approvalController.cancelAll(yield* DateTime.now);
          yield* Queue.end(events);
        }),
      );

      const registerOrEnsureThread = Effect.fnUntraced(function* (
        ensureInput: ProviderAdapter.ProviderAdapterV2EnsureThreadInput,
      ) {
        const existing = ensureInput.existingProviderThread;
        const nativeId =
          ensureInput.forceNewNativeThread || existing?.nativeThreadRef?.nativeId == null
            ? `${ensureInput.threadId}:${DateTime.toEpochMillis(yield* DateTime.now)}`
            : existing.nativeThreadRef.nativeId;
        const providerThreadId =
          existing && !ensureInput.forceNewNativeThread
            ? existing.id
            : idAllocator.derive.providerThread({
                driver: SUBJECT_AGENT_PROVIDER,
                providerInstanceId: options.instanceId,
                nativeThreadId: nativeId,
              });
        const threadCwd = ensureInput.runtimePolicy.cwd ?? cwd;
        const modelId = ensureInput.modelSelection.model || options.settings.defaultModel;

        yield* sessionPort.ensureThread({
          providerThreadId,
          appThreadId: ensureInput.threadId,
          providerInstanceId: options.instanceId,
          cwd: threadCwd,
          modelId,
        });

        const ts = yield* DateTime.now;
        const providerThread: OrchestrationV2ProviderThread =
          existing !== undefined && !ensureInput.forceNewNativeThread
            ? {
                ...existing,
                providerSessionId: input.providerSessionId,
                nativeThreadRef: providerRef(nativeId),
                status: "idle",
                updatedAt: ts,
              }
            : {
                id: providerThreadId,
                driver: SUBJECT_AGENT_PROVIDER,
                providerInstanceId: options.instanceId,
                providerSessionId: input.providerSessionId,
                appThreadId: ensureInput.threadId,
                ownerNodeId: null,
                nativeThreadRef: providerRef(nativeId),
                nativeConversationHeadRef: null,
                status: "idle",
                firstRunOrdinal: null,
                lastRunOrdinal: null,
                handoffIds: [],
                forkedFrom: null,
                pendingBackgroundTasks: [],
                createdAt: ts,
                updatedAt: ts,
              };

        threads.set(providerThread.id, providerThread);
        yield* emit({
          type: "provider_thread.updated",
          driver: SUBJECT_AGENT_PROVIDER,
          providerThread,
        });
        return providerThread;
      });

      const readSnapshotForThread = Effect.fnUntraced(function* (
        providerThread: OrchestrationV2ProviderThread,
      ): Effect.fn.Return<
        ProviderAdapter.ProviderAdapterV2ThreadSnapshot,
        SubjectAgentSessionPortError
      > {
        const stored = yield* sessionPort.readMessages({
          providerThreadId: providerThread.id,
        });
        const threadId = providerThread.appThreadId ?? input.threadId;
        const messages: Array<OrchestrationV2ConversationMessage> = [];
        for (const row of stored.messages) {
          if (row.role !== "user" && row.role !== "assistant") continue;
          const text = parseSnapshotMessageText(row.contentJson);
          if (text.length === 0) continue;
          const at = DateTime.makeUnsafe(row.createdAt);
          messages.push({
            id: idAllocator.derive.messageFromProviderItem({
              driver: SUBJECT_AGENT_PROVIDER,
              nativeItemId: `${providerThread.id}:msg:${row.turnOrdinal}:${row.seq}`,
            }),
            threadId,
            runId: null,
            nodeId: null,
            role: row.role,
            text,
            attachments: [],
            streaming: false,
            createdBy: row.role === "user" ? "user" : "agent",
            creationSource: "provider",
            createdAt: at,
            updatedAt: at,
          });
        }
        return {
          providerThread,
          messages,
          runtimeRequests: [],
        };
      });

      const runtime: ProviderAdapter.ProviderAdapterV2SessionRuntime = {
        instanceId: options.instanceId,
        driver: SUBJECT_AGENT_PROVIDER,
        providerSessionId: input.providerSessionId,
        get providerSession() {
          return sessionEntity;
        },
        events: Stream.fromQueue(events),
        canResumeAfterRestart: true,
        getModelContextWindow: (selection) => {
          if (selection.instanceId !== options.instanceId) return undefined;
          return modelContextWindows.get(selection.model) ?? DEFAULT_SUBJECT_CONTEXT_WINDOW;
        },
        ensureThread: (threadInput) =>
          registerOrEnsureThread(threadInput).pipe(
            Effect.mapError(
              (cause) =>
                new ProviderAdapter.ProviderAdapterEnsureThreadError({
                  driver: SUBJECT_AGENT_PROVIDER,
                  threadId: threadInput.threadId,
                  cause,
                }),
            ),
          ),
        resumeThread: Effect.fn("SubjectAgentAdapter.resumeThread")(
          function* (resumeInput) {
            const existingRecord = yield* sessionPort.getThread(resumeInput.providerThread.id);
            if (existingRecord === null && resumeInput.importedNativeSession) {
              return yield* protocolError(
                `Built-in agent thread ${resumeInput.providerThread.id} does not exist in session store.`,
              );
            }
            return yield* registerOrEnsureThread({
              threadId:
                resumeInput.threadId ?? resumeInput.providerThread.appThreadId ?? input.threadId,
              modelSelection: resumeInput.modelSelection ?? input.modelSelection,
              runtimePolicy: resumeInput.runtimePolicy ?? input.runtimePolicy,
              existingProviderThread: resumeInput.providerThread,
            });
          },
          (effect, resumeInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterResumeThreadError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerSessionId: input.providerSessionId,
                    providerThreadId: resumeInput.providerThread.id,
                    cause,
                  }),
              ),
            ),
        ),
        compactThread: (turnInput) =>
          runtime.startTurn({
            ...turnInput,
            message: { ...turnInput.message, text: "/compact" },
          }),
        startTurn: Effect.fn("SubjectAgentAdapter.startTurn")(
          function* (turnInput) {
            if (activeTurns.has(turnInput.providerThread.id)) {
              return yield* new ProviderAdapter.ProviderAdapterProtocolError({
                driver: SUBJECT_AGENT_PROVIDER,
                detail: `Provider thread ${turnInput.providerThread.id} already has an active turn.`,
                reason: "previous_turn_active",
              });
            }

            const startedAt = yield* DateTime.now;
            const turnCwd = turnInput.runtimePolicy.cwd ?? cwd;
            const requestedModel =
              turnInput.modelSelection.model && turnInput.modelSelection.model !== "default"
                ? turnInput.modelSelection.model
                : options.settings.defaultModel;

            yield* sessionPort.ensureThread({
              providerThreadId: turnInput.providerThread.id,
              appThreadId: turnInput.threadId,
              providerInstanceId: options.instanceId,
              cwd: turnCwd,
              modelId: requestedModel,
            });

            const nativeTurnId = `${turnInput.providerThread.id}:turn:${turnInput.providerTurnOrdinal}`;
            const providerTurn: OrchestrationV2ProviderTurn = {
              id: idAllocator.derive.providerTurn({
                driver: SUBJECT_AGENT_PROVIDER,
                nativeTurnId,
              }),
              providerThreadId: turnInput.providerThread.id,
              nodeId: turnInput.rootNodeId,
              runAttemptId: turnInput.attemptId,
              nativeTurnRef: providerRef(nativeTurnId),
              ...(turnInput.providerThread.nativeThreadRef === null
                ? {}
                : { nativeThreadRef: turnInput.providerThread.nativeThreadRef }),
              ordinal: turnInput.providerTurnOrdinal,
              status: "running",
              startedAt,
              completedAt: null,
            };

            const activeThread: OrchestrationV2ProviderThread = {
              ...turnInput.providerThread,
              status: "active",
              firstRunOrdinal: turnInput.providerThread.firstRunOrdinal ?? turnInput.runOrdinal,
              lastRunOrdinal: turnInput.runOrdinal,
              updatedAt: startedAt,
            };
            threads.set(activeThread.id, activeThread);

            yield* emit({
              type: "provider_turn.updated",
              driver: SUBJECT_AGENT_PROVIDER,
              threadId: turnInput.threadId,
              providerTurn,
            });
            yield* emit({
              type: "provider_thread.updated",
              driver: SUBJECT_AGENT_PROVIDER,
              providerThread: activeThread,
            });
            yield* updateSession("running", null, requestedModel);

            const handle = yield* startSubjectAgentTurn({
              driver: SUBJECT_AGENT_PROVIDER,
              instanceId: options.instanceId,
              threadId: turnInput.threadId,
              runId: turnInput.runId,
              runOrdinal: turnInput.runOrdinal,
              rootNodeId: turnInput.rootNodeId,
              providerThreadId: turnInput.providerThread.id,
              providerTurn,
              turnOrdinal: turnInput.providerTurnOrdinal,
              cwd: turnCwd,
              extraRoots: turnInput.runtimePolicy.workspace?.extraRoots ?? [],
              model: requestedModel,
              settings: options.settings,
              runtimePolicy: turnInput.runtimePolicy,
              userMessage: {
                messageId: turnInput.message.messageId,
                text: turnInput.message.text,
                attachments: turnInput.message.attachments,
              },
              appContext: turnInput.appContext,
              approvalController,
              emitEvent: emit,
              contextWindowHint: modelContextWindows.get(requestedModel),
              mcpFetch: options.mcpFetch,
              scope,
              onSettled: Effect.fnUntraced(function* (outcome) {
                activeTurns.delete(turnInput.providerThread.id);
                const completedAt = yield* DateTime.now;
                const currentThread = threads.get(turnInput.providerThread.id) ?? activeThread;
                const idleThread: OrchestrationV2ProviderThread = {
                  ...currentThread,
                  status: "idle",
                  updatedAt: completedAt,
                };
                threads.set(idleThread.id, idleThread);

                yield* emit({
                  type: "provider_turn.updated",
                  driver: SUBJECT_AGENT_PROVIDER,
                  threadId: turnInput.threadId,
                  providerTurn: {
                    ...providerTurn,
                    status: outcome.status,
                    completedAt,
                    model: outcome.model,
                    ...(outcome.tokenUsage === undefined ? {} : { tokenUsage: outcome.tokenUsage }),
                  },
                });
                yield* emit({
                  type: "provider_thread.updated",
                  driver: SUBJECT_AGENT_PROVIDER,
                  providerThread: idleThread,
                });
                yield* updateSession(
                  outcome.failure !== null ? "error" : "ready",
                  outcome.failure?.message ?? null,
                  outcome.model,
                );

                if (outcome.status === "failed" && outcome.failure !== null) {
                  const failureOrdinal = turnInput.providerTurnOrdinal * 100 + 99;
                  const failureItem = makeProviderFailureTurnItem({
                    driver: SUBJECT_AGENT_PROVIDER,
                    threadId: turnInput.threadId,
                    runId: turnInput.runId,
                    nodeId: turnInput.rootNodeId,
                    providerThreadId: turnInput.providerThread.id,
                    providerTurnId: providerTurn.id,
                    itemOrdinal: failureOrdinal,
                    failure: outcome.failure,
                    occurredAt: completedAt,
                  });
                  yield* emit({
                    type: "turn_item.updated",
                    driver: SUBJECT_AGENT_PROVIDER,
                    turnItem: failureItem,
                  });
                  yield* emit({
                    type: "turn.terminal",
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: turnInput.providerThread.id,
                    providerTurnId: providerTurn.id,
                    runOrdinal: turnInput.runOrdinal,
                    failureItemOrdinal: failureOrdinal,
                    failureItemId: failureItem.id,
                    status: "failed",
                    failure: outcome.failure,
                    threadDisposition: "reusable",
                  });
                } else {
                  yield* emit({
                    type: "turn.terminal",
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: turnInput.providerThread.id,
                    providerTurnId: providerTurn.id,
                    runOrdinal: turnInput.runOrdinal,
                    status: outcome.status === "interrupted" ? "interrupted" : "completed",
                    failure: null,
                    threadDisposition: "reusable",
                  });
                }
              }),
            }).pipe(
              Effect.provideService(SubjectAgentRouterPort, router),
              Effect.provideService(SubjectAgentSessionPort, sessionPort),
              Effect.provideService(FileSystem.FileSystem, fs),
              Effect.provideService(IdAllocator.IdAllocatorV2, idAllocator),
              Effect.provideService(ProviderHost.ProviderHost, host),
              Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
              Effect.provideService(Path.Path, path),
              Effect.provideService(McpProviderSessions.McpProviderSessions, mcpSessions),
            );

            activeTurns.set(turnInput.providerThread.id, handle);
          },
          (effect, turnInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterTurnStartError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    threadId: turnInput.threadId,
                    providerThreadId: turnInput.providerThread.id,
                    runId: turnInput.runId,
                    cause,
                  }),
              ),
            ),
        ),
        steerTurn: Effect.fn("SubjectAgentAdapter.steerTurn")(
          function* (steerInput) {
            const handle = activeTurns.get(steerInput.providerThread.id);
            if (handle === undefined || handle.providerTurn.id !== steerInput.providerTurnId) {
              return yield* protocolError(
                `Turn ${steerInput.providerTurnId} is not active on thread ${steerInput.providerThread.id}.`,
              );
            }
            yield* handle.steer({
              messageId: steerInput.message.messageId,
              text: steerInput.message.text,
              attachments: steerInput.message.attachments,
            });
          },
          (effect, steerInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterSteerRunError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: steerInput.providerThread.id,
                    providerTurnId: steerInput.providerTurnId,
                    cause,
                  }),
              ),
            ),
        ),
        interruptTurn: Effect.fn("SubjectAgentAdapter.interruptTurn")(
          function* (interruptInput) {
            const handle = activeTurns.get(interruptInput.providerThread.id);
            if (handle === undefined || handle.providerTurn.id !== interruptInput.providerTurnId) {
              return yield* protocolError(
                `Turn ${interruptInput.providerTurnId} is not active on thread ${interruptInput.providerThread.id}.`,
              );
            }
            yield* handle.interrupt();
          },
          (effect, interruptInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterInterruptError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: interruptInput.providerThread.id,
                    providerTurnId: interruptInput.providerTurnId,
                    cause,
                  }),
              ),
            ),
        ),
        stopSubagent: Effect.fn("SubjectAgentAdapter.stopSubagent")(function* (stopInput) {
          const handle = activeTurns.get(stopInput.providerThread.id);
          if (handle === undefined) return;
          const stopped = yield* handle.stopSubagent(stopInput.nativeTaskId);
          if (!stopped) return;
          const completedAt = yield* DateTime.now;
          return {
            status: "cancelled" as const,
            completedAt,
            result: "Subagent cancelled.",
          };
        }),
        respondToRuntimeRequest: Effect.fn("SubjectAgentAdapter.respondToRuntimeRequest")(
          function* (responseInput) {
            const handled = yield* approvalController.respond(responseInput);
            if (!handled) {
              return yield* protocolError(
                `No pending Subject Agent runtime request ${responseInput.requestId}.`,
              );
            }
          },
          (effect, responseInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterRuntimeRequestResponseError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    requestId: responseInput.requestId,
                    cause,
                  }),
              ),
            ),
        ),
        readThreadSnapshot: Effect.fn("SubjectAgentAdapter.readThreadSnapshot")(
          function* (snapshotInput) {
            return yield* readSnapshotForThread(snapshotInput.providerThread);
          },
          (effect, snapshotInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterReadThreadSnapshotError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: snapshotInput.providerThread.id,
                    cause,
                  }),
              ),
            ),
        ),
        rollbackThread: Effect.fn("SubjectAgentAdapter.rollbackThread")(
          function* (rollbackInput) {
            if (activeTurns.has(rollbackInput.providerThread.id)) {
              return yield* protocolError("Cannot roll back while a turn is active.");
            }
            const targetTurnOrdinal =
              rollbackInput.target.type === "thread_start"
                ? 0
                : rollbackInput.target.providerTurn.ordinal;
            yield* sessionPort.rollbackToTurnOrdinal({
              providerThreadId: rollbackInput.providerThread.id,
              targetTurnOrdinal,
            });
            const updatedAt = yield* DateTime.now;
            const updatedThread: OrchestrationV2ProviderThread = {
              ...rollbackInput.providerThread,
              status: "idle",
              updatedAt,
            };
            threads.set(updatedThread.id, updatedThread);
            yield* emit({
              type: "provider_thread.updated",
              driver: SUBJECT_AGENT_PROVIDER,
              providerThread: updatedThread,
            });
            return yield* readSnapshotForThread(updatedThread);
          },
          (effect, rollbackInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterRollbackThreadError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: rollbackInput.providerThread.id,
                    checkpointId: rollbackInput.target.checkpointId,
                    cause,
                  }),
              ),
            ),
        ),
        forkThread: Effect.fn("SubjectAgentAdapter.forkThread")(
          function* (forkInput) {
            const source = forkInput.sourceProviderThread;
            const sourceTurn = forkInput.sourceProviderTurns?.find(
              (turn) => turn.id === forkInput.providerTurnId,
            );
            const upToTurnOrdinal = sourceTurn?.ordinal;
            const forkedNativeId = `${forkInput.targetThreadId}:${DateTime.toEpochMillis(yield* DateTime.now)}`;
            const targetProviderThreadId = idAllocator.derive.providerThread({
              driver: SUBJECT_AGENT_PROVIDER,
              providerInstanceId: options.instanceId,
              nativeThreadId: forkedNativeId,
            });

            yield* sessionPort.forkThread({
              sourceProviderThreadId: source.id,
              targetProviderThreadId,
              targetAppThreadId: forkInput.targetThreadId,
              ...(upToTurnOrdinal === undefined ? {} : { upToTurnOrdinal }),
            });

            const ts = yield* DateTime.now;
            const forkedThread: OrchestrationV2ProviderThread = {
              ...source,
              id: targetProviderThreadId,
              appThreadId: forkInput.targetThreadId,
              providerSessionId: input.providerSessionId,
              providerInstanceId: options.instanceId,
              ownerNodeId: forkInput.ownerNodeId ?? null,
              nativeThreadRef: providerRef(forkedNativeId),
              nativeConversationHeadRef: null,
              status: "idle",
              firstRunOrdinal: null,
              lastRunOrdinal: null,
              handoffIds: [],
              pendingBackgroundTasks: [],
              forkedFrom: {
                providerThreadId: source.id,
                ...(forkInput.providerTurnId === undefined
                  ? {}
                  : { providerTurnId: forkInput.providerTurnId }),
              },
              createdAt: ts,
              updatedAt: ts,
            };
            threads.set(forkedThread.id, forkedThread);
            yield* emit({
              type: "provider_thread.updated",
              driver: SUBJECT_AGENT_PROVIDER,
              providerThread: forkedThread,
            });
            return forkedThread;
          },
          (effect, forkInput) =>
            effect.pipe(
              Effect.mapError(
                (cause) =>
                  new ProviderAdapter.ProviderAdapterForkThreadError({
                    driver: SUBJECT_AGENT_PROVIDER,
                    providerThreadId: forkInput.sourceProviderThread.id,
                    cause,
                  }),
              ),
            ),
        ),
      };

      return runtime;
    }),
  });
});

const DEFAULT_SUBJECT_CONTEXT_WINDOW = 200_000;

export const SubjectAgentAdapterV2Driver: ProviderAdapterDriver<
  SubjectAgentSettings,
  SubjectAgentAdapterV2DriverEnv
> = {
  driverKind: SUBJECT_AGENT_PROVIDER,
  configSchema: SubjectAgentSettings,
  defaultConfig: (): SubjectAgentSettings => DEFAULT_SUBJECT_AGENT_SETTINGS,
  create: Effect.fn("SubjectAgentAdapterV2Driver.create")(
    function* (input: ProviderAdapterDriverCreateInput<SubjectAgentSettings>) {
      return yield* makeSubjectAgentAdapterV2({
        instanceId: input.instanceId,
        settings: { ...input.config, enabled: input.enabled },
      });
    },
    (effect, input) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new ProviderAdapterDriverCreateError({
              driver: SUBJECT_AGENT_PROVIDER,
              instanceId: input.instanceId,
              detail: "Failed to create The Subject Agent adapter.",
              cause,
            }),
        ),
      ),
  ),
};
