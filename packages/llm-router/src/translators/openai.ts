import {
  ProtocolTranslationError,
  extractMessageText,
  normalizeContentParts,
  type CanonicalChatRequest,
  type CanonicalChatResponse,
  type CanonicalContentPart,
  type CanonicalEmbeddingRequest,
  type CanonicalEmbeddingResponse,
  type CanonicalFinishReason,
  type CanonicalMessage,
  type CanonicalResponseFormat,
  type CanonicalResponsesRequest,
  type CanonicalResponsesResponse,
  type CanonicalRole,
  type CanonicalStreamChunk,
  type CanonicalToolCall,
  type CanonicalToolChoice,
  type CanonicalToolDef,
  type CanonicalUsage,
} from "../types.ts";
import {
  asRecord,
  createSseDecoder,
  formatSseEvent,
  readBoolean,
  readNumber,
  readString,
  safeJsonParseRecord,
} from "./_sse.ts";

export interface OpenAiChatMessage {
  readonly role: "system" | "developer" | "user" | "assistant" | "tool";
  readonly content: string | ReadonlyArray<Record<string, unknown>> | null;
  readonly name?: string | undefined;
  readonly tool_call_id?: string | undefined;
  readonly tool_calls?:
    | ReadonlyArray<{
        readonly id: string;
        readonly type: "function";
        readonly function: { readonly name: string; readonly arguments: string };
      }>
    | undefined;
  readonly reasoning_content?: string | undefined;
}

export interface OpenAiChatRequest {
  readonly model: string;
  readonly messages: ReadonlyArray<OpenAiChatMessage>;
  readonly tools?:
    | ReadonlyArray<{
        readonly type: "function";
        readonly function: {
          readonly name: string;
          readonly description?: string | undefined;
          readonly parameters: Readonly<Record<string, unknown>>;
          readonly strict?: boolean | undefined;
        };
      }>
    | undefined;
  readonly tool_choice?:
    | "auto"
    | "none"
    | "required"
    | { readonly type: "function"; readonly function: { readonly name: string } }
    | undefined;
  readonly temperature?: number | undefined;
  readonly top_p?: number | undefined;
  readonly max_completion_tokens?: number | undefined;
  readonly stop?: ReadonlyArray<string> | undefined;
  readonly stream?: boolean | undefined;
  readonly stream_options?: { readonly include_usage: boolean } | undefined;
  readonly seed?: number | undefined;
  readonly reasoning_effort?: "low" | "medium" | "high" | "xhigh" | undefined;
  readonly response_format?: Record<string, unknown> | undefined;
  readonly user?: string | undefined;
  readonly metadata?: Readonly<Record<string, string>> | undefined;
}

export interface OpenAiChatResponse {
  readonly id: string;
  readonly object: "chat.completion";
  readonly model: string;
  readonly choices: ReadonlyArray<{
    readonly index: number;
    readonly message: {
      readonly role: "assistant";
      readonly content: string | null;
      readonly reasoning_content?: string | undefined;
      readonly tool_calls?:
        | ReadonlyArray<{
            readonly id: string;
            readonly type: "function";
            readonly function: { readonly name: string; readonly arguments: string };
          }>
        | undefined;
    };
    readonly finish_reason: string | null;
  }>;
  readonly usage?:
    | {
        readonly prompt_tokens: number;
        readonly completion_tokens: number;
        readonly total_tokens?: number | undefined;
        readonly prompt_tokens_details?:
          | { readonly cached_tokens?: number | undefined }
          | undefined;
        readonly completion_tokens_details?:
          | { readonly reasoning_tokens?: number | undefined }
          | undefined;
      }
    | undefined;
}

export interface OpenAiResponsesRequest {
  readonly model: string;
  readonly input: string | ReadonlyArray<Record<string, unknown>>;
  readonly instructions?: string | undefined;
  readonly tools?: ReadonlyArray<Record<string, unknown>> | undefined;
  readonly tool_choice?: unknown;
  readonly temperature?: number | undefined;
  readonly top_p?: number | undefined;
  readonly max_output_tokens?: number | undefined;
  readonly stream?: boolean | undefined;
  readonly previous_response_id?: string | undefined;
  readonly store?: boolean | undefined;
  readonly reasoning?: Record<string, unknown> | undefined;
  readonly text?: { readonly format: Record<string, unknown> } | undefined;
  readonly metadata?: Readonly<Record<string, string>> | undefined;
}

export interface OpenAiResponsesResponse {
  readonly id: string;
  readonly object: "response";
  readonly model: string;
  readonly status: "completed" | "incomplete" | "failed" | "in_progress";
  readonly output_text?: string | undefined;
  readonly output: ReadonlyArray<Record<string, unknown>>;
  readonly usage?:
    | {
        readonly input_tokens: number;
        readonly output_tokens: number;
        readonly total_tokens?: number | undefined;
        readonly input_tokens_details?: { readonly cached_tokens?: number | undefined } | undefined;
        readonly output_tokens_details?:
          | { readonly reasoning_tokens?: number | undefined }
          | undefined;
      }
    | undefined;
}

export interface OpenAiEmbeddingRequest {
  readonly model: string;
  readonly input: string | ReadonlyArray<string>;
  readonly dimensions?: number | undefined;
  readonly encoding_format?: "float" | "base64" | undefined;
  readonly user?: string | undefined;
}

export interface OpenAiEmbeddingResponse {
  readonly object: "list";
  readonly model: string;
  readonly data: ReadonlyArray<{
    readonly object: "embedding";
    readonly index: number;
    readonly embedding: ReadonlyArray<number> | string;
  }>;
  readonly usage: {
    readonly prompt_tokens: number;
    readonly total_tokens: number;
  };
}

function mapFinishReasonToCanonical(reason: string | undefined): CanonicalFinishReason {
  switch (reason) {
    case "stop":
      return "stop";
    case "length":
      return "length";
    case "tool_calls":
    case "function_call":
      return "tool_calls";
    case "content_filter":
      return "content_filter";
    default:
      return "unknown";
  }
}

