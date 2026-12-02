import {
  type ChatAttachment,
  type MessageId,
  type NodeId,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2ProviderFailure,
  type OrchestrationV2ProviderFailureClass,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2ProviderTurnTokenUsage,
  type OrchestrationV2TurnItem,
  type ProviderDriverKind,
  type ProviderInstanceId,
  type ProviderThreadId,
  type RunId,
  type ThreadId,
} from "@thesubject/contracts";
import {
  createContextKernel,
  type ContextKernel,
} from "@thesubject/llm-router/agent/contextKernel";
import {
  buildPdrFailureDigest,
  createGreenAnchorLatch,
  evaluateEarlyStop,
} from "@thesubject/llm-router/agent/greenAnchor";
import {
  estimateMessagesTokens,
  estimateMessageTokens,
  extractMessageText,
  type CanonicalContentPart,
  type CanonicalMessage,
  type CanonicalToolCall,
  type CanonicalUsage,
} from "@thesubject/llm-router/types";
import * as IdAllocator from "@thesubject/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import type * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import * as ProviderHost from "@thesubject/provider-core/server/ProviderHost";
import { providerMessageTextWithAttachmentPaths } from "@thesubject/provider-core/server/attachmentPrompt";
import { makeProviderFailure } from "@thesubject/provider-core/server/failure";
import { t3OrchestrationSystemPrompt } from "@thesubject/provider-core/server/orchestrationInstructions";
import { buildRuntimeInstructions } from "@thesubject/provider-core/server/runtimeInstructions";
import { imageMimeTypeFromBytes } from "@thesubject/shared/image";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import type { SubjectAgentSettings } from "../settings.ts";
import type { SubjectAgentApprovalController } from "./permissionGate.ts";
import {
  SubjectAgentRouterError,
  SubjectAgentRouterPort,
  SubjectAgentSessionPort,
  type SubjectAgentStoredMessageInput,
} from "./routerPort.ts";
import { filesystemTools } from "./tools/filesystemTools.ts";
import { gitTools } from "./tools/gitTools.ts";
import { loadMcpBridgeTools, type McpFetchLike } from "./tools/mcpBridgeTool.ts";
import { planTools } from "./tools/planTool.ts";
import { buildRepoSkeleton, searchTools } from "./tools/searchTools.ts";
import { executeShellCommand, shellTools } from "./tools/shellTool.ts";
import { subagentTools } from "./tools/subagentTool.ts";
import type {
  SubagentRunRequest,
  SubagentRunResult,
  SubjectAgentPermissionGate,
  SubjectAgentToolDefinition,
  SubjectAgentToolExecutionContext,
  SubjectAgentToolServices,
} from "./tools/types.ts";

const DEFAULT_CONTEXT_WINDOW = 128_000;
const SUBAGENT_DEFAULT_MAX_STEPS = 12;

export interface ParsedCompactCommand {
  readonly customInstructions?: string | undefined;
}

export function parseCompactCommand(text: string): ParsedCompactCommand | null {
  const trimmed = text.trim();
  if (trimmed === "/compact") return {};
  if (!trimmed.startsWith("/compact")) return null;
  const rest = trimmed.slice("/compact".length);
  if (rest.length === 0) return {};
  if (!/^\s/.test(rest)) return null;
  const customInstructions = rest.trim();
  return customInstructions.length === 0 ? {} : { customInstructions };
}

export function classifyRouterFailure(
  error: SubjectAgentRouterError,
): OrchestrationV2ProviderFailure {
  const isUsageLimit =
    error.category === "transient_rpm" ||
    error.category === "daily_quota" ||
    error.category === "billing_exhausted" ||
    error.httpStatus === 429;
  const failureClass: OrchestrationV2ProviderFailureClass = isUsageLimit
    ? "usage_limit"
    : error.category === "auth_error"
      ? "permission_error"
      : error.category === "context_overflow"
        ? "validation_error"
        : error.category === "server_error"
          ? "provider_error"
          : "provider_error";

  const computedResetAt =
    error.resetAt ??
    (error.retryAfterMs !== undefined && Number.isFinite(error.retryAfterMs)
      ? // @effect-diagnostics-next-line globalDate:off -- Computes future ISO reset timestamp from relative retryAfterMs when no explicit resetAt is provided.
        new Date(Date.now() + Math.max(0, error.retryAfterMs)).toISOString()
      : undefined);

  return makeProviderFailure({
    cause: error,
    message: error.message,
    code: error.code ?? error.category ?? null,
    class: failureClass,
    retryable: error.category === "transient_rpm" || error.category === "server_error",
    ...(isUsageLimit && computedResetAt !== undefined ? { resetAt: computedResetAt } : {}),
  });
}

function serializeStoredMessage(message: CanonicalMessage): SubjectAgentStoredMessageInput {
  return {
    role: message.role,
    contentJson: JSON.stringify(message),
    tokenEstimate: estimateMessageTokens(message),
  };
}

function parseStoredMessage(
  contentJson: string,
  fallbackRole: CanonicalMessage["role"],
): CanonicalMessage {
  try {
    const parsed = JSON.parse(contentJson) as CanonicalMessage;
    if (typeof parsed === "object" && parsed !== null && "role" in parsed && "content" in parsed) {
      return parsed;
    }
  } catch {
    // Fall back to plain text wrapper if stored payload was raw text.
  }
  return { role: fallbackRole, content: contentJson };
}

