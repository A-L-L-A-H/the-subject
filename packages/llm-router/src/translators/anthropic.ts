import {
  ProtocolTranslationError,
  extractMessageText,
  normalizeContentParts,
  type CanonicalCacheControl,
  type CanonicalChatRequest,
  type CanonicalChatResponse,
  type CanonicalContentPart,
  type CanonicalFinishReason,
  type CanonicalMessage,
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

export interface AnthropicCacheControl {
  readonly type: "ephemeral";
  readonly ttl?: "5m" | "1h" | undefined;
}

export interface AnthropicSystemBlock {
  readonly type: "text";
  readonly text: string;
  readonly cache_control?: AnthropicCacheControl | undefined;
}

export interface AnthropicMessagesRequest {
  readonly model: string;
  readonly max_tokens: number;
  readonly system?: string | ReadonlyArray<AnthropicSystemBlock> | undefined;
  readonly messages: ReadonlyArray<{
    readonly role: "user" | "assistant";
    readonly content: string | ReadonlyArray<Record<string, unknown>>;
  }>;
  readonly tools?: ReadonlyArray<Record<string, unknown>> | undefined;
  readonly tool_choice?: Record<string, unknown> | undefined;
  readonly thinking?: { readonly type: "enabled"; readonly budget_tokens: number } | undefined;
  readonly temperature?: number | undefined;
  readonly top_p?: number | undefined;
  readonly top_k?: number | undefined;
  readonly stop_sequences?: ReadonlyArray<string> | undefined;
  readonly stream?: boolean | undefined;
  readonly metadata?: { readonly user_id?: string | undefined } | undefined;
}

export interface AnthropicMessagesResponse {
  readonly id: string;
  readonly type: "message";
  readonly role: "assistant";
  readonly model: string;
  readonly content: ReadonlyArray<Record<string, unknown>>;
  readonly stop_reason: string | null;
  readonly usage: {
    readonly input_tokens: number;
    readonly output_tokens: number;
    readonly cache_creation_input_tokens?: number | undefined;
    readonly cache_read_input_tokens?: number | undefined;
  };
}

function encodeCacheControl(
  cacheControl: CanonicalCacheControl | undefined,
): AnthropicCacheControl | undefined {
  if (!cacheControl) return undefined;
  return {
    type: "ephemeral",
    ...(cacheControl.ttl !== undefined ? { ttl: cacheControl.ttl } : {}),
  };
}

function decodeCacheControl(raw: unknown): CanonicalCacheControl | undefined {
  const obj = asRecord(raw);
  if (!obj || readString(obj, "type") !== "ephemeral") return undefined;
  const ttlRaw = readString(obj, "ttl");
  const ttl = ttlRaw === "5m" || ttlRaw === "1h" ? ttlRaw : undefined;
  return { type: "ephemeral", ...(ttl !== undefined ? { ttl } : {}) };
}

function mapStopReasonToCanonical(reason: string | undefined): CanonicalFinishReason {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return "stop";
    case "max_tokens":
      return "length";
    case "tool_use":
      return "tool_calls";
    case "refusal":
      return "content_filter";
    default:
      return "unknown";
  }
}

function mapCanonicalFinishReasonToAnthropic(reason: CanonicalFinishReason): string {
  switch (reason) {
    case "stop":
      return "end_turn";
    case "length":
      return "max_tokens";
    case "tool_calls":
      return "tool_use";
    case "content_filter":
      return "refusal";
    default:
      return "end_turn";
  }
}

function encodeToolChoice(
  choice: CanonicalToolChoice | undefined,
): Record<string, unknown> | undefined {
  if (choice === undefined) return undefined;
  if (choice === "auto") return { type: "auto" };
  if (choice === "required") return { type: "any" };
  if (choice === "none") return { type: "none" };
  return { type: "tool", name: choice.name };
}

function decodeToolChoice(raw: unknown): CanonicalToolChoice | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const type = readString(obj, "type");
  if (type === "auto") return "auto";
  if (type === "any") return "required";
  if (type === "none") return "none";
  if (type === "tool") {
    const name = readString(obj, "name");
    if (name) return { type: "tool", name };
  }
  return undefined;
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return asRecord(parsed) ?? {};
  } catch {
    return {};
  }
}