function mapCanonicalFinishReasonToOpenAi(reason: CanonicalFinishReason): string {
  switch (reason) {
    case "stop":
      return "stop";
    case "length":
      return "length";
    case "tool_calls":
      return "tool_calls";
    case "content_filter":
      return "content_filter";
    default:
      return "stop";
  }
}

function encodeToolChoice(
  choice: CanonicalToolChoice | undefined,
): OpenAiChatRequest["tool_choice"] {
  if (choice === undefined) return undefined;
  if (typeof choice === "string") return choice;
  return { type: "function", function: { name: choice.name } };
}

function decodeToolChoice(raw: unknown): CanonicalToolChoice | undefined {
  if (raw === "auto" || raw === "none" || raw === "required") return raw;
  const obj = asRecord(raw);
  if (!obj) return undefined;
  if (obj.type === "function") {
    const fn = asRecord(obj.function);
    const name = fn ? readString(fn, "name") : undefined;
    if (name) return { type: "tool", name };
  }
  const directName = readString(obj, "name");
  if (obj.type === "function" && directName) {
    return { type: "tool", name: directName };
  }
  return undefined;
}

function encodeResponseFormat(
  format: CanonicalResponseFormat | undefined,
): Record<string, unknown> | undefined {
  if (!format) return undefined;
  if (format.type === "text") return { type: "text" };
  if (format.type === "json_object") return { type: "json_object" };
  return {
    type: "json_schema",
    json_schema: {
      name: format.name,
      schema: format.schema,
      ...(format.strict !== undefined ? { strict: format.strict } : {}),
    },
  };
}

function decodeResponseFormat(raw: unknown): CanonicalResponseFormat | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  if (obj.type === "text") return { type: "text" };
  if (obj.type === "json_object") return { type: "json_object" };
  if (obj.type === "json_schema") {
    const js = asRecord(obj.json_schema) ?? obj;
    const name = readString(js, "name") ?? "output";
    const schema = asRecord(js.schema) ?? {};
    const strict = readBoolean(js, "strict");
    return {
      type: "json_schema",
      name,
      schema,
      ...(strict !== undefined ? { strict } : {}),
    };
  }
  return undefined;
}

function encodeOpenAiContent(
  content: string | ReadonlyArray<CanonicalContentPart>,
): string | ReadonlyArray<Record<string, unknown>> {
  if (typeof content === "string") return content;
  const parts = normalizeContentParts(content);
  const hasNonText = parts.some((part) => part.type === "image");
  if (!hasNonText) {
    return parts
      .filter(
        (part): part is Extract<CanonicalContentPart, { readonly type: "text" }> =>
          part.type === "text",
      )
      .map((part) => part.text)
      .join("\n");
  }
  const encoded: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      encoded.push({ type: "text", text: part.text });
    } else if (part.type === "image") {
      const imageUrl =
        part.url ??
        (part.data !== undefined ? `data:${part.mimeType};base64,${part.data}` : undefined);
      if (imageUrl !== undefined) {
        encoded.push({
          type: "image_url",
          image_url: {
            url: imageUrl,
            ...(part.detail !== undefined ? { detail: part.detail } : {}),
          },
        });
      }
    }
  }
  return encoded;
}

function decodeOpenAiContent(raw: unknown): {
  readonly content: string | ReadonlyArray<CanonicalContentPart>;
  readonly thinking: string | undefined;
} {
  if (typeof raw === "string") {
    return { content: raw, thinking: undefined };
  }
  if (!Array.isArray(raw)) {
    return { content: "", thinking: undefined };
  }
  const parts: CanonicalContentPart[] = [];
  const thinkingSegments: string[] = [];
  for (const item of raw) {
    const obj = asRecord(item);
    if (!obj) continue;
    const type = readString(obj, "type");
    if (type === "text" || type === "input_text" || type === "output_text") {
      const text = readString(obj, "text") ?? "";
      parts.push({ type: "text", text });
    } else if (type === "thinking" || type === "reasoning") {
      const thinking = readString(obj, "thinking") ?? readString(obj, "text") ?? "";
      if (thinking) {
        thinkingSegments.push(thinking);
        parts.push({ type: "thinking", thinking });
      }
    } else if (type === "image_url" || type === "input_image") {
      const imageObj = asRecord(obj.image_url);
      const url = imageObj ? readString(imageObj, "url") : readString(obj, "image_url");
      const detailRaw = imageObj ? readString(imageObj, "detail") : readString(obj, "detail");
      const detail =
        detailRaw === "auto" || detailRaw === "low" || detailRaw === "high" ? detailRaw : undefined;
      if (url) {
        if (url.startsWith("data:")) {
          const commaIdx = url.indexOf(",");
          const meta = commaIdx === -1 ? "" : url.slice(5, commaIdx);
          const mimeType = meta.split(";")[0] || "image/png";
          const data = commaIdx === -1 ? "" : url.slice(commaIdx + 1);
          parts.push({ type: "image", mimeType, data, ...(detail ? { detail } : {}) });
        } else {
          parts.push({ type: "image", mimeType: "image/png", url, ...(detail ? { detail } : {}) });
        }
      }
    }
  }
  const thinking = thinkingSegments.length > 0 ? thinkingSegments.join("\n") : undefined;
  if (parts.length === 1 && parts[0]?.type === "text") {
    return { content: parts[0].text, thinking };
  }
  return { content: parts, thinking };
}

