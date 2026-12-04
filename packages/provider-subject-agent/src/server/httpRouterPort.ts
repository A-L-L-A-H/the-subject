import { type LlmRouterModelInfo } from "@thesubject/contracts";
import {
  extractMessageText,
  type CanonicalChatRequest,
  type CanonicalChatResponse,
  type CanonicalErrorCategory,
  type CanonicalFinishReason,
  type CanonicalMessage,
  type CanonicalStreamChunk,
  type CanonicalToolCall,
} from "@thesubject/llm-router/types";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

const encodeUnknownJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

import { SubjectAgentRouterError, SubjectAgentRouterPort } from "./routerPort.ts";

export interface HttpSubjectAgentRouterPortOptions {
  readonly baseUrl?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly defaultModel?: string | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

interface OpenAiToolCall {
  readonly id?: string | undefined;
  readonly type?: string | undefined;
  readonly function?:
    | {
        readonly name?: string | undefined;
        readonly arguments?: string | undefined;
      }
    | undefined;
}

interface OpenAiChatResponse {
  readonly id?: string | undefined;
  readonly model?: string | undefined;
  readonly choices?:
    | ReadonlyArray<{
        readonly finish_reason?: string | undefined;
        readonly message?:
          | {
              readonly role?: string | undefined;
              readonly content?: string | null | undefined;
              readonly tool_calls?: ReadonlyArray<OpenAiToolCall> | undefined;
            }
          | undefined;
      }>
    | undefined;
  readonly usage?:
    | {
        readonly prompt_tokens?: number | undefined;
        readonly completion_tokens?: number | undefined;
        readonly total_tokens?: number | undefined;
      }
    | undefined;
  readonly error?: { readonly message?: string | undefined } | undefined;
}

function classifyHttpCategory(status: number, bodyText: string): CanonicalErrorCategory {
  if (status === 429) return "transient_rpm";
  if (status === 401 || status === 403) return "auth_error";
  if (status === 400 && /context|token|length/i.test(bodyText)) return "context_overflow";
  return "server_error";
}

function mapFinishReason(raw: string | undefined): CanonicalFinishReason {
  if (raw === "stop" || raw === "length" || raw === "tool_calls" || raw === "content_filter") {
    return raw;
  }
  return "stop";
}

function toOpenAiMessages(request: CanonicalChatRequest): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (request.system) {
    const sysText =
      typeof request.system === "string"
        ? request.system
        : request.system
            .map((part) => (part.type === "text" ? part.text : ""))
            .filter(Boolean)
            .join("\n");
    if (sysText) {
      out.push({ role: "system", content: sysText });
    }
  }

  for (const msg of request.messages) {
    if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
      out.push({
        role: "assistant",
        content: extractMessageText(msg) || null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.name, arguments: tc.argumentsJson },
        })),
      });
      continue;
    }

    if (msg.role === "tool") {
      if (Array.isArray(msg.content)) {
        for (const part of msg.content) {
          if (part.type === "tool_result") {
            out.push({
              role: "tool",
              tool_call_id: part.toolCallId,
              content: part.content,
            });
          }
        }
      } else {
        out.push({
          role: "tool",
          tool_call_id: msg.toolCallId ?? "tool-call",
          content: msg.content,
        });
      }
      continue;
    }

    out.push({
      role: msg.role === "developer" ? "system" : msg.role,
      content: extractMessageText(msg),
    });
  }

  return out;
}

function toCanonicalResponse(
  raw: OpenAiChatResponse,
  fallbackModel: string,
  timestampMs: number,
): CanonicalChatResponse {
  const choice = raw.choices?.[0];
  const msg = choice?.message;
  const toolCalls: CanonicalToolCall[] = (msg?.tool_calls ?? [])
    .filter((tc) => tc.function?.name)
    .map((tc, index) => ({
      id: tc.id ?? `call_${index + 1}`,
      name: tc.function!.name!,
      argumentsJson: tc.function?.arguments ?? "{}",
    }));

  const text = typeof msg?.content === "string" ? msg.content : "";
  const canonicalMessage: CanonicalMessage = {
    role: "assistant",
    content: text,
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };

  const inputTokens = raw.usage?.prompt_tokens ?? 0;
  const outputTokens = raw.usage?.completion_tokens ?? 0;
  const timestamp = timestampMs;
  return {
    id: raw.id ?? `http-${timestamp.toString(36)}`,
    model: raw.model ?? fallbackModel,
    message: canonicalMessage,
    finishReason: toolCalls.length > 0 ? "tool_calls" : mapFinishReason(choice?.finish_reason),
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: raw.usage?.total_tokens ?? inputTokens + outputTokens,
    },
  };
}