function encodeMessageBlocks(msg: CanonicalMessage): ReadonlyArray<Record<string, unknown>> {
  const blocks: Record<string, unknown>[] = [];
  const msgCache = encodeCacheControl(msg.cacheControl);

  if (msg.role === "tool") {
    const parts = normalizeContentParts(msg.content);
    const toolResults = parts.filter(
      (part): part is Extract<CanonicalContentPart, { readonly type: "tool_result" }> =>
        part.type === "tool_result",
    );
    if (toolResults.length > 0) {
      for (const tr of toolResults) {
        const cc = encodeCacheControl(tr.cacheControl) ?? msgCache;
        blocks.push({
          type: "tool_result",
          tool_use_id: tr.toolCallId,
          content: tr.content,
          ...(tr.isError !== undefined ? { is_error: tr.isError } : {}),
          ...(cc !== undefined ? { cache_control: cc } : {}),
        });
      }
    } else if (msg.toolCallId !== undefined) {
      blocks.push({
        type: "tool_result",
        tool_use_id: msg.toolCallId,
        content: extractMessageText(msg),
        ...(msgCache !== undefined ? { cache_control: msgCache } : {}),
      });
    }
    return blocks;
  }

  const parts = normalizeContentParts(msg.content);
  const hasThinkingPart = parts.some((part) => part.type === "thinking");
  if (msg.role === "assistant" && msg.thinking && !hasThinkingPart) {
    blocks.push({ type: "thinking", thinking: msg.thinking });
  }

  for (const part of parts) {
    if (part.type === "thinking") {
      if (part.redactedData !== undefined) {
        blocks.push({ type: "redacted_thinking", data: part.redactedData });
      } else {
        blocks.push({
          type: "thinking",
          thinking: part.thinking,
          ...(part.signature !== undefined ? { signature: part.signature } : {}),
        });
      }
    } else if (part.type === "text") {
      const cc = encodeCacheControl(part.cacheControl);
      blocks.push({
        type: "text",
        text: part.text,
        ...(cc !== undefined ? { cache_control: cc } : {}),
      });
    } else if (part.type === "image") {
      if (part.data !== undefined) {
        blocks.push({
          type: "image",
          source: { type: "base64", media_type: part.mimeType, data: part.data },
        });
      } else if (part.url !== undefined) {
        blocks.push({
          type: "image",
          source: { type: "url", url: part.url },
        });
      }
    } else if (part.type === "tool_call") {
      blocks.push({
        type: "tool_use",
        id: part.id,
        name: part.name,
        input: safeParseJsonObject(part.argumentsJson),
      });
    } else if (part.type === "tool_result") {
      const cc = encodeCacheControl(part.cacheControl);
      blocks.push({
        type: "tool_result",
        tool_use_id: part.toolCallId,
        content: part.content,
        ...(part.isError !== undefined ? { is_error: part.isError } : {}),
        ...(cc !== undefined ? { cache_control: cc } : {}),
      });
    }
  }

  if (msg.role === "assistant" && msg.toolCalls) {
    for (const call of msg.toolCalls) {
      blocks.push({
        type: "tool_use",
        id: call.id,
        name: call.name,
        input: safeParseJsonObject(call.argumentsJson),
      });
    }
  }

  if (msgCache !== undefined && blocks.length > 0) {
    const last = blocks[blocks.length - 1];
    if (last && last.cache_control === undefined) {
      blocks[blocks.length - 1] = { ...last, cache_control: msgCache };
    }
  }

  return blocks;
}