function decodeOpenAiUsage(raw: unknown): CanonicalUsage {
  const obj = asRecord(raw);
  if (!obj) {
    return { inputTokens: 0, outputTokens: 0 };
  }
  const inputTokens = readNumber(obj, "prompt_tokens") ?? readNumber(obj, "input_tokens") ?? 0;
  const outputTokens =
    readNumber(obj, "completion_tokens") ?? readNumber(obj, "output_tokens") ?? 0;
  const totalTokens = readNumber(obj, "total_tokens");
  const promptDetails = asRecord(obj.prompt_tokens_details) ?? asRecord(obj.input_tokens_details);
  const completionDetails =
    asRecord(obj.completion_tokens_details) ?? asRecord(obj.output_tokens_details);
  const cachedInputTokens = promptDetails ? readNumber(promptDetails, "cached_tokens") : undefined;
  const reasoningTokens = completionDetails
    ? readNumber(completionDetails, "reasoning_tokens")
    : undefined;

  return {
    inputTokens,
    outputTokens,
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

function decodeToolCallsFromOpenAi(raw: unknown): ReadonlyArray<CanonicalToolCall> {
  if (!Array.isArray(raw)) return [];
  const calls: CanonicalToolCall[] = [];
  for (const item of raw) {
    const obj = asRecord(item);
    if (!obj) continue;
    const fn = asRecord(obj.function);
    const id = readString(obj, "id") ?? `call_${calls.length}`;
    const name = (fn ? readString(fn, "name") : undefined) ?? readString(obj, "name") ?? "";
    const args =
      (fn ? readString(fn, "arguments") : undefined) ?? readString(obj, "arguments") ?? "{}";
    if (name) {
      calls.push({ id, name, argumentsJson: args });
    }
  }
  return calls;
}

export function toOpenAiChatRequest(req: CanonicalChatRequest): OpenAiChatRequest {
  const messages: OpenAiChatMessage[] = [];

  if (req.system !== undefined) {
    const systemText =
      typeof req.system === "string"
        ? req.system
        : req.system
            .filter(
              (part): part is Extract<CanonicalContentPart, { readonly type: "text" }> =>
                part.type === "text",
            )
            .map((part) => part.text)
            .join("\n");
    if (systemText.length > 0) {
      messages.push({ role: "system", content: systemText });
    }
  }

  for (const msg of req.messages) {
    if (msg.role === "assistant") {
      const parts = normalizeContentParts(msg.content);
      const toolCallParts = parts.filter(
        (part): part is Extract<CanonicalContentPart, { readonly type: "tool_call" }> =>
          part.type === "tool_call",
      );
      const thinkingParts = parts.filter(
        (part): part is Extract<CanonicalContentPart, { readonly type: "thinking" }> =>
          part.type === "thinking",
      );
      const combinedToolCalls = [
        ...(msg.toolCalls ?? []),
        ...toolCallParts.map((part) => ({
          id: part.id,
          name: part.name,
          argumentsJson: part.argumentsJson,
        })),
      ];
      const textOnlyParts = parts.filter((part) => part.type === "text");
      const textContent = textOnlyParts.map((part) => part.text).join("\n");
      const reasoning =
        msg.thinking ??
        (thinkingParts.length > 0
          ? thinkingParts.map((part) => part.thinking).join("\n")
          : undefined);

      messages.push({
        role: "assistant",
        content: textContent.length > 0 ? textContent : combinedToolCalls.length > 0 ? null : "",
        ...(msg.name !== undefined ? { name: msg.name } : {}),
        ...(combinedToolCalls.length > 0
          ? {
              tool_calls: combinedToolCalls.map((call) => ({
                id: call.id,
                type: "function" as const,
                function: { name: call.name, arguments: call.argumentsJson },
              })),
            }
          : {}),
        ...(reasoning !== undefined ? { reasoning_content: reasoning } : {}),
      });
      continue;
    }

    if (msg.role === "tool") {
      const parts = normalizeContentParts(msg.content);
      const toolResults = parts.filter(
        (part): part is Extract<CanonicalContentPart, { readonly type: "tool_result" }> =>
          part.type === "tool_result",
      );
      if (toolResults.length > 0) {
        for (const result of toolResults) {
          messages.push({
            role: "tool",
            tool_call_id: result.toolCallId,
            content: result.content,
            ...(result.name !== undefined ? { name: result.name } : {}),
          });
        }
      } else {
        messages.push({
          role: "tool",
          content: extractMessageText(msg),
          ...(msg.toolCallId !== undefined ? { tool_call_id: msg.toolCallId } : {}),
          ...(msg.name !== undefined ? { name: msg.name } : {}),
        });
      }
      continue;
    }

    messages.push({
      role: msg.role,
      content: encodeOpenAiContent(msg.content),
      ...(msg.name !== undefined ? { name: msg.name } : {}),
    });
  }

  const tools = req.tools?.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      ...(tool.description !== undefined ? { description: tool.description } : {}),
      parameters: tool.inputSchema,
      ...(tool.strict !== undefined ? { strict: tool.strict } : {}),
    },
  }));
  const toolChoice = encodeToolChoice(req.toolChoice);
  const responseFormat = encodeResponseFormat(req.responseFormat);

  return {
    model: req.model,
    messages,
    ...(tools !== undefined && tools.length > 0 ? { tools } : {}),
    ...(toolChoice !== undefined ? { tool_choice: toolChoice } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.topP !== undefined ? { top_p: req.topP } : {}),
    ...(req.maxTokens !== undefined ? { max_completion_tokens: req.maxTokens } : {}),
    ...(req.stopSequences !== undefined ? { stop: req.stopSequences } : {}),
    ...(req.stream !== undefined ? { stream: req.stream } : {}),
    ...(req.stream === true ? { stream_options: { include_usage: true } } : {}),
    ...(req.seed !== undefined ? { seed: req.seed } : {}),
    ...(req.thinking?.enabled && req.thinking.effort !== undefined
      ? { reasoning_effort: req.thinking.effort }
      : {}),
    ...(responseFormat !== undefined ? { response_format: responseFormat } : {}),
    ...(req.user !== undefined ? { user: req.user } : {}),
    ...(req.metadata !== undefined ? { metadata: req.metadata } : {}),
  };
}

