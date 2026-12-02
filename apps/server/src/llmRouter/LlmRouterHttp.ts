import {
  AuthOrchestrationOperateScope,
  type LlmRouterVirtualKeyMetadata,
} from "@thesubject/contracts";
import {
  encodeAnthropicSseChunk,
  fromAnthropicRequest,
  toAnthropicResponse,
} from "@thesubject/llm-router/translators/anthropic";
import {
  encodeOpenAiChatSseChunk,
  fromOpenAiChatRequest,
  fromOpenAiEmbeddingRequest,
  fromOpenAiResponsesRequest,
  toOpenAiChatResponse,
  toOpenAiEmbeddingResponse,
  toOpenAiResponsesResponse,
} from "@thesubject/llm-router/translators/openai";
import type { CanonicalStreamChunk } from "@thesubject/llm-router/types";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as LlmRouterService from "./LlmRouterService.ts";

const SSE_HEADERS = {
  "cache-control": "no-store, no-transform",
  "x-accel-buffering": "no",
} as const;

const NO_STORE_HEADERS = {
  "cache-control": "no-store",
} as const;

const VIRTUAL_KEY_PREFIX = "sk-subj-";

function jsonErrorResponse(
  status: number,
  message: string,
  type: string,
  code: string,
  anthropicFormat = false,
): HttpServerResponse.HttpServerResponse {
  if (anthropicFormat) {
    return HttpServerResponse.jsonUnsafe(
      {
        type: "error",
        error: {
          type,
          message,
        },
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
  return HttpServerResponse.jsonUnsafe(
    {
      error: {
        message,
        type,
        code,
      },
    },
    { status, headers: NO_STORE_HEADERS },
  );
}

function mapGatewayOrOperationError(
  error: LlmRouterService.LlmRouterGatewayError | unknown,
  anthropicFormat = false,
): HttpServerResponse.HttpServerResponse {
  if (LlmRouterService.isLlmRouterGatewayError(error)) {
    return jsonErrorResponse(
      error.httpStatus,
      error.message,
      error.code,
      error.code,
      anthropicFormat,
    );
  }
  return jsonErrorResponse(
    500,
    "LLM router request failed.",
    "internal_error",
    "internal_error",
    anthropicFormat,
  );
}

function extractPresentedCredential(request: HttpServerRequest.HttpServerRequest): string | null {
  const bearer = EnvironmentAuth.parseBearerToken(request);
  if (bearer) return bearer;
  const xApiKey = request.headers["x-api-key"];
  if (typeof xApiKey === "string" && xApiKey.trim().length > 0) {
    return xApiKey.trim();
  }
  return null;
}

const authorizeGatewayRequest = Effect.fn("LlmRouterHttp.authorize")(function* (
  request: HttpServerRequest.HttpServerRequest,
  anthropicFormat = false,
): Effect.fn.Return<
  { readonly virtualKey?: LlmRouterVirtualKeyMetadata },
  HttpServerResponse.HttpServerResponse,
  LlmRouterService.LlmRouterService
> {
  const router = yield* LlmRouterService.LlmRouterService;
  const presented = extractPresentedCredential(request);

  if (presented && presented.startsWith(VIRTUAL_KEY_PREFIX)) {
    const vk = yield* router
      .authenticateVirtualKey(presented)
      .pipe(Effect.mapError((err) => mapGatewayOrOperationError(err, anthropicFormat)));
    if (!vk) {
      return yield* Effect.fail(
        jsonErrorResponse(
          401,
          "Invalid or revoked virtual API key.",
          "authentication_error",
          "invalid_api_key",
          anthropicFormat,
        ),
      );
    }
    return { virtualKey: vk };
  }

  const envAuthOpt = yield* Effect.serviceOption(EnvironmentAuth.EnvironmentAuth);
  if (Option.isNone(envAuthOpt)) {
    return yield* Effect.fail(
      jsonErrorResponse(
        401,
        "Missing or invalid API key.",
        "authentication_error",
        "unauthorized",
        anthropicFormat,
      ),
    );
  }

  const session = yield* envAuthOpt.value
    .authenticateHttpRequest(request)
    .pipe(
      Effect.mapError(() =>
        jsonErrorResponse(
          401,
          "Unauthorized.",
          "authentication_error",
          "unauthorized",
          anthropicFormat,
        ),
      ),
    );
  if (!session.scopes.includes(AuthOrchestrationOperateScope)) {
    return yield* Effect.fail(
      jsonErrorResponse(
        403,
        "Insufficient scope for LLM router gateway.",
        "permission_error",
        "insufficient_scope",
        anthropicFormat,
      ),
    );
  }
  return {};
});

function buildGatewayContext(
  request: HttpServerRequest.HttpServerRequest,
  virtualKey: LlmRouterVirtualKeyMetadata | undefined,
): LlmRouterService.LlmRouterGatewayContext {
  const idempotencyKey =
    typeof request.headers["idempotency-key"] === "string" &&
    request.headers["idempotency-key"].trim().length > 0
      ? request.headers["idempotency-key"].trim()
      : undefined;
  const sessionId =
    typeof request.headers["x-session-id"] === "string" &&
    request.headers["x-session-id"].trim().length > 0
      ? request.headers["x-session-id"].trim()
      : undefined;
  const repoKey =
    typeof request.headers["x-repo-key"] === "string" &&
    request.headers["x-repo-key"].trim().length > 0
      ? request.headers["x-repo-key"].trim()
      : undefined;
  const language =
    typeof request.headers["x-language"] === "string" &&
    request.headers["x-language"].trim().length > 0
      ? request.headers["x-language"].trim()
      : undefined;
  const taskKind =
    typeof request.headers["x-task-kind"] === "string" &&
    request.headers["x-task-kind"].trim().length > 0
      ? request.headers["x-task-kind"].trim()
      : undefined;

  return {
    ...(virtualKey !== undefined ? { virtualKey } : {}),
    ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(repoKey !== undefined ? { repoKey } : {}),
    ...(language !== undefined ? { language } : {}),
    ...(taskKind !== undefined ? { taskKind } : {}),
  };
}

function encodeResponsesSseChunk(
  chunk: CanonicalStreamChunk,
  ctx: { readonly responseId: string; readonly model: string },
): ReadonlyArray<string> {
  switch (chunk.type) {
    case "message_start":
      return [
        `event: response.created\ndata: ${JSON.stringify({
          type: "response.created",
          response: {
            id: chunk.id || ctx.responseId,
            model: chunk.model || ctx.model,
            status: "in_progress",
          },
        })}\n\n`,
      ];
    case "text_delta":
      return [
        `event: response.output_text.delta\ndata: ${JSON.stringify({
          type: "response.output_text.delta",
          delta: chunk.delta,
        })}\n\n`,
      ];
    case "thinking_delta":
      return [
        `event: response.reasoning_summary_text.delta\ndata: ${JSON.stringify({
          type: "response.reasoning_summary_text.delta",
          delta: chunk.delta,
        })}\n\n`,
      ];
    case "tool_call_delta":
      return [
        `event: response.function_call_arguments.delta\ndata: ${JSON.stringify({
          type: "response.function_call_arguments.delta",
          call_id: chunk.id ?? `call_${chunk.index}`,
          delta: chunk.argumentsDelta,
        })}\n\n`,
      ];
    case "message_end":
      return [
        `event: response.completed\ndata: ${JSON.stringify({
          type: "response.completed",
          response: {
            id: ctx.responseId,
            model: ctx.model,
            status: chunk.finishReason === "length" ? "incomplete" : "completed",
            ...(chunk.usage !== undefined
              ? {
                  usage: {
                    input_tokens: chunk.usage.inputTokens,
                    output_tokens: chunk.usage.outputTokens,
                    total_tokens:
                      chunk.usage.totalTokens ?? chunk.usage.inputTokens + chunk.usage.outputTokens,
                  },
                }
              : {}),
          },
        })}\n\n`,
        "data: [DONE]\n\n",
      ];
    case "error":
      return [
        `event: error\ndata: ${JSON.stringify({
          type: "error",
          error: { message: chunk.message, ...(chunk.code ? { code: chunk.code } : {}) },
        })}\n\n`,
      ];
    default:
      return [];
  }
}

const handleListModels = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* authorizeGatewayRequest(request).pipe(Effect.result);
  if (auth._tag === "Failure") return auth.failure;

  const router = yield* LlmRouterService.LlmRouterService;
  const listed = yield* router.listModels({}).pipe(
    Effect.mapError((err) => mapGatewayOrOperationError(err)),
    Effect.result,
  );
  if (listed._tag === "Failure") return listed.failure;

  const allowed = auth.success.virtualKey?.allowedModels ?? null;
  const models = listed.success.models
    .filter((m) => allowed === null || allowed.includes("*") || allowed.includes(m.id))
    .map((m) => ({
      id: m.id,
      object: "model",
      owned_by: m.providerId,
      locality: m.locality,
      protocol: m.protocol,
    }));

  return HttpServerResponse.jsonUnsafe(
    { object: "list", data: models },
    { headers: NO_STORE_HEADERS },
  );
});

const handleGetModel = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* authorizeGatewayRequest(request).pipe(Effect.result);
  if (auth._tag === "Failure") return auth.failure;

  const params = yield* HttpRouter.params;
  const rawId = params.id;
  const modelId = rawId ? decodeURIComponent(rawId) : "";
  if (!modelId) {
    return jsonErrorResponse(400, "Missing model id.", "invalid_request_error", "invalid_request");
  }

  const router = yield* LlmRouterService.LlmRouterService;
  const listed = yield* router.listModels({}).pipe(
    Effect.mapError((err) => mapGatewayOrOperationError(err)),
    Effect.result,
  );
  if (listed._tag === "Failure") return listed.failure;

  const found = listed.success.models.find((m) => m.id === modelId);
  if (!found) {
    return jsonErrorResponse(
      404,
      `Model "${modelId}" not found.`,
      "invalid_request_error",
      "model_not_found",
    );
  }

  return HttpServerResponse.jsonUnsafe(
    {
      id: found.id,
      object: "model",
      owned_by: found.providerId,
      locality: found.locality,
      protocol: found.protocol,
    },
    { headers: NO_STORE_HEADERS },
  );
});