export function toAnthropicRequest(req: CanonicalChatRequest): AnthropicMessagesRequest {
  const systemBlocks: AnthropicSystemBlock[] = [];
  if (req.system !== undefined) {
    if (typeof req.system === "string") {
      if (req.system.length > 0) {
        systemBlocks.push({ type: "text", text: req.system });
      }
    } else {
      for (const part of req.system) {
        if (part.type === "text" && part.text.length > 0) {
          const cc = encodeCacheControl(part.cacheControl);
          systemBlocks.push({
            type: "text",
            text: part.text,
            ...(cc !== undefined ? { cache_control: cc } : {}),
          });
        }
      }
    }
  }

  const coalesced: Array<{
    readonly role: "user" | "assistant";
    readonly blocks: Record<string, unknown>[];
  }> = [];
  for (const msg of req.messages) {
    if (msg.role === "system" || msg.role === "developer") {
      const cc = encodeCacheControl(msg.cacheControl);
      const text = extractMessageText(msg);
      if (text.length > 0) {
        systemBlocks.push({
          type: "text",
          text,
          ...(cc !== undefined ? { cache_control: cc } : {}),
        });
      }
      continue;
    }

    const anthropicRole: "user" | "assistant" = msg.role === "assistant" ? "assistant" : "user";
    const blocks = [...encodeMessageBlocks(msg)];
    if (blocks.length === 0) {
      blocks.push({ type: "text", text: "" });
    }
    const previous = coalesced[coalesced.length - 1];
    // Anthropic requires strictly alternating user/assistant turns.
    if (previous && previous.role === anthropicRole) {
      previous.blocks.push(...blocks);
    } else {
      coalesced.push({ role: anthropicRole, blocks });
    }
  }

  const tools = req.tools?.map((tool) => {
    const cc = encodeCacheControl(tool.cacheControl);
    return {
      name: tool.name,
      ...(tool.description !== undefined ? { description: tool.description } : {}),
      input_schema: tool.inputSchema,
      ...(cc !== undefined ? { cache_control: cc } : {}),
    };
  });

  const toolChoice = encodeToolChoice(req.toolChoice);
  const thinking = req.thinking?.enabled
    ? {
        type: "enabled" as const,
        budget_tokens: req.thinking.budgetTokens ?? 4096,
      }
    : undefined;

  const hasAnySystemCache = systemBlocks.some((b) => b.cache_control !== undefined);
  const system: string | ReadonlyArray<AnthropicSystemBlock> | undefined =
    systemBlocks.length === 0
      ? undefined
      : hasAnySystemCache || systemBlocks.length > 1
        ? systemBlocks
        : systemBlocks[0]?.text;

  return {
    model: req.model,
    max_tokens: req.maxTokens ?? 4096,
    ...(system !== undefined ? { system } : {}),
    messages: coalesced.map((entry) => ({
      role: entry.role,
      content:
        entry.blocks.length === 1 &&
        entry.blocks[0]?.type === "text" &&
        entry.blocks[0]?.cache_control === undefined
          ? String(entry.blocks[0]?.text ?? "")
          : entry.blocks,
    })),
    ...(tools !== undefined && tools.length > 0 ? { tools } : {}),
    ...(toolChoice !== undefined ? { tool_choice: toolChoice } : {}),
    ...(thinking !== undefined ? { thinking } : {}),
    ...(req.temperature !== undefined && thinking === undefined
      ? { temperature: req.temperature }
      : {}),
    ...(req.topP !== undefined ? { top_p: req.topP } : {}),
    ...(req.topK !== undefined ? { top_k: req.topK } : {}),
    ...(req.stopSequences !== undefined ? { stop_sequences: req.stopSequences } : {}),
    ...(req.stream !== undefined ? { stream: req.stream } : {}),
    ...(req.user !== undefined ? { metadata: { user_id: req.user } } : {}),
  };
}

