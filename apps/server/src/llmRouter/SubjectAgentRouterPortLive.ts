import { LlmRouterErrorCategory, type LlmRouterOperationError } from "@thesubject/contracts";
import type { TruthOutcomeSignal } from "@thesubject/llm-router/routing/truthBandit";
import {
  SubjectAgentRouterError,
  SubjectAgentRouterPort,
  SubjectAgentSessionPort,
  SubjectAgentSessionPortError,
  type SubjectAgentRouterCallOptions,
} from "@thesubject/provider-subject-agent/server";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as SubjectAgentSessionStore from "../provider/SubjectAgentSessionStore.ts";
import * as LlmRouterService from "./LlmRouterService.ts";

const decodeErrorCategory = Schema.decodeUnknownOption(LlmRouterErrorCategory);

const mapCallOptions = (
  options?: SubjectAgentRouterCallOptions,
): LlmRouterService.LlmRouterGatewayContext | undefined => {
  if (!options) return undefined;
  const sessionId = options.providerThreadId ?? options.threadId;
  return {
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(options.repoKey !== undefined ? { repoKey: options.repoKey } : {}),
    ...(options.language !== undefined ? { language: options.language } : {}),
    ...(options.taskKind !== undefined ? { taskKind: options.taskKind } : {}),
  };
};

const toRouterError = (
  operation: "chat" | "stream" | "listModels",
  error: LlmRouterService.LlmRouterGatewayError | LlmRouterOperationError,
): SubjectAgentRouterError => {
  if (LlmRouterService.isLlmRouterGatewayError(error)) {
    const category =
      error.errorCategory !== undefined ? decodeErrorCategory(error.errorCategory) : Option.none();
    return new SubjectAgentRouterError({
      operation,
      message: error.message,
      code: error.code,
      ...(Option.isSome(category) ? { category: category.value } : {}),
      httpStatus: error.httpStatus,
      cause: error,
    });
  }
  return new SubjectAgentRouterError({
    operation,
    message: error.message,
    code: error.reason,
    cause: error,
  });
};

const mapTruthSignal = (passed: boolean, checkName?: string): TruthOutcomeSignal => {
  const lower = checkName?.toLowerCase() ?? "";
  if (passed) {
    if (lower.includes("lint")) return "lint_pass";
    if (lower.includes("compile") || lower.includes("typecheck")) return "compile_pass";
    return "test_pass";
  }
  if (lower.includes("compile") || lower.includes("typecheck")) return "compile_fail";
  return "test_fail";
};

const toSessionPortError =
  (operation: string, providerThreadId: string) =>
  (cause: SubjectAgentSessionStore.SubjectAgentSessionStoreError): SubjectAgentSessionPortError =>
    new SubjectAgentSessionPortError({
      operation,
      providerThreadId,
      message: cause.message,
      cause,
    });

export const layerRouterPort = Layer.effect(
  SubjectAgentRouterPort,
  Effect.gen(function* () {
    const router = yield* LlmRouterService.LlmRouterService;

    return SubjectAgentRouterPort.of({
      chat: Effect.fn("SubjectAgentRouterPort.chat")(function* (request, options) {
        return yield* router
          .chatCompletion({
            request,
            context: mapCallOptions(options),
          })
          .pipe(Effect.mapError((error) => toRouterError("chat", error)));
      }),

      stream: (request, options) =>
        router
          .streamChatCompletion({
            request,
            context: mapCallOptions(options),
          })
          .pipe(Stream.mapError((error) => toRouterError("stream", error))),

      listModels: Effect.fn("SubjectAgentRouterPort.listModels")(function* (input) {
        const result = yield* router
          .listModels(
            input?.includeDisabled !== undefined ? { includeDisabled: input.includeDisabled } : {},
          )
          .pipe(Effect.mapError((error) => toRouterError("listModels", error)));
        return result.models;
      }),

      recordExecutionTruth: Effect.fn("SubjectAgentRouterPort.recordExecutionTruth")(
        function* (input) {
          yield* router
            .recordExecutionTruth({
              repoKey: input.repoKey,
              language: input.language,
              taskKind: input.taskKind,
              providerModelKey: input.providerModelKey,
              signal: mapTruthSignal(input.passed, input.checkName),
            })
            .pipe(Effect.asVoid, Effect.ignore);
        },
      ),
    });
  }),
);