const handleChatCompletions = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* authorizeGatewayRequest(request).pipe(Effect.result);
  if (auth._tag === "Failure") return auth.failure;

  const body = yield* request.json.pipe(
    Effect.mapError(() =>
      jsonErrorResponse(400, "Invalid JSON request body.", "invalid_request_error", "invalid_json"),
    ),
    Effect.result,
  );
  if (body._tag === "Failure") return body.failure;

  const canonical = yield* Effect.try({
    try: () => fromOpenAiChatRequest(body.success),
    catch: () =>
      jsonErrorResponse(
        400,
        "Invalid OpenAI chat completions payload.",
        "invalid_request_error",
        "invalid_request",
      ),
  }).pipe(Effect.result);
  if (canonical._tag === "Failure") return canonical.failure;

  const router = yield* LlmRouterService.LlmRouterService;
  const context = buildGatewayContext(request, auth.success.virtualKey);

  if (canonical.success.stream) {
    const stream = router.streamChatCompletion({ request: canonical.success, context });
    const streamId = `chatcmpl_${canonical.success.model}`;
    const sseTextStream = stream.pipe(
      Stream.flatMap((chunk) =>
        Stream.fromIterable(
          encodeOpenAiChatSseChunk(chunk, { id: streamId, model: canonical.success.model }),
        ),
      ),
      Stream.catch((err) => {
        const message = err instanceof Error ? err.message : "LLM router stream failed.";
        return Stream.succeed(
          `data: ${JSON.stringify({ error: { message, type: "gateway_error" } })}\n\ndata: [DONE]\n\n`,
        );
      }),
      Stream.encodeText,
    );
    return HttpServerResponse.stream(sseTextStream, {
      contentType: "text/event-stream",
      headers: SSE_HEADERS,
    });
  }

  const response = yield* router.chatCompletion({ request: canonical.success, context }).pipe(
    Effect.mapError((err) => mapGatewayOrOperationError(err)),
    Effect.result,
  );
  if (response._tag === "Failure") return response.failure;

  return HttpServerResponse.jsonUnsafe(toOpenAiChatResponse(response.success), {
    headers: NO_STORE_HEADERS,
  });
});