function decodeAnthropicBlocks(raw: unknown): {
  readonly parts: ReadonlyArray<CanonicalContentPart>;
  readonly toolCalls: ReadonlyArray<CanonicalToolCall>;
  readonly toolResults: ReadonlyArray<
    Extract<CanonicalContentPart, { readonly type: "tool_result" }>
  >;
  readonly thinking: string | undefined;
} {
  if (typeof raw === "string") {
    return {
      parts: [{ type: "text", text: raw }],
      toolCalls: [],
      toolResults: [],
      thinking: undefined,
    };
  }
  if (!Array.isArray(raw)) {
    return { parts: [], toolCalls: [], toolResults: [], thinking: undefined };
  }
  const parts: CanonicalContentPart[] = [];
  const toolCalls: CanonicalToolCall[] = [];
  const toolResults: Array<Extract<CanonicalContentPart, { readonly type: "tool_result" }>> = [];
  const thinkingChunks: string[] = [];

  for (const item of raw) {
    const obj = asRecord(item);
    if (!obj) continue;
    const type = readString(obj, "type");
    const cc = decodeCacheControl(obj.cache_control);

    if (type === "text") {
      const text = readString(obj, "text") ?? "";
      parts.push({ type: "text", text, ...(cc !== undefined ? { cacheControl: cc } : {}) });
    } else if (type === "thinking") {
      const thinking = readString(obj, "thinking") ?? "";
      const signature = readString(obj, "signature");
      thinkingChunks.push(thinking);
      parts.push({
        type: "thinking",
        thinking,
        ...(signature !== undefined ? { signature } : {}),
      });
    } else if (type === "redacted_thinking") {
      const data = readString(obj, "data") ?? "";
      parts.push({ type: "thinking", thinking: "", redactedData: data });
    } else if (type === "tool_use") {
      const id = readString(obj, "id") ?? `toolu_${toolCalls.length}`;
      const name = readString(obj, "name") ?? "";
      const argsJson = JSON.stringify(obj.input ?? {});
      toolCalls.push({ id, name, argumentsJson: argsJson });
      parts.push({ type: "tool_call", id, name, argumentsJson: argsJson });
    } else if (type === "tool_result") {
      const toolCallId = readString(obj, "tool_use_id") ?? "";
      const isError = readBoolean(obj, "is_error");
      const content =
        typeof obj.content === "string"
          ? obj.content
          : Array.isArray(obj.content)
            ? obj.content
                .map((sub) => {
                  const subObj = asRecord(sub);
                  return subObj ? (readString(subObj, "text") ?? "") : "";
                })
                .join("\n")
            : "";
      const tr: Extract<CanonicalContentPart, { readonly type: "tool_result" }> = {
        type: "tool_result",
        toolCallId,
        content,
        ...(isError !== undefined ? { isError } : {}),
        ...(cc !== undefined ? { cacheControl: cc } : {}),
      };
      toolResults.push(tr);
      parts.push(tr);
    } else if (type === "image") {
      const source = asRecord(obj.source);
      if (source) {
        const sourceType = readString(source, "type");
        if (sourceType === "base64") {
          parts.push({
            type: "image",
            mimeType: readString(source, "media_type") ?? "image/png",
            data: readString(source, "data") ?? "",
          });
        } else if (sourceType === "url") {
          parts.push({
            type: "image",
            mimeType: "image/png",
            url: readString(source, "url") ?? "",
          });
        }
      }
    }
  }

  return {
    parts,
    toolCalls,
    toolResults,
    thinking: thinkingChunks.length > 0 ? thinkingChunks.join("\n") : undefined,
  };
}