export function makeHttpSubjectAgentRouterPort(
  options: HttpSubjectAgentRouterPortOptions = {},
): Layer.Layer<SubjectAgentRouterPort> {
  const baseUrl = (
    options.baseUrl ??
    process.env["SUBJECT_AGENT_BASE_URL"] ??
    process.env["MAGPIE_BASE_URL"] ??
    "http://127.0.0.1:3425/v1"
  ).replace(/\/+$/, "");
  const apiKey =
    options.apiKey ??
    process.env["SUBJECT_AGENT_API_KEY"] ??
    process.env["MAGPIE_API_KEY"] ??
    "magpie";
  const defaultModel =
    options.defaultModel ?? process.env["SUBJECT_AGENT_MODEL"] ?? "group/never-stuck";
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 90_000;

  const chatEffect = Effect.fn("SubjectAgentRouterPort.chat")(function* (
    request: CanonicalChatRequest,
  ) {
    const model = request.model || defaultModel;
    const payload: Record<string, unknown> = {
      model,
      messages: toOpenAiMessages(request),
      stream: false,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map((tool) => ({
              type: "function",
              function: {
                name: tool.name,
                description: tool.description ?? "",
                parameters: tool.inputSchema,
              },
            })),
          }
        : {}),
    };

    const body = yield* encodeUnknownJson(payload).pipe(
      Effect.mapError(
        (err) =>
          new SubjectAgentRouterError({
            operation: "chat",
            message: `Failed to encode chat payload: ${err.message}`,
            category: "server_error",
            cause: err,
          }),
      ),
    );
    const response = yield* Effect.tryPromise({
      try: () =>
        fetchFn(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        }),
      catch: (err) =>
        new SubjectAgentRouterError({
          operation: "chat",
          message: err instanceof Error ? err.message : String(err),
          category: "server_error",
          cause: err,
        }),
    });

    const rawText = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: (err) =>
        new SubjectAgentRouterError({
          operation: "chat",
          message: err instanceof Error ? err.message : String(err),
          category: "server_error",
          cause: err,
        }),
    });

    if (!response.ok) {
      return yield* new SubjectAgentRouterError({
        operation: "chat",
        message: `Router HTTP ${response.status}: ${rawText.slice(0, 300)}`,
        httpStatus: response.status,
        category: classifyHttpCategory(response.status, rawText),
      });
    }

    const openAiChatResponse = Schema.Struct({
      id: Schema.optional(Schema.String),
      model: Schema.optional(Schema.String),
      choices: Schema.optional(
        Schema.Array(
          Schema.Struct({
            finish_reason: Schema.optional(Schema.String),
            message: Schema.optional(
              Schema.Struct({
                role: Schema.optional(Schema.String),
                content: Schema.optional(Schema.Union([Schema.String, Schema.Null])),
                tool_calls: Schema.optional(
                  Schema.Array(
                    Schema.Struct({
                      id: Schema.optional(Schema.String),
                      type: Schema.optional(Schema.String),
                      function: Schema.optional(
                        Schema.Struct({
                          name: Schema.optional(Schema.String),
                          arguments: Schema.optional(Schema.String),
                        }),
                      ),
                    }),
                  ),
                ),
              }),
            ),
          }),
        ),
      ),
      usage: Schema.optional(
        Schema.Struct({
          prompt_tokens: Schema.optional(Schema.Number),
          completion_tokens: Schema.optional(Schema.Number),
          total_tokens: Schema.optional(Schema.Number),
        }),
      ),
      error: Schema.optional(Schema.Struct({ message: Schema.optional(Schema.String) })),
    });

    const parsed = yield* Schema.decodeEffect(Schema.fromJsonString(openAiChatResponse))(
      rawText,
    ).pipe(
      Effect.mapError(
        (err) =>
          new SubjectAgentRouterError({
            operation: "chat",
            message: `Failed to parse router response: ${err.message}`,
            category: "server_error",
            cause: err,
          }),
      ),
    );
    const timestamp = yield* Clock.currentTimeMillis;
    return toCanonicalResponse(parsed, model, timestamp);
  });

  const listModelsEffect = Effect.fn("SubjectAgentRouterPort.listModels")(function* () {
    const response = yield* Effect.tryPromise({
      try: () =>
        fetchFn(`${baseUrl}/models`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(15_000),
        }),
      catch: (err) =>
        new SubjectAgentRouterError({
          operation: "listModels",
          message: err instanceof Error ? err.message : String(err),
          category: "server_error",
          cause: err,
        }),
    });

    const rawText = yield* Effect.tryPromise({
      try: () => response.text(),
      catch: (err) =>
        new SubjectAgentRouterError({
          operation: "listModels",
          message: err instanceof Error ? err.message : String(err),
          category: "server_error",
          cause: err,
        }),
    });

    if (!response.ok) {
      return yield* new SubjectAgentRouterError({
        operation: "listModels",
        message: `Router HTTP ${response.status}: ${rawText.slice(0, 300)}`,
        httpStatus: response.status,
        category: classifyHttpCategory(response.status, rawText),
      });
    }

    const openAiModelsResponse = Schema.Struct({
      data: Schema.optional(
        Schema.Array(
          Schema.Struct({
            id: Schema.optional(Schema.String),
            owned_by: Schema.optional(Schema.String),
            context_length: Schema.optional(Schema.Number),
          }),
        ),
      ),
    });

    const parsed = yield* Schema.decodeEffect(Schema.fromJsonString(openAiModelsResponse))(
      rawText,
    ).pipe(
      Effect.mapError(
        (err) =>
          new SubjectAgentRouterError({
            operation: "listModels",
            message: `Failed to parse /models response: ${err.message}`,
            category: "server_error",
            cause: err,
          }),
      ),
    );
    const models: LlmRouterModelInfo[] = (parsed.data ?? [])
      .filter(
        (
          item,
        ): item is {
          readonly id: string;
          readonly owned_by?: string;
          readonly context_length?: number;
        } => typeof item.id === "string" && item.id.trim().length > 0,
      )
      .map((item) => ({
        id: item.id as LlmRouterModelInfo["id"],
        providerId: (item.owned_by?.trim() || "magpie") as LlmRouterModelInfo["providerId"],
        providerName: (item.owned_by?.trim() ||
          "Local Magpie Router") as LlmRouterModelInfo["providerName"],
        protocol: "openai-compatible",
        locality: "local",
        contextWindow: (item.context_length ?? 128_000) as NonNullable<
          LlmRouterModelInfo["contextWindow"]
        >,
        maxOutputTokens: 16_384 as NonNullable<LlmRouterModelInfo["maxOutputTokens"]>,
        isAutoAlias: item.id.startsWith("group/") || item.id.startsWith("auto/"),
        isCombo: item.id.startsWith("group/"),
      }));
    return models;
  });

  return Layer.succeed(
    SubjectAgentRouterPort,
    SubjectAgentRouterPort.of({
      chat: chatEffect,
      stream: (request: CanonicalChatRequest) =>
        Stream.unwrap(
          chatEffect(request).pipe(
            Effect.map((response) => {
              const chunks: CanonicalStreamChunk[] = [
                {
                  type: "message_start",
                  id: response.id,
                  model: response.model,
                  usage: response.usage,
                },
              ];
              const text = extractMessageText(response.message);
              if (text) {
                chunks.push({ type: "text_delta", delta: text, index: 0 });
              }
              for (const [index, tc] of (response.message.toolCalls ?? []).entries()) {
                chunks.push({ type: "tool_call_start", index, id: tc.id, name: tc.name });
                chunks.push({
                  type: "tool_call_delta",
                  index,
                  id: tc.id,
                  argumentsDelta: tc.argumentsJson,
                });
                chunks.push({ type: "tool_call_end", index, id: tc.id });
              }
              chunks.push({
                type: "message_end",
                finishReason: response.finishReason,
                usage: response.usage,
              });
              return Stream.fromIterable(chunks);
            }),
          ),
        ),
      listModels: listModelsEffect,
      recordExecutionTruth: Effect.fn("SubjectAgentRouterPort.recordExecutionTruth")(
        () => Effect.void,
      ),
    }),
  );
}