export function fromOpenAiChatRequest(payload: unknown): CanonicalChatRequest {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "openai-chat",
      direction: "decode",
      message: "Expected object payload for OpenAI Chat request",
    });
  }
  const model = readString(obj, "model");
  if (!model || !Array.isArray(obj.messages)) {
    throw new ProtocolTranslationError({
      protocol: "openai-chat",
      direction: "decode",
      message: "OpenAI Chat request requires model and messages array",
    });
  }

  const messages: CanonicalMessage[] = [];
  const systemParts: string[] = [];

  for (const rawMsg of obj.messages) {
    const msgObj = asRecord(rawMsg);
    if (!msgObj) continue;
    const roleRaw = readString(msgObj, "role") ?? "user";
    const role: CanonicalRole =
      roleRaw === "system" ||
      roleRaw === "developer" ||
      roleRaw === "user" ||
      roleRaw === "assistant" ||
      roleRaw === "tool"
        ? roleRaw
        : "user";
    const decoded = decodeOpenAiContent(msgObj.content);
    const toolCalls = decodeToolCallsFromOpenAi(msgObj.tool_calls);
    const reasoning = readString(msgObj, "reasoning_content") ?? decoded.thinking;
    const toolCallId = readString(msgObj, "tool_call_id");
    const name = readString(msgObj, "name");

    if (role === "system" && messages.length === 0 && typeof decoded.content === "string") {
      systemParts.push(decoded.content);
      continue;
    }

    messages.push({
      role,
      content: decoded.content,
      ...(name !== undefined ? { name } : {}),
      ...(toolCallId !== undefined ? { toolCallId } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(reasoning !== undefined ? { thinking: reasoning } : {}),
    });
  }

  const tools: CanonicalToolDef[] = [];
  if (Array.isArray(obj.tools)) {
    for (const rawTool of obj.tools) {
      const toolObj = asRecord(rawTool);
      if (!toolObj) continue;
      const fn = asRecord(toolObj.function) ?? toolObj;
      const name = readString(fn, "name");
      if (!name) continue;
      const description = readString(fn, "description");
      const strict = readBoolean(fn, "strict");
      tools.push({
        name,
        ...(description !== undefined ? { description } : {}),
        inputSchema: asRecord(fn.parameters) ?? { type: "object", properties: {} },
        ...(strict !== undefined ? { strict } : {}),
      });
    }
  }

  const stopRaw = obj.stop;
  const stopSequences =
    typeof stopRaw === "string"
      ? [stopRaw]
      : Array.isArray(stopRaw)
        ? stopRaw.filter((item): item is string => typeof item === "string")
        : undefined;

  const reasoningEffortRaw = readString(obj, "reasoning_effort");
  const reasoningEffort =
    reasoningEffortRaw === "low" ||
    reasoningEffortRaw === "medium" ||
    reasoningEffortRaw === "high" ||
    reasoningEffortRaw === "xhigh"
      ? reasoningEffortRaw
      : undefined;

  const maxTokens = readNumber(obj, "max_completion_tokens") ?? readNumber(obj, "max_tokens");
  const temperature = readNumber(obj, "temperature");
  const topP = readNumber(obj, "top_p");
  const stream = readBoolean(obj, "stream");
  const seed = readNumber(obj, "seed");
  const user = readString(obj, "user");
  const toolChoice = decodeToolChoice(obj.tool_choice);
  const responseFormat = decodeResponseFormat(obj.response_format);
  const metadataObj = asRecord(obj.metadata);
  const metadata = metadataObj
    ? Object.fromEntries(
        Object.entries(metadataObj).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : undefined;

  return {
    model,
    messages,
    ...(systemParts.length > 0 ? { system: systemParts.join("\n") } : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(toolChoice !== undefined ? { toolChoice } : {}),
    ...(temperature !== undefined ? { temperature } : {}),
    ...(topP !== undefined ? { topP } : {}),
    ...(maxTokens !== undefined ? { maxTokens } : {}),
    ...(stopSequences !== undefined ? { stopSequences } : {}),
    ...(stream !== undefined ? { stream } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(reasoningEffort !== undefined
      ? { thinking: { enabled: true, effort: reasoningEffort } }
      : {}),
    ...(responseFormat !== undefined ? { responseFormat } : {}),
    ...(user !== undefined ? { user } : {}),
    ...(metadata !== undefined ? { metadata } : {}),
  };
}

export function fromOpenAiChatResponse(payload: unknown): CanonicalChatResponse {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "openai-chat",
      direction: "decode",
      message: "Expected object payload for OpenAI Chat response",
    });
  }
  const choices = Array.isArray(obj.choices) ? obj.choices : [];
  const firstChoice = asRecord(choices[0]);
  if (!firstChoice) {
    throw new ProtocolTranslationError({
      protocol: "openai-chat",
      direction: "decode",
      message: "OpenAI Chat response missing choices[0]",
    });
  }
  const msgObj = asRecord(firstChoice.message) ?? {};
  const decoded = decodeOpenAiContent(msgObj.content);
  const thinking =
    readString(msgObj, "reasoning_content") ?? readString(msgObj, "reasoning") ?? decoded.thinking;
  const toolCalls = decodeToolCallsFromOpenAi(msgObj.tool_calls);

  return {
    id: readString(obj, "id") ?? "chatcmpl_unknown",
    model: readString(obj, "model") ?? "unknown",
    message: {
      role: "assistant",
      content: decoded.content,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(thinking !== undefined ? { thinking } : {}),
    },
    finishReason: mapFinishReasonToCanonical(readString(firstChoice, "finish_reason")),
    usage: decodeOpenAiUsage(obj.usage),
  };
}

export function toOpenAiChatResponse(res: CanonicalChatResponse): OpenAiChatResponse {
  const text = extractMessageText(res.message);
  const toolCalls = res.message.toolCalls?.map((call) => ({
    id: call.id,
    type: "function" as const,
    function: { name: call.name, arguments: call.argumentsJson },
  }));

  return {
    id: res.id,
    object: "chat.completion",
    model: res.model,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: text.length > 0 ? text : toolCalls && toolCalls.length > 0 ? null : "",
          ...(res.message.thinking !== undefined
            ? { reasoning_content: res.message.thinking }
            : {}),
          ...(toolCalls !== undefined && toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
        finish_reason: mapCanonicalFinishReasonToOpenAi(res.finishReason),
      },
    ],
    usage: {
      prompt_tokens: res.usage.inputTokens,
      completion_tokens: res.usage.outputTokens,
      total_tokens: res.usage.totalTokens ?? res.usage.inputTokens + res.usage.outputTokens,
      ...(res.usage.cachedInputTokens !== undefined
        ? { prompt_tokens_details: { cached_tokens: res.usage.cachedInputTokens } }
        : {}),
      ...(res.usage.reasoningTokens !== undefined
        ? { completion_tokens_details: { reasoning_tokens: res.usage.reasoningTokens } }
        : {}),
    },
  };
}