export function fromAnthropicRequest(payload: unknown): CanonicalChatRequest {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "anthropic",
      direction: "decode",
      message: "Expected object payload for Anthropic request",
    });
  }
  const model = readString(obj, "model");
  if (!model || !Array.isArray(obj.messages)) {
    throw new ProtocolTranslationError({
      protocol: "anthropic",
      direction: "decode",
      message: "Anthropic request requires model and messages array",
    });
  }

  let system: string | ReadonlyArray<CanonicalContentPart> | undefined;
  if (typeof obj.system === "string") {
    system = obj.system;
  } else if (Array.isArray(obj.system)) {
    const sysParts: CanonicalContentPart[] = [];
    for (const rawBlock of obj.system) {
      const block = asRecord(rawBlock);
      if (!block) continue;
      const text = readString(block, "text");
      if (text !== undefined) {
        const cc = decodeCacheControl(block.cache_control);
        sysParts.push({ type: "text", text, ...(cc !== undefined ? { cacheControl: cc } : {}) });
      }
    }
    if (sysParts.length > 0) system = sysParts;
  }

  const messages: CanonicalMessage[] = [];
  for (const rawMsg of obj.messages) {
    const msgObj = asRecord(rawMsg);
    if (!msgObj) continue;
    const roleRaw = readString(msgObj, "role");
    const role = roleRaw === "assistant" ? "assistant" : "user";
    const decoded = decodeAnthropicBlocks(msgObj.content);

    if (
      role === "user" &&
      decoded.toolResults.length > 0 &&
      decoded.toolResults.length === decoded.parts.length
    ) {
      for (const tr of decoded.toolResults) {
        messages.push({
          role: "tool",
          toolCallId: tr.toolCallId,
          content: [tr],
          ...(tr.cacheControl !== undefined ? { cacheControl: tr.cacheControl } : {}),
        });
      }
      continue;
    }

    const textOnly =
      decoded.parts.length === 1 &&
      decoded.parts[0]?.type === "text" &&
      decoded.parts[0]?.cacheControl === undefined
        ? decoded.parts[0].text
        : decoded.parts;

    messages.push({
      role,
      content: textOnly,
      ...(decoded.toolCalls.length > 0 ? { toolCalls: decoded.toolCalls } : {}),
      ...(decoded.thinking !== undefined ? { thinking: decoded.thinking } : {}),
    });
  }

  const tools: CanonicalToolDef[] = [];
  if (Array.isArray(obj.tools)) {
    for (const rawTool of obj.tools) {
      const toolObj = asRecord(rawTool);
      if (!toolObj) continue;
      const name = readString(toolObj, "name");
      if (!name) continue;
      const description = readString(toolObj, "description");
      const cc = decodeCacheControl(toolObj.cache_control);
      tools.push({
        name,
        ...(description !== undefined ? { description } : {}),
        inputSchema: asRecord(toolObj.input_schema) ?? { type: "object", properties: {} },
        ...(cc !== undefined ? { cacheControl: cc } : {}),
      });
    }
  }

  const thinkingObj = asRecord(obj.thinking);
  const thinkingEnabled = thinkingObj && readString(thinkingObj, "type") === "enabled";
  const budgetTokens = thinkingObj ? readNumber(thinkingObj, "budget_tokens") : undefined;

  const stopSequences = Array.isArray(obj.stop_sequences)
    ? obj.stop_sequences.filter((item): item is string => typeof item === "string")
    : undefined;
  const metadataObj = asRecord(obj.metadata);
  const userId = metadataObj ? readString(metadataObj, "user_id") : undefined;

  return {
    model,
    messages,
    ...(system !== undefined ? { system } : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(decodeToolChoice(obj.tool_choice) !== undefined
      ? { toolChoice: decodeToolChoice(obj.tool_choice) }
      : {}),
    ...(readNumber(obj, "temperature") !== undefined
      ? { temperature: readNumber(obj, "temperature") }
      : {}),
    ...(readNumber(obj, "top_p") !== undefined ? { topP: readNumber(obj, "top_p") } : {}),
    ...(readNumber(obj, "top_k") !== undefined ? { topK: readNumber(obj, "top_k") } : {}),
    ...(readNumber(obj, "max_tokens") !== undefined
      ? { maxTokens: readNumber(obj, "max_tokens") }
      : {}),
    ...(stopSequences !== undefined ? { stopSequences } : {}),
    ...(readBoolean(obj, "stream") !== undefined ? { stream: readBoolean(obj, "stream") } : {}),
    ...(thinkingEnabled
      ? {
          thinking: {
            enabled: true,
            ...(budgetTokens !== undefined ? { budgetTokens } : {}),
          },
        }
      : {}),
    ...(userId !== undefined ? { user: userId } : {}),
  };
}

function decodeAnthropicUsage(raw: unknown): CanonicalUsage {
  const obj = asRecord(raw);
  if (!obj) return { inputTokens: 0, outputTokens: 0 };
  const inputTokens = readNumber(obj, "input_tokens") ?? 0;
  const outputTokens = readNumber(obj, "output_tokens") ?? 0;
  const cachedInputTokens = readNumber(obj, "cache_read_input_tokens");
  const cacheCreationTokens = readNumber(obj, "cache_creation_input_tokens");
  return {
    inputTokens,
    outputTokens,
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(cacheCreationTokens !== undefined ? { cacheCreationTokens } : {}),
    totalTokens: inputTokens + outputTokens + (cachedInputTokens ?? 0) + (cacheCreationTokens ?? 0),
  };
}

export function fromAnthropicResponse(payload: unknown): CanonicalChatResponse {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "anthropic",
      direction: "decode",
      message: "Expected object payload for Anthropic response",
    });
  }
  const decoded = decodeAnthropicBlocks(obj.content);
  const textBlocks = decoded.parts.filter(
    (part): part is Extract<CanonicalContentPart, { readonly type: "text" }> =>
      part.type === "text",
  );
  const content: string | ReadonlyArray<CanonicalContentPart> = decoded.parts.some(
    (p) => p.type === "thinking" || p.type === "tool_call",
  )
    ? decoded.parts
    : textBlocks.map((b) => b.text).join("\n");

  return {
    id: readString(obj, "id") ?? "msg_unknown",
    model: readString(obj, "model") ?? "unknown",
    message: {
      role: "assistant",
      content,
      ...(decoded.toolCalls.length > 0 ? { toolCalls: decoded.toolCalls } : {}),
      ...(decoded.thinking !== undefined ? { thinking: decoded.thinking } : {}),
    },
    finishReason: mapStopReasonToCanonical(readString(obj, "stop_reason")),
    usage: decodeAnthropicUsage(obj.usage),
  };
}