export const layerSessionPort = Layer.effect(
  SubjectAgentSessionPort,
  Effect.gen(function* () {
    const store = yield* SubjectAgentSessionStore.SubjectAgentSessionStore;

    return SubjectAgentSessionPort.of({
      ensureThread: Effect.fn("SubjectAgentSessionPort.ensureThread")(function* (input) {
        return yield* store
          .ensureThread({
            providerThreadId: input.providerThreadId,
            appThreadId: input.appThreadId ?? null,
            providerInstanceId: input.providerInstanceId,
            cwd: input.cwd,
            modelId: input.modelId,
          })
          .pipe(Effect.mapError(toSessionPortError("ensureThread", input.providerThreadId)));
      }),

      getThread: Effect.fn("SubjectAgentSessionPort.getThread")(function* (providerThreadId) {
        return yield* store
          .getThread(providerThreadId)
          .pipe(Effect.mapError(toSessionPortError("getThread", providerThreadId)));
      }),

      appendMessages: Effect.fn("SubjectAgentSessionPort.appendMessages")(function* (input) {
        return yield* store
          .appendMessages({
            providerThreadId: input.providerThreadId,
            turnOrdinal: input.turnOrdinal,
            messages: input.messages.map((message) => ({
              role: message.role,
              contentJson: message.contentJson,
              ...(message.tokenEstimate !== undefined
                ? { tokenEstimate: message.tokenEstimate }
                : {}),
            })),
          })
          .pipe(Effect.mapError(toSessionPortError("appendMessages", input.providerThreadId)));
      }),

      readMessages: Effect.fn("SubjectAgentSessionPort.readMessages")(function* (input) {
        return yield* store
          .readMessages({
            providerThreadId: input.providerThreadId,
            ...(input.upToTurnOrdinal !== undefined
              ? { upToTurnOrdinal: input.upToTurnOrdinal }
              : {}),
            ...(input.includeCompacted !== undefined
              ? { includeCompacted: input.includeCompacted }
              : {}),
          })
          .pipe(Effect.mapError(toSessionPortError("readMessages", input.providerThreadId)));
      }),

      rollbackToTurnOrdinal: Effect.fn("SubjectAgentSessionPort.rollbackToTurnOrdinal")(
        function* (input) {
          yield* store
            .rollbackToTurnOrdinal(input)
            .pipe(
              Effect.mapError(toSessionPortError("rollbackToTurnOrdinal", input.providerThreadId)),
            );
        },
      ),

      forkThread: Effect.fn("SubjectAgentSessionPort.forkThread")(function* (input) {
        return yield* store
          .forkThread({
            sourceProviderThreadId: input.sourceProviderThreadId,
            targetProviderThreadId: input.targetProviderThreadId,
            ...(input.targetAppThreadId !== undefined
              ? { targetAppThreadId: input.targetAppThreadId }
              : {}),
            ...(input.upToTurnOrdinal !== undefined
              ? { upToTurnOrdinal: input.upToTurnOrdinal }
              : {}),
          })
          .pipe(Effect.mapError(toSessionPortError("forkThread", input.sourceProviderThreadId)));
      }),

      markCompacted: Effect.fn("SubjectAgentSessionPort.markCompacted")(function* (input) {
        yield* store
          .markCompacted(input)
          .pipe(Effect.mapError(toSessionPortError("markCompacted", input.providerThreadId)));
      }),
    });
  }),
);

export const layer = Layer.mergeAll(layerRouterPort, layerSessionPort);
export const SubjectAgentRouterPortLive = layer;