function parseToolArgumentsJson(
  raw: string,
):
  | { readonly ok: true; readonly args: Record<string, unknown> }
  | { readonly ok: false; readonly error: string } {
  try {
    const decoded: unknown = JSON.parse(raw || "{}");
    const args =
      typeof decoded === "object" && decoded !== null && !Array.isArray(decoded)
        ? (decoded as Record<string, unknown>)
        : {};
    return { ok: true, args };
  } catch (error) {
    return {
      ok: false,
      error: `Invalid JSON tool arguments: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function buildZone0SystemPrompt(input: {
  readonly settings: SubjectAgentSettings;
  readonly runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy;
  readonly model: string;
  readonly hasMcpTools: boolean;
  readonly mcpWarning?: string | undefined;
}): string {
  const sections: Array<string> = [
    "You are The Subject Agent, an enterprise software engineering agent.",
    "Always inspect relevant files before editing. Prefer edit_file/multi_edit with Hashline anchors (line:hash|content from read_file) for precision edits. Stop immediately once requested changes and verification checks pass.",
  ];

  if (input.runtimePolicy.interactionMode === "plan") {
    sections.push(
      "Plan mode is active and strictly read-only. Investigate the codebase with read/search/git tools and call submit_plan with your concrete implementation plan. Never attempt file edits or shell commands.",
    );
  }

  if (input.settings.customSystemInstructions.trim().length > 0) {
    sections.push(input.settings.customSystemInstructions.trim());
  }

  const runtimeInstructions = buildRuntimeInstructions({
    harness: "The Subject Agent",
    model: input.model,
    pullRequestLinking: input.hasMcpTools,
    runtimePolicy: {
      cwd: input.runtimePolicy.cwd,
      ...(input.runtimePolicy.workspace === undefined
        ? {}
        : { workspace: input.runtimePolicy.workspace }),
    },
  });
  sections.push(runtimeInstructions);

  const orchestration = t3OrchestrationSystemPrompt(input.hasMcpTools, false);
  if (orchestration !== undefined) {
    sections.push(orchestration);
  }
  if (input.mcpWarning !== undefined) {
    sections.push(`Note: ${input.mcpWarning}`);
  }
  return sections.join("\n\n");
}

function formatTokenUsage(
  usage: CanonicalUsage,
  maxTokens: number,
  updatedAt: DateTime.Utc,
): OrchestrationV2ProviderTurnTokenUsage {
  const usedTokens = usage.totalTokens ?? usage.inputTokens + usage.outputTokens;
  return {
    usedTokens,
    maxTokens,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    ...(usage.cachedInputTokens === undefined
      ? {}
      : { cachedInputTokens: usage.cachedInputTokens }),
    updatedAt: DateTime.formatIso(updatedAt),
  };
}

export interface ActiveTurnHandle {
  readonly providerTurn: OrchestrationV2ProviderTurn;
  readonly steer: (input: {
    readonly messageId: MessageId;
    readonly text: string;
    readonly attachments: ReadonlyArray<ChatAttachment>;
  }) => Effect.Effect<void>;
  readonly interrupt: () => Effect.Effect<void>;
  readonly stopSubagent: (nativeTaskId: string) => Effect.Effect<boolean>;
  readonly fiber: Fiber.Fiber<void, never>;
}

export interface RunTurnParams {
  readonly driver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly runOrdinal: number;
  readonly rootNodeId: NodeId;
  readonly providerThreadId: ProviderThreadId;
  readonly providerTurn: OrchestrationV2ProviderTurn;
  readonly turnOrdinal: number;
  readonly cwd: string;
  readonly extraRoots: ReadonlyArray<string>;
  readonly model: string;
  readonly settings: SubjectAgentSettings;
  readonly runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy;
  readonly userMessage: {
    readonly messageId: MessageId;
    readonly text: string;
    readonly attachments: ReadonlyArray<ChatAttachment>;
  };
  readonly appContext?: ProviderAdapter.ProviderAdapterV2TurnInput["appContext"];
  readonly approvalController: SubjectAgentApprovalController;
  readonly emitEvent: (event: ProviderAdapter.ProviderAdapterV2Event) => Effect.Effect<void>;
  readonly onSettled: (outcome: {
    readonly status: "completed" | "interrupted" | "failed";
    readonly failure: OrchestrationV2ProviderFailure | null;
    readonly model: string;
    readonly tokenUsage?: OrchestrationV2ProviderTurnTokenUsage | undefined;
  }) => Effect.Effect<void>;
  readonly contextWindowHint?: number | undefined;
  readonly mcpFetch?: McpFetchLike | undefined;
  readonly scope: Scope.Scope;
}

export const startSubjectAgentTurn = Effect.fn("SubjectAgent.startTurn")(function* (
  params: RunTurnParams,
): Effect.fn.Return<
  ActiveTurnHandle,
  never,
  | SubjectAgentRouterPort
  | SubjectAgentSessionPort
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | IdAllocator.IdAllocatorV2
  | McpProviderSessions.McpProviderSessions
  | ProviderHost.ProviderHost
> {
  const router = yield* SubjectAgentRouterPort;
  const sessionPort = yield* SubjectAgentSessionPort;
  const fs = yield* FileSystem.FileSystem;
  const idAllocator = yield* IdAllocator.IdAllocatorV2;
  const host = yield* ProviderHost.ProviderHost;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
  const scope = params.scope;

  const provideToolServices = <A, E>(
    eff: Effect.Effect<A, E, SubjectAgentToolServices>,
  ): Effect.Effect<A, E> =>
    eff.pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(ProviderHost.ProviderHost, host),
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(Path.Path, path),
      Effect.provideService(McpProviderSessions.McpProviderSessions, mcpSessions),
    );

  let itemOrdinalCounter = params.turnOrdinal * 100 + 1;
  const nextOrdinal = () => itemOrdinalCounter++;

  const openItems = new Map<
    string,
    { readonly node: OrchestrationV2ExecutionNode; readonly turnItem: OrchestrationV2TurnItem }
  >();
  const activeSubagentFibers = new Map<string, Fiber.Fiber<SubagentRunResult, never>>();
  const unreadSteers: Array<{
    readonly messageId: MessageId;
    readonly text: string;
    readonly attachments: ReadonlyArray<ChatAttachment>;
  }> = [];
  let interruptRequested = false;

  const permissionGate: SubjectAgentPermissionGate = params.approvalController.createGate({
    threadId: params.threadId,
    runId: params.runId,
    rootNodeId: params.rootNodeId,
    providerThreadId: params.providerThreadId,
    providerTurnId: params.providerTurn.id,
    runtimePolicy: params.runtimePolicy,
    allocateOrdinal: nextOrdinal,
  });

  const baseFields = (
    nativeItemId: string,
    startedAt: DateTime.Utc,
    updatedAt: DateTime.Utc,
    ordinal = nextOrdinal(),
  ) => ({
    id: idAllocator.derive.turnItemFromProviderItem({
      driver: params.driver,
      nativeItemId,
    }),
    threadId: params.threadId,
    runId: params.runId,
    nodeId: idAllocator.derive.nodeFromProviderItem({
      driver: params.driver,
      nativeItemId,
    }),
    providerThreadId: params.providerThreadId,
    providerTurnId: params.providerTurn.id,
    nativeItemRef: { driver: params.driver, nativeId: nativeItemId, strength: "strong" as const },
    parentItemId: null,
    ordinal,
    startedAt,
    updatedAt,
  });

  const makeNode = (
    nativeItemId: string,
    kind: OrchestrationV2ExecutionNode["kind"],
    status: OrchestrationV2ExecutionNode["status"],
    startedAt: DateTime.Utc,
    completedAt: DateTime.Utc | null,
  ): OrchestrationV2ExecutionNode => ({
    id: idAllocator.derive.nodeFromProviderItem({
      driver: params.driver,
      nativeItemId,
    }),
    threadId: params.threadId,
    runId: params.runId,
    parentNodeId: params.rootNodeId,
    rootNodeId: params.rootNodeId,
    kind,
    status,
    countsForRun: false,
    providerThreadId: params.providerThreadId,
    providerTurnId: params.providerTurn.id,
    nativeItemRef: { driver: params.driver, nativeId: nativeItemId, strength: "strong" as const },
    runtimeRequestId: null,
    checkpointScopeId: null,
    startedAt,
    completedAt,
  });

  const resolveUserContent = Effect.fnUntraced(function* (
    text: string,
    attachments: ReadonlyArray<ChatAttachment>,
  ) {
    const promptText = yield* providerMessageTextWithAttachmentPaths({
      text,
      attachments,
      resolveAttachmentPath: host.resolveAttachmentPath,
      resolveExtractedTextPath: host.resolveExtractedTextPath,
    });
    const parts: Array<CanonicalContentPart> = [];
    if (promptText.length > 0) {
      parts.push({ type: "text", text: promptText });
    }
    for (const attachment of attachments) {
      const resolved = host.resolveAttachmentPath(attachment);
      if (resolved === null || !attachment.mimeType.startsWith("image/")) continue;
      const bytes = yield* fs.readFile(resolved).pipe(Effect.option);
      if (bytes._tag === "None") continue;
      parts.push({
        type: "image",
        mimeType: imageMimeTypeFromBytes(bytes.value) ?? attachment.mimeType,
        data: Buffer.from(bytes.value).toString("base64"),
      });
    }
    if (parts.length === 1 && parts[0]?.type === "text") {
      return parts[0].text;
    }
    return parts.length === 0 ? "" : parts;
  });

  const persistAndAppend = Effect.fnUntraced(function* (
    kernel: ContextKernel,
    messages: ReadonlyArray<CanonicalMessage>,
  ) {
    if (messages.length === 0) return;
    kernel.appendTurns(messages);
    yield* sessionPort
      .appendMessages({
        providerThreadId: params.providerThreadId,
        turnOrdinal: params.turnOrdinal,
        messages: messages.map(serializeStoredMessage),
      })
      .pipe(Effect.ignore);
  });

  const compactConversation = Effect.fn("SubjectAgent.compact")(function* (
    kernel: ContextKernel,
    customInstructions: string | undefined,
    compactionReason: "manual" | "auto",
  ) {
    const startedAt = yield* DateTime.now;
    const nativeItemId = `compaction:${params.providerTurn.id}:${nextOrdinal()}`;
    const ordinal = nextOrdinal();
    const beforeTokens = estimateMessagesTokens(kernel.listTurns());

    const runningNode = makeNode(nativeItemId, "system", "running", startedAt, null);
    const runningItem: OrchestrationV2TurnItem = {
      ...baseFields(nativeItemId, startedAt, startedAt, ordinal),
      status: "running",
      title: compactionReason === "auto" ? "Auto-compacting context..." : "Compacting context...",
      completedAt: null,
      type: "compaction",
      driver: params.driver,
      beforeTokenCount: beforeTokens,
    };
    openItems.set(nativeItemId, { node: runningNode, turnItem: runningItem });
    yield* params.emitEvent({ type: "node.updated", driver: params.driver, node: runningNode });
    yield* params.emitEvent({
      type: "turn_item.updated",
      driver: params.driver,
      turnItem: runningItem,
    });

    const transcript = kernel
      .listTurns()
      .map((msg) => `[${msg.role}] ${extractMessageText(msg).slice(0, 2000)}`)
      .join("\n\n");
    const summaryPrompt = [
      "Summarize the conversation history so far into a dense, lossless engineering handoff.",
      "Preserve: user goals, modified files, architectural decisions, exact test/check results, and remaining work.",
      ...(customInstructions ? [`Additional focus: ${customInstructions}`] : []),
      "",
      transcript.slice(-40_000),
    ].join("\n");

    const response = yield* router
      .chat(
        {
          model: params.settings.auxiliaryModel || "auto/fast",
          system: "You produce concise, technical engineering conversation summaries.",
          messages: [{ role: "user", content: summaryPrompt }],
          temperature: 0.2,
          maxTokens: 2_048,
        },
        {
          threadId: params.threadId,
          providerThreadId: params.providerThreadId,
          taskKind: "compaction",
        },
      )
      .pipe(Effect.result);

    const completedAt = yield* DateTime.now;
    openItems.delete(nativeItemId);

    if (response._tag === "Failure") {
      const failedNode = { ...runningNode, status: "failed" as const, completedAt };
      const failedItem: OrchestrationV2TurnItem = {
        ...runningItem,
        status: "failed",
        title: "Context compaction failed",
        completedAt,
        updatedAt: completedAt,
      };
      yield* params.emitEvent({ type: "node.updated", driver: params.driver, node: failedNode });
      yield* params.emitEvent({
        type: "turn_item.updated",
        driver: params.driver,
        turnItem: failedItem,
      });
      return {
        ok: false as const,
        error: response.failure,
      };
    }

    const summaryText = extractMessageText(response.success.message).trim() || "Context compacted.";
    yield* sessionPort
      .markCompacted({
        providerThreadId: params.providerThreadId,
        upToTurnOrdinal: params.turnOrdinal,
        summary: summaryText,
      })
      .pipe(Effect.ignore);

    const afterTokens = estimateMessageTokens({ role: "developer", content: summaryText });
    const completedNode = { ...runningNode, status: "completed" as const, completedAt };
    const completedItem: OrchestrationV2TurnItem = {
      ...runningItem,
      status: "completed",
      title: "Context compacted",
      completedAt,
      updatedAt: completedAt,
      summary: summaryText,
      beforeTokenCount: beforeTokens,
      afterTokenCount: afterTokens,
    };
    yield* params.emitEvent({ type: "node.updated", driver: params.driver, node: completedNode });
    yield* params.emitEvent({
      type: "turn_item.updated",
      driver: params.driver,
      turnItem: completedItem,
    });

    return {
      ok: true as const,
      summaryText,
    };
  });

  const runTurnEffect = Effect.gen(function* () {
    let activeModel = params.model === "default" ? params.settings.defaultModel : params.model;
    let lastReportedModel = activeModel;
    let lastTokenUsage: OrchestrationV2ProviderTurnTokenUsage | undefined;
    let contextWindow = params.contextWindowHint ?? DEFAULT_CONTEXT_WINDOW;

    const compactCmd = parseCompactCommand(params.userMessage.text);
    const mcpBridge = yield* loadMcpBridgeTools({
      threadId: params.threadId,
      enabled: params.settings.enableMcpTools,
      fetchImpl: params.mcpFetch,
    });

    const buildToolset = (): ReadonlyArray<SubjectAgentToolDefinition> => {
      const base: Array<SubjectAgentToolDefinition> = [
        ...filesystemTools,
        ...searchTools,
        ...shellTools,
        ...gitTools,
        ...planTools,
        ...(params.settings.enableSubagents ? subagentTools : []),
        ...mcpBridge.tools,
      ];
      return base;
    };

    const allTools = buildToolset();
    const toolsByName = new Map(allTools.map((tool) => [tool.definition.name, tool]));
    const skeletonResult = yield* buildRepoSkeleton({
      cwd: params.cwd,
      extraRoots: params.extraRoots,
    });
    const initialSkeleton = skeletonResult.ok ? skeletonResult.skeleton : "";

    const makeKernel = (
      systemPrompt: string,
      skeleton: string,
      history: ReadonlyArray<CanonicalMessage>,
    ) => {
      const kernel = createContextKernel({
        zone0: {
          system: systemPrompt,
          tools: allTools.map((tool) => tool.definition),
        },
        initialRepoSkeleton: skeleton,
      });
      if (history.length > 0) {
        kernel.appendTurns(history);
      }
      return kernel;
    };

    const stored = yield* sessionPort
      .readMessages({ providerThreadId: params.providerThreadId })
      .pipe(
        Effect.orElseSucceed(() => ({
          compactedSummary: null,
          compactedUpToTurnOrdinal: null,
          messages: [],
        })),
      );
    const hydratedHistory: Array<CanonicalMessage> = [];
    if (stored.compactedSummary !== null) {
      hydratedHistory.push({
        role: "developer",
        content: `[Compacted Conversation Summary]\n${stored.compactedSummary}`,
      });
    }
    for (const row of stored.messages) {
      hydratedHistory.push(parseStoredMessage(row.contentJson, row.role));
    }

    const systemPrompt = buildZone0SystemPrompt({
      settings: params.settings,
      runtimePolicy: params.runtimePolicy,
      model: activeModel,
      hasMcpTools: mcpBridge.connected,
      mcpWarning: mcpBridge.warning,
    });
    let kernel = makeKernel(systemPrompt, initialSkeleton, hydratedHistory);

    if (compactCmd !== null) {
      const compacted = yield* compactConversation(kernel, compactCmd.customInstructions, "manual");
      if (!compacted.ok) {
        return {
          status: "failed" as const,
          failure: classifyRouterFailure(compacted.error),
          model: lastReportedModel,
          tokenUsage: lastTokenUsage,
        };
      }
      return {
        status: "completed" as const,
        failure: null,
        model: lastReportedModel,
        tokenUsage: lastTokenUsage,
      };
    }

    const userContent = yield* resolveUserContent(
      params.userMessage.text,
      params.userMessage.attachments,
    );
    const contextPrefix =
      params.appContext && params.appContext.length > 0
        ? `${params.appContext.map((c) => `[App Context: ${c.key}]\n${c.text}`).join("\n\n")}\n\n`
        : "";
    const initialUserMessage: CanonicalMessage = {
      role: "user",
      content:
        typeof userContent === "string"
          ? `${contextPrefix}${userContent}`
          : [
              ...(contextPrefix.length > 0 ? [{ type: "text" as const, text: contextPrefix }] : []),
              ...userContent,
            ],
    };
    yield* persistAndAppend(kernel, [initialUserMessage]);

    const latch = createGreenAnchorLatch();
    const recentToolSignatures: Array<string> = [];
    const recentErrors: Array<string> = [];
    const modifiedFilesInTurn = new Set<string>();
    const pendingCheckEvents: Array<{
      readonly checkName: string;
      readonly command: string;
      readonly exitCode: number;
      readonly rawOutput: string;
      readonly passed: boolean;
    }> = [];
    let verifiedSinceLastEdit = false;
    let lastDiagnosticsSummary: string | undefined;

    const runSubagentLoop = Effect.fn("SubjectAgent.runSubagentLoop")(function* (
      subReq: SubagentRunRequest,
    ): Effect.fn.Return<SubagentRunResult> {
      const subKernel = createContextKernel({
        zone0: {
          system: buildZone0SystemPrompt({
            settings: params.settings,
            runtimePolicy: params.runtimePolicy,
            model: subReq.model ?? activeModel,
            hasMcpTools: false,
          }),
          tools: allTools
            .filter((t) => t.definition.name !== "spawn_subagent")
            .map((t) => t.definition),
        },
        initialRepoSkeleton: kernel.getZone1().repoSkeleton,
      });
      subKernel.appendTurn({ role: "user", content: subReq.prompt });
      const maxSubSteps = subReq.maxSteps ?? SUBAGENT_DEFAULT_MAX_STEPS;
      let finalText = "";
      for (let subStep = 1; subStep <= maxSubSteps; subStep += 1) {
        if (interruptRequested) {
          return { status: "interrupted" as const, output: finalText || "Subagent interrupted." };
        }
        subKernel.setVolatileTail({
          cwd: params.cwd,
          turnNumber: subStep,
        });
        const compiled = subKernel.compileRequest({
          model: subReq.model ?? activeModel,
          stream: false,
        });
        const resp = yield* router
          .chat(compiled.request, {
            threadId: params.threadId,
            providerThreadId: params.providerThreadId,
            taskKind: "subagent",
          })
          .pipe(Effect.result);
        if (resp._tag === "Failure") {
          return { status: "failed" as const, output: resp.failure.message };
        }
        const assistantMsg = resp.success.message;
        subKernel.appendTurn(assistantMsg);
        finalText = extractMessageText(assistantMsg);
        const calls = assistantMsg.toolCalls ?? [];
        if (calls.length === 0) {
          return { status: "completed" as const, output: finalText };
        }
        for (const call of calls) {
          const toolDef = toolsByName.get(call.name);
          const parsedResult = parseToolArgumentsJson(call.argumentsJson);
          const parsedArgs = parsedResult.ok ? parsedResult.args : {};
          const subItemId = idAllocator.derive.turnItemFromProviderItem({
            driver: params.driver,
            nativeItemId: `${params.providerTurn.id}:sub:${call.id}`,
          });
          const subNodeId = idAllocator.derive.nodeFromProviderItem({
            driver: params.driver,
            nativeItemId: `${params.providerTurn.id}:sub:${call.id}`,
          });
          const toolOut = !parsedResult.ok
            ? { output: parsedResult.error, isError: true }
            : toolDef
              ? yield* provideToolServices(
                  toolDef.execute(parsedArgs, {
                    driver: params.driver,
                    instanceId: params.instanceId,
                    threadId: params.threadId,
                    runId: params.runId,
                    rootNodeId: params.rootNodeId,
                    providerThreadId: params.providerThreadId,
                    providerTurnId: params.providerTurn.id,
                    cwd: params.cwd,
                    extraRoots: params.extraRoots,
                    runtimePolicy: params.runtimePolicy,
                    settings: params.settings,
                    toolCallId: call.id,
                    itemId: subItemId,
                    nodeId: subNodeId,
                    itemOrdinal: nextOrdinal(),
                    emitEvent: params.emitEvent,
                    permissionGate,
                  }),
                )
              : { output: `Unknown tool: ${call.name}`, isError: true };
          subKernel.appendTurn({
            role: "tool",
            toolCallId: call.id,
            name: call.name,
            content: toolOut.output,
          });
        }
      }
      return {
        status: "completed" as const,
        output: finalText || `Subagent reached max steps (${maxSubSteps}).`,
      };
    });

    const maxSteps = Math.max(1, params.settings.maxStepsPerTurn);

    for (let step = 1; step <= maxSteps; step += 1) {
      if (interruptRequested) {
        return {
          status: "interrupted" as const,
          failure: null,
          model: lastReportedModel,
          tokenUsage: lastTokenUsage,
        };
      }

      // Drain any active steers queued before the next model step.
      if (unreadSteers.length > 0) {
        const batch = unreadSteers.splice(0);
        for (const steer of batch) {
          const steerContent = yield* resolveUserContent(steer.text, steer.attachments);
          yield* persistAndAppend(kernel, [{ role: "user", content: steerContent }]);
          yield* params.emitEvent({
            type: "steer.updated",
            driver: params.driver,
            threadId: params.threadId,
            runId: params.runId,
            messageId: steer.messageId,
            status: "completed",
          });
        }
      }

      const preTurns = kernel.listTurns();
      if (
        preTurns.length > 2 &&
        estimateMessagesTokens(preTurns) >=
          Math.floor(contextWindow * params.settings.autoCompactThresholdRatio)
      ) {
        const autoCompacted = yield* compactConversation(kernel, undefined, "auto");
        if (autoCompacted.ok) {
          kernel = makeKernel(systemPrompt, kernel.getZone1().repoSkeleton, [
            {
              role: "developer",
              content: `[Compacted Conversation Summary]\n${autoCompacted.summaryText}`,
            },
          ]);
        }
      }

      kernel.setVolatileTail({
        cwd: params.cwd,
        turnNumber: step,
        activeFiles: Array.from(modifiedFilesInTurn),
        ...(lastDiagnosticsSummary === undefined
          ? {}
          : { diagnosticsSummary: lastDiagnosticsSummary }),
      });

      const compiled = kernel.compileRequest({
        model: activeModel,
        stream: true,
      });

      let assistantText = "";
      let reasoningText = "";
      const toolCallsByIndex = new Map<
        number,
        { id: string; name: string; argumentsJson: string; thoughtSignature?: string }
      >();
      let streamFailure: SubjectAgentRouterError | null = null;
      let stepUsage: CanonicalUsage | undefined;

      const textNativeId = `${params.providerTurn.id}:s${step}:text`;
      const reasoningNativeId = `${params.providerTurn.id}:s${step}:reasoning`;
      let textStartedAt: DateTime.Utc | null = null;
      let textOrdinal = 0;
      let reasoningStartedAt: DateTime.Utc | null = null;
      let reasoningOrdinal = 0;

      const publishTextItem = Effect.fnUntraced(function* (streaming: boolean) {
        if (textStartedAt === null) {
          textStartedAt = yield* DateTime.now;
          textOrdinal = nextOrdinal();
        }
        const now = yield* DateTime.now;
        const fields = baseFields(textNativeId, textStartedAt, now, textOrdinal);
        const messageId = idAllocator.derive.messageFromProviderItem({
          driver: params.driver,
          nativeItemId: textNativeId,
        });
        const status = streaming ? ("running" as const) : ("completed" as const);
        const node = makeNode(
          textNativeId,
          "assistant_message",
          status,
          textStartedAt,
          streaming ? null : now,
        );
        const turnItem: OrchestrationV2TurnItem = {
          ...fields,
          status,
          title: null,
          completedAt: streaming ? null : now,
          type: "assistant_message",
          messageId,
          text: assistantText,
          streaming,
        };
        if (streaming) {
          openItems.set(textNativeId, { node, turnItem });
        } else {
          openItems.delete(textNativeId);
        }
        yield* params.emitEvent({ type: "node.updated", driver: params.driver, node });
        yield* params.emitEvent({ type: "turn_item.updated", driver: params.driver, turnItem });
        yield* params.emitEvent({
          type: "message.updated",
          driver: params.driver,
          message: {
            id: messageId,
            threadId: params.threadId,
            runId: params.runId,
            nodeId: fields.nodeId,
            role: "assistant",
            text: assistantText,
            attachments: [],
            streaming,
            createdBy: "agent",
            creationSource: "provider",
            createdAt: textStartedAt,
            updatedAt: now,
          },
        });
      });

      const publishReasoningItem = Effect.fnUntraced(function* (streaming: boolean) {
        if (reasoningStartedAt === null) {
          reasoningStartedAt = yield* DateTime.now;
          reasoningOrdinal = nextOrdinal();
        }
        const now = yield* DateTime.now;
        const fields = baseFields(reasoningNativeId, reasoningStartedAt, now, reasoningOrdinal);
        const status = streaming ? ("running" as const) : ("completed" as const);
        const node = makeNode(
          reasoningNativeId,
          "reasoning",
          status,
          reasoningStartedAt,
          streaming ? null : now,
        );
        const turnItem: OrchestrationV2TurnItem = {
          ...fields,
          status,
          title: null,
          completedAt: streaming ? null : now,
          type: "reasoning",
          text: reasoningText,
          streaming,
        };
        if (streaming) {
          openItems.set(reasoningNativeId, { node, turnItem });
        } else {
          openItems.delete(reasoningNativeId);
        }
        yield* params.emitEvent({ type: "node.updated", driver: params.driver, node });
        yield* params.emitEvent({ type: "turn_item.updated", driver: params.driver, turnItem });
      });

      lastReportedModel = activeModel;
      const streamExit = yield* router
        .stream(compiled.request, {
          threadId: params.threadId,
          providerThreadId: params.providerThreadId,
          taskKind: "coding",
          repoKey: params.cwd,
        })
        .pipe(
          Stream.runForEach((chunk) =>
            Effect.gen(function* () {
              switch (chunk.type) {
                case "message_start": {
                  lastReportedModel = chunk.model || lastReportedModel;
                  if (chunk.usage !== undefined) {
                    stepUsage = chunk.usage;
                  }
                  break;
                }
                case "thinking_delta": {
                  reasoningText += chunk.delta;
                  yield* publishReasoningItem(true);
                  break;
                }
                case "text_delta": {
                  if (reasoningStartedAt !== null && openItems.has(reasoningNativeId)) {
                    yield* publishReasoningItem(false);
                  }
                  assistantText += chunk.delta;
                  yield* publishTextItem(true);
                  break;
                }
                case "tool_call_start": {
                  toolCallsByIndex.set(chunk.index, {
                    id: chunk.id,
                    name: chunk.name,
                    argumentsJson: "",
                    ...(chunk.thoughtSignature === undefined
                      ? {}
                      : { thoughtSignature: chunk.thoughtSignature }),
                  });
                  break;
                }
                case "tool_call_delta": {
                  const existing = toolCallsByIndex.get(chunk.index);
                  if (existing !== undefined) {
                    existing.argumentsJson += chunk.argumentsDelta;
                  }
                  break;
                }
                case "tool_call_end": {
                  break;
                }
                case "usage": {
                  stepUsage = chunk.usage;
                  break;
                }
                case "message_end": {
                  if (chunk.usage !== undefined) {
                    stepUsage = chunk.usage;
                  }
                  break;
                }
                case "error": {
                  streamFailure = new SubjectAgentRouterError({
                    operation: "stream",
                    message: chunk.message,
                    ...(chunk.code === undefined ? {} : { code: chunk.code }),
                    ...(chunk.category === undefined ? {} : { category: chunk.category }),
                  });
                  break;
                }
              }
            }),
          ),
          Effect.result,
        );

      if (reasoningStartedAt !== null && openItems.has(reasoningNativeId)) {
        yield* publishReasoningItem(false);
      }
      if (textStartedAt !== null && openItems.has(textNativeId)) {
        yield* publishTextItem(false);
      }

      if (streamExit._tag === "Failure") {
        streamFailure = streamExit.failure;
      }

      if (streamFailure !== null) {
        return {
          status: "failed" as const,
          failure: classifyRouterFailure(streamFailure),
          model: lastReportedModel,
          tokenUsage: lastTokenUsage,
        };
      }

      if (stepUsage !== undefined) {
        const now = yield* DateTime.now;
        lastTokenUsage = formatTokenUsage(stepUsage, contextWindow, now);
        yield* params.emitEvent({
          type: "provider_turn.updated",
          driver: params.driver,
          threadId: params.threadId,
          providerTurn: {
            ...params.providerTurn,
            model: lastReportedModel,
            tokenUsage: lastTokenUsage,
          },
        });
      }

      const toolCalls: Array<CanonicalToolCall> = Array.from(toolCallsByIndex.entries())
        .sort(([a], [b]) => a - b)
        .map(([, call]) => ({
          id: call.id,
          name: call.name,
          argumentsJson: call.argumentsJson || "{}",
          ...(call.thoughtSignature === undefined
            ? {}
            : { thoughtSignature: call.thoughtSignature }),
        }));

      const assistantMessage: CanonicalMessage = {
        role: "assistant",
        content: assistantText,
        ...(reasoningText.length > 0 ? { thinking: reasoningText } : {}),
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      };
      yield* persistAndAppend(kernel, [assistantMessage]);

      if (toolCalls.length > 0) {
        const toolResults = yield* Effect.forEach(
          toolCalls,
          (call) =>
            Effect.gen(function* () {
              const nativeItemId = `${params.providerTurn.id}:s${step}:tool:${call.id}`;
              const startedAt = yield* DateTime.now;
              const ordinal = nextOrdinal();
              const fields = baseFields(nativeItemId, startedAt, startedAt, ordinal);

              const parsedArgResult = parseToolArgumentsJson(call.argumentsJson);
              const parsedArgs = parsedArgResult.ok ? parsedArgResult.args : {};
              const parseError = parsedArgResult.ok ? undefined : parsedArgResult.error;

              const nodeKind: OrchestrationV2ExecutionNode["kind"] =
                call.name === "spawn_subagent"
                  ? "subagent"
                  : call.name === "submit_plan"
                    ? "plan"
                    : "tool_call";
              const runningNode = makeNode(nativeItemId, nodeKind, "running", startedAt, null);
              const initialItem: OrchestrationV2TurnItem =
                call.name === "run_command"
                  ? {
                      ...fields,
                      status: "running",
                      title:
                        typeof parsedArgs["command"] === "string"
                          ? parsedArgs["command"].slice(0, 120)
                          : "run_command",
                      completedAt: null,
                      type: "command_execution",
                      input: typeof parsedArgs["command"] === "string" ? parsedArgs["command"] : "",
                    }
                  : {
                      ...fields,
                      status: "running",
                      title: call.name,
                      completedAt: null,
                      type: "dynamic_tool",
                      toolName: call.name,
                      input: parsedArgs,
                    };

              openItems.set(nativeItemId, { node: runningNode, turnItem: initialItem });
              yield* params.emitEvent({
                type: "node.updated",
                driver: params.driver,
                node: runningNode,
              });
              yield* params.emitEvent({
                type: "turn_item.updated",
                driver: params.driver,
                turnItem: initialItem,
              });

              const toolDef = toolsByName.get(call.name);
              const toolContext: SubjectAgentToolExecutionContext = {
                driver: params.driver,
                instanceId: params.instanceId,
                threadId: params.threadId,
                runId: params.runId,
                rootNodeId: params.rootNodeId,
                providerThreadId: params.providerThreadId,
                providerTurnId: params.providerTurn.id,
                cwd: params.cwd,
                extraRoots: params.extraRoots,
                runtimePolicy: params.runtimePolicy,
                settings: params.settings,
                toolCallId: call.id,
                itemId: fields.id,
                nodeId: fields.nodeId,
                itemOrdinal: ordinal,
                emitEvent: params.emitEvent,
                permissionGate,
                onFilesModified: (paths) => {
                  verifiedSinceLastEdit = false;
                  for (const modified of paths) {
                    modifiedFilesInTurn.add(modified);
                  }
                },
                onCheckCompleted: (check) => {
                  pendingCheckEvents.push(check);
                },
                runSubagent: Effect.fn("SubjectAgent.runSubagent")(function* (subReq) {
                  const subFiber = yield* runSubagentLoop(subReq).pipe(Effect.forkIn(scope));
                  const nativeTaskId = `${call.id}:subagent`;
                  activeSubagentFibers.set(nativeTaskId, subFiber);
                  const outcome = yield* Fiber.join(subFiber).pipe(
                    Effect.onInterrupt(() =>
                      Effect.sync(() => {
                        activeSubagentFibers.delete(nativeTaskId);
                      }),
                    ),
                  );
                  activeSubagentFibers.delete(nativeTaskId);
                  return outcome;
                }),
              };

              const result =
                parseError !== undefined
                  ? { output: parseError, isError: true }
                  : toolDef === undefined
                    ? { output: `Unknown tool: ${call.name}`, isError: true }
                    : yield* toolDef.execute(parsedArgs, toolContext);

              const completedAt = yield* DateTime.now;
              openItems.delete(nativeItemId);
              const finalStatus = interruptRequested
                ? ("interrupted" as const)
                : result.isError
                  ? ("failed" as const)
                  : ("completed" as const);
              const completedNode = {
                ...runningNode,
                status: finalStatus,
                completedAt,
              };
              const completedItem = {
                ...initialItem,
                ...result.itemOverride,
                status: result.itemOverride?.status ?? finalStatus,
                completedAt: result.itemOverride?.completedAt ?? completedAt,
                updatedAt: completedAt,
              } as OrchestrationV2TurnItem;

              yield* params.emitEvent({
                type: "node.updated",
                driver: params.driver,
                node: completedNode,
              });
              if (!result.skipDefaultTurnItem) {
                yield* params.emitEvent({
                  type: "turn_item.updated",
                  driver: params.driver,
                  turnItem: completedItem,
                });
              }

              recentToolSignatures.push(`${call.name}:${call.argumentsJson}`);
              if (result.isError) {
                recentErrors.push(result.output);
              }

              return {
                role: "tool" as const,
                toolCallId: call.id,
                name: call.name,
                content: result.output,
              } satisfies CanonicalMessage;
            }),
          { concurrency: 4 },
        );

        yield* persistAndAppend(kernel, toolResults);

        // Refresh Zone 1 skeleton if files were modified in this step.
        if (modifiedFilesInTurn.size > 0) {
          const refreshed = yield* buildRepoSkeleton({
            cwd: params.cwd,
            extraRoots: params.extraRoots,
          });
          if (refreshed.ok) {
            kernel.updateZone1(refreshed.skeleton);
          }
        }

        // Process any verification checks that ran during tools (Green-Anchor Latch + Cascade-on-Red + Truth signal).
        let verificationPassed = false;
        while (pendingCheckEvents.length > 0) {
          const check = pendingCheckEvents.shift()!;
          verificationPassed = check.passed;
          const anchorState = latch.recordCheckResult({
            turn: step,
            label: check.checkName,
            passed: check.passed,
            summary: check.passed
              ? `${check.checkName} passed`
              : `${check.checkName} failed (exit ${check.exitCode})`,
            filesChanged: Array.from(modifiedFilesInTurn),
          });
          yield* router.recordExecutionTruth({
            providerModelKey: lastReportedModel,
            repoKey: params.cwd,
            language: "typescript",
            taskKind: "coding",
            passed: check.passed,
            checkName: check.checkName,
            exitCode: check.exitCode,
          });

          if (check.passed) {
            verifiedSinceLastEdit = true;
            lastDiagnosticsSummary = undefined;
          } else if (params.settings.enableGreenAnchorLatch) {
            verifiedSinceLastEdit = false;
            const digest = buildPdrFailureDigest({
              checkName: check.checkName,
              command: check.command,
              exitCode: check.exitCode,
              rawOutput: check.rawOutput,
              lastGreenAnchor: anchorState.lastGreenAnchor,
            });
            lastDiagnosticsSummary = digest.problem;
            // Cascade-on-Red: escalate to reasoning model when a check fails.
            if (params.settings.escalationModel.trim().length > 0) {
              activeModel = params.settings.escalationModel.trim();
            }
            const rollbackNote = latch.shouldRollbackToGreenAnchor()
              ? `\n\n[Green-Anchor Latch] Consecutive red turns reached (${anchorState.consecutiveRedTurns}). Consider reverting to last green anchor at turn ${anchorState.lastGreenAnchor?.turn ?? "?"}.`
              : "";
            yield* persistAndAppend(kernel, [
              {
                role: "developer",
                content: `${digest.formatted}${rollbackNote}`,
              },
            ]);
          }
        }

        const earlyStop = evaluateEarlyStop({
          turn: step,
          maxTurns: maxSteps,
          recentToolSignatures,
          recentErrors,
          greenAnchorState: latch.getState(),
          verificationPassed,
          pendingWorkCount: unreadSteers.length,
        });
        if (earlyStop.shouldStop && earlyStop.reason !== "continue") {
          break;
        }
        continue;
      }

      // No tool calls: run configured verifyCommand if edits happened and haven't been verified yet.
      if (
        params.settings.enableGreenAnchorLatch &&
        params.settings.verifyCommand.trim().length > 0 &&
        modifiedFilesInTurn.size > 0 &&
        !verifiedSinceLastEdit &&
        params.runtimePolicy.interactionMode !== "plan" &&
        step < maxSteps
      ) {
        const verifyCommand = params.settings.verifyCommand.trim();
        const verifyItemId = `${params.providerTurn.id}:s${step}:verify`;
        const startedAt = yield* DateTime.now;
        const ordinal = nextOrdinal();
        const fields = baseFields(verifyItemId, startedAt, startedAt, ordinal);
        const verifyNode = makeNode(verifyItemId, "tool_call", "running", startedAt, null);
        const verifyItem: OrchestrationV2TurnItem = {
          ...fields,
          status: "running",
          title: `Verify: ${verifyCommand}`,
          completedAt: null,
          type: "command_execution",
          input: verifyCommand,
        };
        openItems.set(verifyItemId, { node: verifyNode, turnItem: verifyItem });
        yield* params.emitEvent({ type: "node.updated", driver: params.driver, node: verifyNode });
        yield* params.emitEvent({
          type: "turn_item.updated",
          driver: params.driver,
          turnItem: verifyItem,
        });

        const verifyOutcome = yield* executeShellCommand({
          command: verifyCommand,
          cwd: params.cwd,
          timeoutMs: params.settings.shellTimeoutMs,
          checkName: "verifyCommand",
          ctx: {
            driver: params.driver,
            instanceId: params.instanceId,
            threadId: params.threadId,
            runId: params.runId,
            rootNodeId: params.rootNodeId,
            providerThreadId: params.providerThreadId,
            providerTurnId: params.providerTurn.id,
            cwd: params.cwd,
            extraRoots: params.extraRoots,
            runtimePolicy: params.runtimePolicy,
            settings: params.settings,
            toolCallId: verifyItemId,
            itemId: fields.id,
            nodeId: fields.nodeId,
            itemOrdinal: ordinal,
            emitEvent: params.emitEvent,
            permissionGate,
          },
        });
        const passed = verifyOutcome.exitCode === 0 && !verifyOutcome.timedOut;
        const completedAt = yield* DateTime.now;
        openItems.delete(verifyItemId);
        yield* params.emitEvent({
          type: "node.updated",
          driver: params.driver,
          node: { ...verifyNode, status: passed ? "completed" : "failed", completedAt },
        });
        yield* params.emitEvent({
          type: "turn_item.updated",
          driver: params.driver,
          turnItem: {
            ...verifyItem,
            status: passed ? "completed" : "failed",
            completedAt,
            updatedAt: completedAt,
            exitCode: verifyOutcome.exitCode,
            outputIndicatesFailure: !passed,
          },
        });

        const anchorState = latch.recordCheckResult({
          turn: step,
          label: "verifyCommand",
          passed,
          summary: passed
            ? "verifyCommand passed"
            : `verifyCommand failed (exit ${verifyOutcome.exitCode})`,
          filesChanged: Array.from(modifiedFilesInTurn),
        });
        yield* router.recordExecutionTruth({
          providerModelKey: lastReportedModel,
          repoKey: params.cwd,
          language: "typescript",
          taskKind: "coding",
          passed,
          checkName: "verifyCommand",
          exitCode: verifyOutcome.exitCode,
        });

        if (passed) {
          verifiedSinceLastEdit = true;
          lastDiagnosticsSummary = undefined;
          const stopDecision = evaluateEarlyStop({
            turn: step,
            maxTurns: maxSteps,
            recentToolSignatures,
            recentErrors,
            greenAnchorState: anchorState,
            verificationPassed: true,
            pendingWorkCount: unreadSteers.length,
          });
          if (stopDecision.shouldStop && unreadSteers.length === 0) {
            break;
          }
        } else {
          const digest = buildPdrFailureDigest({
            checkName: "verifyCommand",
            command: verifyCommand,
            exitCode: verifyOutcome.exitCode,
            rawOutput: verifyOutcome.rawOutput,
            lastGreenAnchor: anchorState.lastGreenAnchor,
          });
          lastDiagnosticsSummary = digest.problem;
          if (params.settings.escalationModel.trim().length > 0) {
            activeModel = params.settings.escalationModel.trim();
          }
          yield* persistAndAppend(kernel, [{ role: "developer", content: digest.formatted }]);
          continue;
        }
      }

      if (unreadSteers.length > 0) {
        continue;
      }
      break;
    }

    return {
      status: interruptRequested ? ("interrupted" as const) : ("completed" as const),
      failure: null,
      model: lastReportedModel,
      tokenUsage: lastTokenUsage,
    };
  });

  const settleOpenWork = Effect.fnUntraced(function* (
    terminalStatus: "completed" | "interrupted" | "failed",
  ) {
    const settledAt = yield* DateTime.now;
    const itemStatus = terminalStatus === "failed" ? "failed" : "interrupted";
    for (const entry of openItems.values()) {
      yield* params.emitEvent({
        type: "node.updated",
        driver: params.driver,
        node: { ...entry.node, status: itemStatus, completedAt: settledAt },
      });
      yield* params.emitEvent({
        type: "turn_item.updated",
        driver: params.driver,
        turnItem: {
          ...entry.turnItem,
          status: itemStatus,
          completedAt: settledAt,
          updatedAt: settledAt,
        },
      });
    }
    openItems.clear();

    for (const steer of unreadSteers.splice(0)) {
      yield* params.emitEvent({
        type: "steer.updated",
        driver: params.driver,
        threadId: params.threadId,
        runId: params.runId,
        messageId: steer.messageId,
        status: "cancelled",
      });
    }

    yield* params.approvalController.cancelAll(settledAt);
  });

  let settled = false;
  const settleOnce = (outcome: {
    readonly status: "completed" | "interrupted" | "failed";
    readonly failure: OrchestrationV2ProviderFailure | null;
    readonly model: string;
    readonly tokenUsage?: OrchestrationV2ProviderTurnTokenUsage | undefined;
  }) =>
    Effect.suspend(() => {
      if (settled) return Effect.void;
      settled = true;
      return params.onSettled(outcome);
    });

  const fiber = yield* runTurnEffect.pipe(
    Effect.provideService(SubjectAgentRouterPort, router),
    Effect.provideService(SubjectAgentSessionPort, sessionPort),
    Effect.provideService(FileSystem.FileSystem, fs),
    Effect.provideService(IdAllocator.IdAllocatorV2, idAllocator),
    Effect.provideService(ProviderHost.ProviderHost, host),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.provideService(Path.Path, path),
    Effect.provideService(McpProviderSessions.McpProviderSessions, mcpSessions),
    Effect.onInterrupt(() =>
      Effect.gen(function* () {
        interruptRequested = true;
        for (const subFiber of activeSubagentFibers.values()) {
          yield* Fiber.interrupt(subFiber).pipe(Effect.ignore);
        }
        activeSubagentFibers.clear();
        yield* settleOpenWork("interrupted");
        yield* settleOnce({
          status: "interrupted",
          failure: null,
          model: params.model,
        });
      }),
    ),
    Effect.flatMap((outcome) =>
      Effect.gen(function* () {
        if (outcome.status !== "completed") {
          yield* settleOpenWork(outcome.status);
        }
        yield* settleOnce(outcome);
      }),
    ),
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        yield* settleOpenWork("failed");
        const failure = makeProviderFailure({
          cause,
          message: "Built-in Subject Agent turn failed.",
          class: "provider_error",
          retryable: false,
        });
        yield* settleOnce({
          status: "failed",
          failure,
          model: params.model,
        });
      }),
    ),
    Effect.forkIn(scope),
  );

  return {
    providerTurn: params.providerTurn,
    fiber,
    steer: (steerInput) =>
      Effect.sync(() => {
        unreadSteers.push(steerInput);
      }),
    interrupt: Effect.fn("SubjectAgent.turn.interrupt")(function* () {
      interruptRequested = true;
      for (const subFiber of activeSubagentFibers.values()) {
        yield* Fiber.interrupt(subFiber).pipe(Effect.ignore);
      }
      activeSubagentFibers.clear();
      yield* Fiber.interrupt(fiber).pipe(Effect.ignore);
    }),
    stopSubagent: Effect.fn("SubjectAgent.turn.stopSubagent")(function* (nativeTaskId) {
      const subFiber = activeSubagentFibers.get(nativeTaskId);
      if (subFiber === undefined) return false;
      activeSubagentFibers.delete(nativeTaskId);
      yield* Fiber.interrupt(subFiber).pipe(Effect.ignore);
      return true;
    }),
  };
});