export function toAnthropicResponse(res: CanonicalChatResponse): AnthropicMessagesResponse {
  const content = [...encodeMessageBlocks(res.message)];
  if (content.length === 0) {
    content.push({ type: "text", text: "" });
  }
  return {
    id: res.id,
    type: "message",
    role: "assistant",
    model: res.model,
    content,
    stop_reason: mapCanonicalFinishReasonToAnthropic(res.finishReason),
    usage: {
      input_tokens: res.usage.inputTokens,
      output_tokens: res.usage.outputTokens,
      ...(res.usage.cacheCreationTokens !== undefined
        ? { cache_creation_input_tokens: res.usage.cacheCreationTokens }
        : {}),
      ...(res.usage.cachedInputTokens !== undefined
        ? { cache_read_input_tokens: res.usage.cachedInputTokens }
        : {}),
    },
  };
}

export interface AnthropicSseDecoder {
  readonly push: (chunk: string) => ReadonlyArray<CanonicalStreamChunk>;
  readonly flush: () => ReadonlyArray<CanonicalStreamChunk>;
}

export function createAnthropicSseDecoder(): AnthropicSseDecoder {
  const sse = createSseDecoder();
  const blockKindByIndex = new Map<
    number,
    { readonly kind: "text" | "thinking" | "tool_use"; readonly id?: string | undefined }
  >();
  let latestUsage: CanonicalUsage = { inputTokens: 0, outputTokens: 0 };

  const decodeEvents = (
    events: ReturnType<typeof sse.push>,
  ): ReadonlyArray<CanonicalStreamChunk> => {
    const out: CanonicalStreamChunk[] = [];
    for (const event of events) {
      const payload = event.data.trim();
      if (!payload) continue;
      const parsed = safeJsonParseRecord(payload);
      if (!parsed) continue;
      const eventType = event.event ?? readString(parsed, "type") ?? "";

      if (eventType === "message_start") {
        const msg = asRecord(parsed.message) ?? {};
        const usage = decodeAnthropicUsage(msg.usage);
        latestUsage = usage;
        out.push({
          type: "message_start",
          id: readString(msg, "id") ?? "msg_stream",
          model: readString(msg, "model") ?? "unknown",
          usage,
        });
      } else if (eventType === "content_block_start") {
        const index = readNumber(parsed, "index") ?? 0;
        const block = asRecord(parsed.content_block) ?? {};
        const blockType = readString(block, "type");
        if (blockType === "tool_use") {
          const id = readString(block, "id") ?? `toolu_${index}`;
          const name = readString(block, "name") ?? "";
          blockKindByIndex.set(index, { kind: "tool_use", id });
          out.push({ type: "tool_call_start", index, id, name });
        } else if (blockType === "thinking") {
          blockKindByIndex.set(index, { kind: "thinking" });
          const initialThinking = readString(block, "thinking");
          if (initialThinking) {
            out.push({ type: "thinking_delta", delta: initialThinking, index });
          }
        } else if (blockType === "text") {
          blockKindByIndex.set(index, { kind: "text" });
          const initialText = readString(block, "text");
          if (initialText) {
            out.push({ type: "text_delta", delta: initialText, index });
          }
        }
      } else if (eventType === "content_block_delta") {
        const index = readNumber(parsed, "index") ?? 0;
        const delta = asRecord(parsed.delta) ?? {};
        const deltaType = readString(delta, "type");
        if (deltaType === "text_delta") {
          const text = readString(delta, "text") ?? "";
          if (text.length > 0) out.push({ type: "text_delta", delta: text, index });
        } else if (deltaType === "thinking_delta") {
          const thinking = readString(delta, "thinking") ?? "";
          if (thinking.length > 0) out.push({ type: "thinking_delta", delta: thinking, index });
        } else if (deltaType === "signature_delta") {
          const signature = readString(delta, "signature");
          if (signature) out.push({ type: "thinking_delta", delta: "", signature, index });
        } else if (deltaType === "input_json_delta") {
          const partial = readString(delta, "partial_json") ?? "";
          const meta = blockKindByIndex.get(index);
          if (partial.length > 0) {
            out.push({
              type: "tool_call_delta",
              index,
              ...(meta?.id !== undefined ? { id: meta.id } : {}),
              argumentsDelta: partial,
            });
          }
        }
      } else if (eventType === "content_block_stop") {
        const index = readNumber(parsed, "index") ?? 0;
        const meta = blockKindByIndex.get(index);
        if (meta?.kind === "tool_use") {
          out.push({
            type: "tool_call_end",
            index,
            ...(meta.id !== undefined ? { id: meta.id } : {}),
          });
        }
      } else if (eventType === "message_delta") {
        const delta = asRecord(parsed.delta) ?? {};
        const usageObj = asRecord(parsed.usage);
        if (usageObj) {
          latestUsage = {
            ...latestUsage,
            outputTokens: readNumber(usageObj, "output_tokens") ?? latestUsage.outputTokens,
          };
        }
        const stopReason = readString(delta, "stop_reason");
        out.push({
          type: "message_end",
          finishReason: mapStopReasonToCanonical(stopReason),
          usage: latestUsage,
        });
      } else if (eventType === "error") {
        const err = asRecord(parsed.error) ?? parsed;
        const code = readString(err, "type");
        out.push({
          type: "error",
          message: readString(err, "message") ?? "Anthropic stream error",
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

export function encodeAnthropicSseChunk(chunk: CanonicalStreamChunk): ReadonlyArray<string> {
  switch (chunk.type) {
    case "message_start":
      return [
        formatSseEvent({
          event: "message_start",
          data: JSON.stringify({
            type: "message_start",
            message: {
              id: chunk.id,
              type: "message",
              role: "assistant",
              model: chunk.model,
              content: [],
              stop_reason: null,
              usage: {
                input_tokens: chunk.usage?.inputTokens ?? 0,
                output_tokens: chunk.usage?.outputTokens ?? 0,
              },
            },
          }),
        }),
      ];
    case "thinking_delta":
      return [
        formatSseEvent({
          event: "content_block_delta",
          data: JSON.stringify({
            type: "content_block_delta",
            index: chunk.index ?? 0,
            delta:
              chunk.signature !== undefined
                ? { type: "signature_delta", signature: chunk.signature }
                : { type: "thinking_delta", thinking: chunk.delta },
          }),
        }),
      ];
    case "text_delta":
      return [
        formatSseEvent({
          event: "content_block_delta",
          data: JSON.stringify({
            type: "content_block_delta",
            index: chunk.index ?? 0,
            delta: { type: "text_delta", text: chunk.delta },
          }),
        }),
      ];
    case "tool_call_start":
      return [
        formatSseEvent({
          event: "content_block_start",
          data: JSON.stringify({
            type: "content_block_start",
            index: chunk.index,
            content_block: { type: "tool_use", id: chunk.id, name: chunk.name, input: {} },
          }),
        }),
      ];
    case "tool_call_delta":
      return [
        formatSseEvent({
          event: "content_block_delta",
          data: JSON.stringify({
            type: "content_block_delta",
            index: chunk.index,
            delta: { type: "input_json_delta", partial_json: chunk.argumentsDelta },
          }),
        }),
      ];
    case "tool_call_end":
      return [
        formatSseEvent({
          event: "content_block_stop",
          data: JSON.stringify({ type: "content_block_stop", index: chunk.index }),
        }),
      ];
    case "usage":
      return [
        formatSseEvent({
          event: "message_delta",
          data: JSON.stringify({
            type: "message_delta",
            delta: {},
            usage: { output_tokens: chunk.usage.outputTokens },
          }),
        }),
      ];
    case "message_end":
      return [
        formatSseEvent({
          event: "message_delta",
          data: JSON.stringify({
            type: "message_delta",
            delta: { stop_reason: mapCanonicalFinishReasonToAnthropic(chunk.finishReason) },
            usage: { output_tokens: chunk.usage?.outputTokens ?? 0 },
          }),
        }),
        formatSseEvent({
          event: "message_stop",
          data: JSON.stringify({ type: "message_stop" }),
        }),
      ];
    case "error":
      return [
        formatSseEvent({
          event: "error",
          data: JSON.stringify({
            type: "error",
            error: {
              type: chunk.code ?? "api_error",
              message: chunk.message,
            },
          }),
        }),
      ];
  }
}