export interface OpenAiChatSseDecoder {
  readonly push: (chunk: string) => ReadonlyArray<CanonicalStreamChunk>;
  readonly flush: () => ReadonlyArray<CanonicalStreamChunk>;
}

export function createOpenAiChatSseDecoder(): OpenAiChatSseDecoder {
  const sse = createSseDecoder();
  let started = false;
  const startedToolIndices = new Map<number, string>();

  const decodeEvents = (
    events: ReturnType<typeof sse.push>,
  ): ReadonlyArray<CanonicalStreamChunk> => {
    const out: CanonicalStreamChunk[] = [];
    for (const event of events) {
      const payload = event.data.trim();
      if (!payload) continue;
      if (payload === "[DONE]") {
        for (const [index, id] of startedToolIndices.entries()) {
          out.push({ type: "tool_call_end", index, id });
        }
        startedToolIndices.clear();
        continue;
      }
      const parsed = safeJsonParseRecord(payload);
      if (!parsed) continue;

      const errorObj = asRecord(parsed.error);
      if (errorObj) {
        const errorCode = readString(errorObj, "code");
        out.push({
          type: "error",
          message: readString(errorObj, "message") ?? "OpenAI stream error",
          ...(errorCode !== undefined ? { code: errorCode } : {}),
        });
        continue;
      }

      const id = readString(parsed, "id") ?? "chatcmpl_stream";
      const model = readString(parsed, "model") ?? "unknown";
      if (!started) {
        started = true;
        out.push({ type: "message_start", id, model });
      }

      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const firstChoice = asRecord(choices[0]);
      if (firstChoice) {
        const delta = asRecord(firstChoice.delta);
        if (delta) {
          const reasoningDelta =
            readString(delta, "reasoning_content") ?? readString(delta, "reasoning");
          if (reasoningDelta !== undefined && reasoningDelta.length > 0) {
            out.push({ type: "thinking_delta", delta: reasoningDelta });
          }
          const textDelta = readString(delta, "content");
          if (textDelta !== undefined && textDelta.length > 0) {
            out.push({ type: "text_delta", delta: textDelta });
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const rawTc of delta.tool_calls) {
              const tc = asRecord(rawTc);
              if (!tc) continue;
              const index = readNumber(tc, "index") ?? 0;
              const fn = asRecord(tc.function);
              const callId = readString(tc, "id");
              const callName = fn ? readString(fn, "name") : undefined;
              const argsDelta = fn ? readString(fn, "arguments") : undefined;

              if (callId && callName && !startedToolIndices.has(index)) {
                startedToolIndices.set(index, callId);
                out.push({ type: "tool_call_start", index, id: callId, name: callName });
              }
              if (argsDelta !== undefined && argsDelta.length > 0) {
                const knownId = callId ?? startedToolIndices.get(index);
                out.push({
                  type: "tool_call_delta",
                  index,
                  ...(knownId !== undefined ? { id: knownId } : {}),
                  argumentsDelta: argsDelta,
                });
              }
            }
          }
        }

        const finishReason = readString(firstChoice, "finish_reason");
        if (finishReason !== undefined) {
          for (const [index, toolId] of startedToolIndices.entries()) {
            out.push({ type: "tool_call_end", index, id: toolId });
          }
          startedToolIndices.clear();
          const usage = parsed.usage !== undefined ? decodeOpenAiUsage(parsed.usage) : undefined;
          out.push({
            type: "message_end",
            finishReason: mapFinishReasonToCanonical(finishReason),
            ...(usage !== undefined ? { usage } : {}),
          });
        }
      }

      if (parsed.usage !== undefined && !firstChoice?.finish_reason) {
        out.push({ type: "usage", usage: decodeOpenAiUsage(parsed.usage) });
      }
    }
    return out;
  };

  return {
    push(chunk) {
      return decodeEvents(sse.push(chunk));
    },
    flush() {
      return decodeEvents(sse.flush());
    },
  };
}

export function encodeOpenAiChatSseChunk(
  chunk: CanonicalStreamChunk,
  ctx?: { readonly id?: string; readonly model?: string },
): ReadonlyArray<string> {
  const id = ctx?.id ?? "chatcmpl_router";
  const model = ctx?.model ?? "router";

  switch (chunk.type) {
    case "message_start":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id: chunk.id,
            object: "chat.completion.chunk",
            model: chunk.model,
            choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
          }),
        }),
      ];
    case "text_delta":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id,
            object: "chat.completion.chunk",
            model,
            choices: [{ index: 0, delta: { content: chunk.delta }, finish_reason: null }],
          }),
        }),
      ];
    case "thinking_delta":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id,
            object: "chat.completion.chunk",
            model,
            choices: [{ index: 0, delta: { reasoning_content: chunk.delta }, finish_reason: null }],
          }),
        }),
      ];
    case "tool_call_start":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id,
            object: "chat.completion.chunk",
            model,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: chunk.index,
                      id: chunk.id,
                      type: "function",
                      function: { name: chunk.name, arguments: "" },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          }),
        }),
      ];
    case "tool_call_delta":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id,
            object: "chat.completion.chunk",
            model,
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: chunk.index,
                      ...(chunk.id !== undefined ? { id: chunk.id } : {}),
                      function: { arguments: chunk.argumentsDelta },
                    },
                  ],
                },
                finish_reason: null,
              },
            ],
          }),
        }),
      ];
    case "tool_call_end":
      return [];
    case "usage":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id,
            object: "chat.completion.chunk",
            model,
            choices: [],
            usage: {
              prompt_tokens: chunk.usage.inputTokens,
              completion_tokens: chunk.usage.outputTokens,
              total_tokens:
                chunk.usage.totalTokens ?? chunk.usage.inputTokens + chunk.usage.outputTokens,
            },
          }),
        }),
      ];
    case "message_end":
      return [
        formatSseEvent({
          data: JSON.stringify({
            id,
            object: "chat.completion.chunk",
            model,
            choices: [
              {
                index: 0,
                delta: {},
                finish_reason: mapCanonicalFinishReasonToOpenAi(chunk.finishReason),
              },
            ],
            ...(chunk.usage !== undefined
              ? {
                  usage: {
                    prompt_tokens: chunk.usage.inputTokens,
                    completion_tokens: chunk.usage.outputTokens,
                    total_tokens:
                      chunk.usage.totalTokens ?? chunk.usage.inputTokens + chunk.usage.outputTokens,
                  },
                }
              : {}),
          }),
        }),
        formatSseEvent({ data: "[DONE]" }),
      ];
    case "error":
      return [
        formatSseEvent({
          data: JSON.stringify({
            error: {
              message: chunk.message,
              ...(chunk.code !== undefined ? { code: chunk.code } : {}),
            },
          }),
        }),
      ];
  }
}