const handleResponses = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* authorizeGatewayRequest(request).pipe(Effect.result);
  if (auth._tag === "Failure") return auth.failure;

  const body = yield* request.json.pipe(
    Effect.mapError(() =>
      jsonErrorResponse(400, "Invalid JSON request body.", "invalid_request_error", "invalid_json"),
    ),
    Effect.result,
  );
  if (body._tag === "Failure") return body.failure;

  const canonical = yield* Effect.try({
    try: () => fromOpenAiResponsesRequest(body.success),
    catch: () =>
      jsonErrorResponse(
        400,
        "Invalid OpenAI responses payload.",
        "invalid_request_error",
        "invalid_request",
      ),
  }).pipe(Effect.result);
  if (canonical._tag === "Failure") return canonical.failure;

  const router = yield* LlmRouterService.LlmRouterService;
  const context = buildGatewayContext(request, auth.success.virtualKey);

  if (canonical.success.stream) {
    const stream = router.streamResponses({ request: canonical.success, context });
    const sseTextStream = stream.pipe(
      Stream.flatMap((chunk) =>
        Stream.fromIterable(
          encodeResponsesSseChunk(chunk, {
            responseId: "resp_router",
            model: canonical.success.model,
          }),
        ),
      ),
      Stream.catch((err) => {
        const message = err instanceof Error ? err.message : "LLM router stream failed.";
        return Stream.succeed(
          `event: error\ndata: ${JSON.stringify({ type: "error", error: { message } })}\n\n`,
        );
      }),
      Stream.encodeText,
    );
    return HttpServerResponse.stream(sseTextStream, {
      contentType: "text/event-stream",
      headers: SSE_HEADERS,
    });
  }

  const response = yield* router.responses({ request: canonical.success, context }).pipe(
    Effect.mapError((err) => mapGatewayOrOperationError(err)),
    Effect.result,
  );
  if (response._tag === "Failure") return response.failure;

  return HttpServerResponse.jsonUnsafe(toOpenAiResponsesResponse(response.success), {
    headers: NO_STORE_HEADERS,
  });
});