export function toOpenAiResponsesRequest(req: CanonicalResponsesRequest): OpenAiResponsesRequest {
  let encodedInput: string | ReadonlyArray<Record<string, unknown>>;
  if (typeof req.input === "string") {
    encodedInput = req.input;
  } else {
    const items: Record<string, unknown>[] = [];
    for (const msg of req.input) {
      if (msg.role === "tool") {
        const parts = normalizeContentParts(msg.content);
        const toolResults = parts.filter(
          (part): part is Extract<CanonicalContentPart, { readonly type: "tool_result" }> =>
            part.type === "tool_result",
        );
        if (toolResults.length > 0) {
          for (const tr of toolResults) {
            items.push({
              type: "function_call_output",
              call_id: tr.toolCallId,
              output: tr.content,
            });
          }
        } else if (msg.toolCallId) {
          items.push({
            type: "function_call_output",
            call_id: msg.toolCallId,
            output: extractMessageText(msg),
          });
        }
        continue;
      }

      const text = extractMessageText(msg);
      if (text.length > 0 || !msg.toolCalls?.length) {
        items.push({
          type: "message",
          role: msg.role,
          content: encodeOpenAiContent(msg.content),
        });
      }
      if (msg.role === "assistant" && msg.toolCalls) {
        for (const call of msg.toolCalls) {
          items.push({
            type: "function_call",
            call_id: call.id,
            name: call.name,
            arguments: call.argumentsJson,
          });
        }
      }
    }
    encodedInput = items;
  }

  const tools = req.tools?.map((tool) => ({
    type: "function",
    name: tool.name,
    ...(tool.description !== undefined ? { description: tool.description } : {}),
    parameters: tool.inputSchema,
    ...(tool.strict !== undefined ? { strict: tool.strict } : {}),
  }));

  const textFormat = req.textFormat ? encodeResponseFormat(req.textFormat) : undefined;
  const toolChoice =
    typeof req.toolChoice === "object"
      ? { type: "function", name: req.toolChoice.name }
      : req.toolChoice;

  return {
    model: req.model,
    input: encodedInput,
    ...(req.instructions !== undefined ? { instructions: req.instructions } : {}),
    ...(tools !== undefined && tools.length > 0 ? { tools } : {}),
    ...(toolChoice !== undefined ? { tool_choice: toolChoice } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.topP !== undefined ? { top_p: req.topP } : {}),
    ...(req.maxOutputTokens !== undefined ? { max_output_tokens: req.maxOutputTokens } : {}),
    ...(req.stream !== undefined ? { stream: req.stream } : {}),
    ...(req.previousResponseId !== undefined
      ? { previous_response_id: req.previousResponseId }
      : {}),
    ...(req.store !== undefined ? { store: req.store } : {}),
    ...(req.reasoning !== undefined ? { reasoning: req.reasoning } : {}),
    ...(textFormat !== undefined ? { text: { format: textFormat } } : {}),
    ...(req.metadata !== undefined ? { metadata: req.metadata } : {}),
  };
}

export function fromOpenAiResponsesRequest(payload: unknown): CanonicalResponsesRequest {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "openai-responses",
      direction: "decode",
      message: "Expected object payload for OpenAI Responses request",
    });
  }
  const model = readString(obj, "model");
  if (!model || obj.input === undefined) {
    throw new ProtocolTranslationError({
      protocol: "openai-responses",
      direction: "decode",
      message: "OpenAI Responses request requires model and input",
    });
  }

  let input: string | CanonicalMessage[];
  if (typeof obj.input === "string") {
    input = obj.input;
  } else if (Array.isArray(obj.input)) {
    const messages: CanonicalMessage[] = [];
    for (const rawItem of obj.input) {
      const item = asRecord(rawItem);
      if (!item) continue;
      const type = readString(item, "type");
      if (type === "function_call") {
        messages.push({
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: readString(item, "call_id") ?? readString(item, "id") ?? "call_0",
              name: readString(item, "name") ?? "",
              argumentsJson: readString(item, "arguments") ?? "{}",
            },
          ],
        });
      } else if (type === "function_call_output") {
        messages.push({
          role: "tool",
          toolCallId: readString(item, "call_id") ?? "",
          content: readString(item, "output") ?? "",
        });
      } else {
        const roleRaw = readString(item, "role") ?? "user";
        const role: CanonicalRole =
          roleRaw === "system" ||
          roleRaw === "developer" ||
          roleRaw === "user" ||
          roleRaw === "assistant"
            ? roleRaw
            : "user";
        const decoded = decodeOpenAiContent(item.content);
        messages.push({ role, content: decoded.content });
      }
    }
    input = messages;
  } else {
    input = "";
  }

  const tools: CanonicalToolDef[] = [];
  if (Array.isArray(obj.tools)) {
    for (const rawTool of obj.tools) {
      const toolObj = asRecord(rawTool);
      if (!toolObj) continue;
      const name = readString(toolObj, "name");
      if (!name) continue;
      const description = readString(toolObj, "description");
      const strict = readBoolean(toolObj, "strict");
      tools.push({
        name,
        ...(description !== undefined ? { description } : {}),
        inputSchema: asRecord(toolObj.parameters) ?? { type: "object", properties: {} },
        ...(strict !== undefined ? { strict } : {}),
      });
    }
  }

  const textObj = asRecord(obj.text);
  const textFormat = textObj ? decodeResponseFormat(textObj.format) : undefined;
  const reasoningObj = asRecord(obj.reasoning);
  const effortRaw = reasoningObj ? readString(reasoningObj, "effort") : undefined;
  const summaryRaw = reasoningObj ? readString(reasoningObj, "summary") : undefined;

  return {
    model,
    input,
    ...(readString(obj, "instructions") !== undefined
      ? { instructions: readString(obj, "instructions") }
      : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(decodeToolChoice(obj.tool_choice) !== undefined
      ? { toolChoice: decodeToolChoice(obj.tool_choice) }
      : {}),
    ...(readNumber(obj, "temperature") !== undefined
      ? { temperature: readNumber(obj, "temperature") }
      : {}),
    ...(readNumber(obj, "top_p") !== undefined ? { topP: readNumber(obj, "top_p") } : {}),
    ...(readNumber(obj, "max_output_tokens") !== undefined
      ? { maxOutputTokens: readNumber(obj, "max_output_tokens") }
      : {}),
    ...(readBoolean(obj, "stream") !== undefined ? { stream: readBoolean(obj, "stream") } : {}),
    ...(readString(obj, "previous_response_id") !== undefined
      ? { previousResponseId: readString(obj, "previous_response_id") }
      : {}),
    ...(readBoolean(obj, "store") !== undefined ? { store: readBoolean(obj, "store") } : {}),
    ...(reasoningObj
      ? {
          reasoning: {
            ...(effortRaw === "low" ||
            effortRaw === "medium" ||
            effortRaw === "high" ||
            effortRaw === "xhigh"
              ? { effort: effortRaw }
              : {}),
            ...(summaryRaw === "auto" || summaryRaw === "concise" || summaryRaw === "detailed"
              ? { summary: summaryRaw }
              : {}),
          },
        }
      : {}),
    ...(textFormat !== undefined ? { textFormat } : {}),
  };
}

export function fromOpenAiResponsesResponse(payload: unknown): CanonicalResponsesResponse {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "openai-responses",
      direction: "decode",
      message: "Expected object payload for OpenAI Responses response",
    });
  }
  const outputItems = Array.isArray(obj.output) ? obj.output : [];
  const outputMessages: CanonicalMessage[] = [];
  const toolCalls: CanonicalToolCall[] = [];
  const textSegments: string[] = [];
  const thinkingSegments: string[] = [];

  for (const rawItem of outputItems) {
    const item = asRecord(rawItem);
    if (!item) continue;
    const type = readString(item, "type");
    if (type === "message") {
      const decoded = decodeOpenAiContent(item.content);
      const msgText =
        typeof decoded.content === "string"
          ? decoded.content
          : decoded.content
              .filter(
                (p): p is Extract<CanonicalContentPart, { readonly type: "text" }> =>
                  p.type === "text",
              )
              .map((p) => p.text)
              .join("\n");
      if (msgText) textSegments.push(msgText);
      outputMessages.push({ role: "assistant", content: decoded.content });
    } else if (type === "function_call") {
      const call: CanonicalToolCall = {
        id: readString(item, "call_id") ?? readString(item, "id") ?? `call_${toolCalls.length}`,
        name: readString(item, "name") ?? "",
        argumentsJson: readString(item, "arguments") ?? "{}",
      };
      toolCalls.push(call);
    } else if (type === "reasoning") {
      if (Array.isArray(item.summary)) {
        for (const s of item.summary) {
          const sObj = asRecord(s);
          const sText = sObj ? readString(sObj, "text") : undefined;
          if (sText) thinkingSegments.push(sText);
        }
      }
    }
  }

  const outputText =
    readString(obj, "output_text") ?? (textSegments.length > 0 ? textSegments.join("\n") : "");
  const statusRaw = readString(obj, "status");
  const status =
    statusRaw === "completed" ||
    statusRaw === "incomplete" ||
    statusRaw === "failed" ||
    statusRaw === "in_progress"
      ? statusRaw
      : "completed";

  return {
    id: readString(obj, "id") ?? "resp_unknown",
    model: readString(obj, "model") ?? "unknown",
    status,
    outputText,
    outputMessages,
    toolCalls,
    ...(thinkingSegments.length > 0 ? { thinking: thinkingSegments.join("\n") } : {}),
    usage: decodeOpenAiUsage(obj.usage),
  };
}

export function toOpenAiResponsesResponse(
  res: CanonicalResponsesResponse,
): OpenAiResponsesResponse {
  const output: Record<string, unknown>[] = [];
  if (res.thinking) {
    output.push({
      type: "reasoning",
      summary: [{ type: "summary_text", text: res.thinking }],
    });
  }
  if (res.outputText.length > 0) {
    output.push({
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: res.outputText }],
    });
  }
  for (const call of res.toolCalls) {
    output.push({
      type: "function_call",
      call_id: call.id,
      name: call.name,
      arguments: call.argumentsJson,
    });
  }
  return {
    id: res.id,
    object: "response",
    model: res.model,
    status: res.status,
    output_text: res.outputText,
    output,
    usage: {
      input_tokens: res.usage.inputTokens,
      output_tokens: res.usage.outputTokens,
      total_tokens: res.usage.totalTokens ?? res.usage.inputTokens + res.usage.outputTokens,
      ...(res.usage.cachedInputTokens !== undefined
        ? { input_tokens_details: { cached_tokens: res.usage.cachedInputTokens } }
        : {}),
      ...(res.usage.reasoningTokens !== undefined
        ? { output_tokens_details: { reasoning_tokens: res.usage.reasoningTokens } }
        : {}),
    },
  };
}