const handleEmbeddings = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* authorizeGatewayRequest(request).pipe(Effect.result);
  if (auth._tag === "Failure") return auth.failure;

  const body = yield* request.json.pipe(
    Effect.mapError(() =>
      jsonErrorResponse(400, "Invalid JSON request body.", "invalid_request_error", "invalid_json"),
    ),
    Effect.result,
  );
  if (body._tag === "Failure") return body.failure;

  const canonical = yield* Effect.try({
    try: () => fromOpenAiEmbeddingRequest(body.success),
    catch: () =>
      jsonErrorResponse(
        400,
        "Invalid OpenAI embeddings payload.",
        "invalid_request_error",
        "invalid_request",
      ),
  }).pipe(Effect.result);
  if (canonical._tag === "Failure") return canonical.failure;

  const router = yield* LlmRouterService.LlmRouterService;
  const context = buildGatewayContext(request, auth.success.virtualKey);
  const response = yield* router.embeddings({ request: canonical.success, context }).pipe(
    Effect.mapError((err) => mapGatewayOrOperationError(err)),
    Effect.result,
  );
  if (response._tag === "Failure") return response.failure;

  return HttpServerResponse.jsonUnsafe(toOpenAiEmbeddingResponse(response.success), {
    headers: NO_STORE_HEADERS,
  });
});

const handleAnthropicMessages = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* authorizeGatewayRequest(request, true).pipe(Effect.result);
  if (auth._tag === "Failure") return auth.failure;

  const body = yield* request.json.pipe(
    Effect.mapError(() =>
      jsonErrorResponse(
        400,
        "Invalid JSON request body.",
        "invalid_request_error",
        "invalid_json",
        true,
      ),
    ),
    Effect.result,
  );
  if (body._tag === "Failure") return body.failure;

  const canonical = yield* Effect.try({
    try: () => fromAnthropicRequest(body.success),
    catch: () =>
      jsonErrorResponse(
        400,
        "Invalid Anthropic messages payload.",
        "invalid_request_error",
        "invalid_request",
        true,
      ),
  }).pipe(Effect.result);
  if (canonical._tag === "Failure") return canonical.failure;

  const router = yield* LlmRouterService.LlmRouterService;
  const context = buildGatewayContext(request, auth.success.virtualKey);

  if (canonical.success.stream) {
    const stream = router.streamChatCompletion({ request: canonical.success, context });
    const sseTextStream = stream.pipe(
      Stream.flatMap((chunk) => Stream.fromIterable(encodeAnthropicSseChunk(chunk))),
      Stream.catch((err) => {
        const message = err instanceof Error ? err.message : "LLM router stream failed.";
        return Stream.succeed(
          `event: error\ndata: ${JSON.stringify({ type: "error", error: { type: "api_error", message } })}\n\n`,
        );
      }),
      Stream.encodeText,
    );
    return HttpServerResponse.stream(sseTextStream, {
      contentType: "text/event-stream",
      headers: SSE_HEADERS,
    });
  }

  const response = yield* router.chatCompletion({ request: canonical.success, context }).pipe(
    Effect.mapError((err) => mapGatewayOrOperationError(err, true)),
    Effect.result,
  );
  if (response._tag === "Failure") return response.failure;

  return HttpServerResponse.jsonUnsafe(toAnthropicResponse(response.success), {
    headers: NO_STORE_HEADERS,
  });
});

export const routes = [
  HttpRouter.route("GET", "/v1/models", handleListModels),
  HttpRouter.route("GET", "/v1/models/:id", handleGetModel),
  HttpRouter.route("POST", "/v1/chat/completions", handleChatCompletions),
  HttpRouter.route("POST", "/v1/responses", handleResponses),
  HttpRouter.route("POST", "/v1/embeddings", handleEmbeddings),
  HttpRouter.route("POST", "/v1/messages", handleAnthropicMessages),
] as const;

export const layer = HttpRouter.addAll(routes);