export function createOpenAiResponsesSseDecoder(): OpenAiChatSseDecoder {
  const sse = createSseDecoder();
  const callIndexByItemId = new Map<string, number>();
  let nextCallIndex = 0;

  const decodeEvents = (
    events: ReturnType<typeof sse.push>,
  ): ReadonlyArray<CanonicalStreamChunk> => {
    const out: CanonicalStreamChunk[] = [];
    for (const event of events) {
      const payload = event.data.trim();
      if (!payload || payload === "[DONE]") continue;
      const parsed = safeJsonParseRecord(payload);
      if (!parsed) continue;
      const eventType = event.event ?? readString(parsed, "type") ?? "";

      if (eventType === "response.created") {
        const resp = asRecord(parsed.response);
        out.push({
          type: "message_start",
          id: (resp ? readString(resp, "id") : undefined) ?? "resp_stream",
          model: (resp ? readString(resp, "model") : undefined) ?? "unknown",
        });
      } else if (eventType === "response.output_text.delta") {
        const delta = readString(parsed, "delta");
        if (delta) out.push({ type: "text_delta", delta });
      } else if (
        eventType === "response.reasoning_summary_text.delta" ||
        eventType === "response.reasoning.delta"
      ) {
        const delta = readString(parsed, "delta");
        if (delta) out.push({ type: "thinking_delta", delta });
      } else if (eventType === "response.output_item.added") {
        const item = asRecord(parsed.item);
        if (item && readString(item, "type") === "function_call") {
          const itemId = readString(item, "id") ?? `item_${nextCallIndex}`;
          const callId = readString(item, "call_id") ?? itemId;
          const name = readString(item, "name") ?? "";
          const index = nextCallIndex;
          nextCallIndex += 1;
          callIndexByItemId.set(itemId, index);
          out.push({ type: "tool_call_start", index, id: callId, name });
        }
      } else if (eventType === "response.function_call_arguments.delta") {
        const itemId = readString(parsed, "item_id") ?? "";
        const delta = readString(parsed, "delta") ?? "";
        const index = callIndexByItemId.get(itemId) ?? 0;
        if (delta) out.push({ type: "tool_call_delta", index, argumentsDelta: delta });
      } else if (eventType === "response.function_call_arguments.done") {
        const itemId = readString(parsed, "item_id") ?? "";
        const index = callIndexByItemId.get(itemId) ?? 0;
        out.push({ type: "tool_call_end", index });
      } else if (eventType === "response.completed") {
        const resp = asRecord(parsed.response);
        const usage = resp?.usage !== undefined ? decodeOpenAiUsage(resp.usage) : undefined;
        out.push({
          type: "message_end",
          finishReason: callIndexByItemId.size > 0 ? "tool_calls" : "stop",
          ...(usage !== undefined ? { usage } : {}),
        });
      } else if (eventType === "error") {
        const err = asRecord(parsed.error) ?? parsed;
        const code = readString(err, "code");
        out.push({
          type: "error",
          message: readString(err, "message") ?? "Responses stream error",
          ...(code !== undefined ? { code } : {}),
        });
      }
    }
    return out;
  };

  return {
    push(chunk) {
      return decodeEvents(sse.push(chunk));
    },
    flush() {
      return decodeEvents(sse.flush());
    },
  };
}

export function toOpenAiEmbeddingRequest(req: CanonicalEmbeddingRequest): OpenAiEmbeddingRequest {
  return {
    model: req.model,
    input: req.input,
    ...(req.dimensions !== undefined ? { dimensions: req.dimensions } : {}),
    ...(req.encodingFormat !== undefined ? { encoding_format: req.encodingFormat } : {}),
    ...(req.user !== undefined ? { user: req.user } : {}),
  };
}

export function fromOpenAiEmbeddingRequest(payload: unknown): CanonicalEmbeddingRequest {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "openai-embeddings",
      direction: "decode",
      message: "Expected object payload for OpenAI Embeddings request",
    });
  }
  const model = readString(obj, "model");
  const rawInput = obj.input;
  const validInput =
    typeof rawInput === "string" ||
    (Array.isArray(rawInput) && rawInput.every((item) => typeof item === "string"));
  if (!model || !validInput) {
    throw new ProtocolTranslationError({
      protocol: "openai-embeddings",
      direction: "decode",
      message: "OpenAI Embeddings request requires model and string/string[] input",
    });
  }
  const encodingRaw = readString(obj, "encoding_format");
  const encodingFormat =
    encodingRaw === "float" || encodingRaw === "base64" ? encodingRaw : undefined;
  return {
    model,
    input: rawInput as string | ReadonlyArray<string>,
    ...(readNumber(obj, "dimensions") !== undefined
      ? { dimensions: readNumber(obj, "dimensions") }
      : {}),
    ...(encodingFormat !== undefined ? { encodingFormat } : {}),
    ...(readString(obj, "user") !== undefined ? { user: readString(obj, "user") } : {}),
  };
}

export function fromOpenAiEmbeddingResponse(payload: unknown): CanonicalEmbeddingResponse {
  const obj = asRecord(payload);
  if (!obj || !Array.isArray(obj.data)) {
    throw new ProtocolTranslationError({
      protocol: "openai-embeddings",
      direction: "decode",
      message: "Expected OpenAI Embeddings response object with data array",
    });
  }
  const embeddings: Array<{
    readonly index: number;
    readonly embedding: ReadonlyArray<number> | string;
  }> = [];
  for (let i = 0; i < obj.data.length; i += 1) {
    const item = asRecord(obj.data[i]);
    if (!item) continue;
    const index = readNumber(item, "index") ?? i;
    const emb = item.embedding;
    if (typeof emb === "string" || Array.isArray(emb)) {
      embeddings.push({ index, embedding: emb as ReadonlyArray<number> | string });
    }
  }
  const usageObj = asRecord(obj.usage) ?? {};
  const promptTokens = readNumber(usageObj, "prompt_tokens") ?? 0;
  const totalTokens = readNumber(usageObj, "total_tokens") ?? promptTokens;

  return {
    model: readString(obj, "model") ?? "unknown",
    embeddings,
    usage: { promptTokens, totalTokens },
  };
}

export function toOpenAiEmbeddingResponse(
  res: CanonicalEmbeddingResponse,
): OpenAiEmbeddingResponse {
  return {
    object: "list",
    model: res.model,
    data: res.embeddings.map((entry) => ({
      object: "embedding" as const,
      index: entry.index,
      embedding: entry.embedding,
    })),
    usage: {
      prompt_tokens: res.usage.promptTokens,
      total_tokens: res.usage.totalTokens,
    },
  };
}
