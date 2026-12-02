import {
  ProtocolTranslationError,
  extractMessageText,
  normalizeContentParts,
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

export interface GeminiPart {
  readonly text?: string | undefined;
  readonly thought?: boolean | undefined;
  readonly thoughtSignature?: string | undefined;
  readonly inlineData?: { readonly mimeType: string; readonly data: string } | undefined;
  readonly functionCall?:
    | {
        readonly name: string;
        readonly args: Readonly<Record<string, unknown>>;
      }
    | undefined;
  readonly functionResponse?:
    | {
        readonly name: string;
        readonly response: Readonly<Record<string, unknown>>;
      }
    | undefined;
}

export interface GeminiContent {
  readonly role: "user" | "model";
  readonly parts: ReadonlyArray<GeminiPart>;
}

export interface GeminiGenerateContentRequest {
  readonly systemInstruction?:
    | { readonly parts: ReadonlyArray<{ readonly text: string }> }
    | undefined;
  readonly contents: ReadonlyArray<GeminiContent>;
  readonly tools?:
    | ReadonlyArray<{
        readonly functionDeclarations: ReadonlyArray<{
          readonly name: string;
          readonly description?: string | undefined;
          readonly parameters?: Readonly<Record<string, unknown>> | undefined;
        }>;
      }>
    | undefined;
  readonly toolConfig?:
    | {
        readonly functionCallingConfig: {
          readonly mode: "AUTO" | "ANY" | "NONE";
          readonly allowedFunctionNames?: ReadonlyArray<string> | undefined;
        };
      }
    | undefined;
  readonly generationConfig?:
    | {
        readonly temperature?: number | undefined;
        readonly topP?: number | undefined;
        readonly topK?: number | undefined;
        readonly maxOutputTokens?: number | undefined;
        readonly stopSequences?: ReadonlyArray<string> | undefined;
        readonly seed?: number | undefined;
        readonly responseMimeType?: string | undefined;
        readonly responseSchema?: Readonly<Record<string, unknown>> | undefined;
        readonly thinkingConfig?:
          | {
              readonly includeThoughts?: boolean | undefined;
              readonly thinkingBudget?: number | undefined;
            }
          | undefined;
      }
    | undefined;
}

export interface GeminiGenerateContentResponse {
  readonly responseId?: string | undefined;
  readonly modelVersion?: string | undefined;
  readonly candidates: ReadonlyArray<{
    readonly index?: number | undefined;
    readonly content: {
      readonly role: "model";
      readonly parts: ReadonlyArray<GeminiPart>;
    };
    readonly finishReason?: string | undefined;
  }>;
  readonly usageMetadata?:
    | {
        readonly promptTokenCount?: number | undefined;
        readonly candidatesTokenCount?: number | undefined;
        readonly cachedContentTokenCount?: number | undefined;
        readonly thoughtsTokenCount?: number | undefined;
        readonly totalTokenCount?: number | undefined;
      }
    | undefined;
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return asRecord(parsed) ?? {};
  } catch {
    return {};
  }
}

function mapFinishReasonToCanonical(
  reason: string | undefined,
  hasToolCalls: boolean,
): CanonicalFinishReason {
  if (hasToolCalls && (!reason || reason === "STOP")) {
    return "tool_calls";
  }
  switch (reason) {
    case "STOP":
      return "stop";
    case "MAX_TOKENS":
      return "length";
    case "SAFETY":
    case "RECITATION":
    case "BLOCKLIST":
    case "PROHIBITED_CONTENT":
      return "content_filter";
    default:
      return "unknown";
  }
}

function mapCanonicalFinishReasonToGemini(reason: CanonicalFinishReason): string {
  switch (reason) {
    case "stop":
    case "tool_calls":
      return "STOP";
    case "length":
      return "MAX_TOKENS";
    case "content_filter":
      return "SAFETY";
    default:
      return "STOP";
  }
}

function encodeToolChoice(
  choice: CanonicalToolChoice | undefined,
): GeminiGenerateContentRequest["toolConfig"] {
  if (choice === undefined) return undefined;
  if (choice === "auto") return { functionCallingConfig: { mode: "AUTO" } };
  if (choice === "required") return { functionCallingConfig: { mode: "ANY" } };
  if (choice === "none") return { functionCallingConfig: { mode: "NONE" } };
  return {
    functionCallingConfig: {
      mode: "ANY",
      allowedFunctionNames: [choice.name],
    },
  };
}

function decodeToolChoice(raw: unknown): CanonicalToolChoice | undefined {
  const obj = asRecord(raw);
  const fcc = obj ? asRecord(obj.functionCallingConfig) : null;
  if (!fcc) return undefined;
  const mode = readString(fcc, "mode");
  if (mode === "AUTO") return "auto";
  if (mode === "NONE") return "none";
  if (mode === "ANY") {
    const allowed = Array.isArray(fcc.allowedFunctionNames)
      ? fcc.allowedFunctionNames.filter((x): x is string => typeof x === "string")
      : [];
    if (allowed.length === 1 && allowed[0]) {
      return { type: "tool", name: allowed[0] };
    }
    return "required";
  }
  return undefined;
}

export function toGeminiRequest(req: CanonicalChatRequest): GeminiGenerateContentRequest {
  const systemParts: Array<{ readonly text: string }> = [];
  if (req.system !== undefined) {
    if (typeof req.system === "string") {
      if (req.system.length > 0) systemParts.push({ text: req.system });
    } else {
      for (const part of req.system) {
        if (part.type === "text" && part.text.length > 0) {
          systemParts.push({ text: part.text });
        }
      }
    }
  }

  const toolNameById = new Map<string, string>();
  for (const msg of req.messages) {
    if (msg.toolCalls) {
      for (const call of msg.toolCalls) {
        toolNameById.set(call.id, call.name);
      }
    }
    if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === "tool_call") {
          toolNameById.set(part.id, part.name);
        }
      }
    }
  }

  const contents: GeminiContent[] = [];
  for (const msg of req.messages) {
    if (msg.role === "system" || msg.role === "developer") {
      const text = extractMessageText(msg);
      if (text.length > 0) systemParts.push({ text });
      continue;
    }

    const role: "user" | "model" = msg.role === "assistant" ? "model" : "user";
    const parts: GeminiPart[] = [];

    if (msg.role === "tool") {
      const norm = normalizeContentParts(msg.content);
      const toolResults = norm.filter(
        (part): part is Extract<CanonicalContentPart, { readonly type: "tool_result" }> =>
          part.type === "tool_result",
      );
      if (toolResults.length > 0) {
        for (const tr of toolResults) {
          const fnName = tr.name ?? toolNameById.get(tr.toolCallId) ?? msg.name ?? "tool";
          parts.push({
            functionResponse: {
              name: fnName,
              response: tr.isError ? { error: tr.content } : { result: tr.content },
            },
          });
        }
      } else {
        const fnName =
          msg.name ?? (msg.toolCallId ? toolNameById.get(msg.toolCallId) : undefined) ?? "tool";
        parts.push({
          functionResponse: {
            name: fnName,
            response: { result: extractMessageText(msg) },
          },
        });
      }
    } else {
      const norm = normalizeContentParts(msg.content);
      const hasThinking = norm.some((p) => p.type === "thinking");
      if (msg.role === "assistant" && msg.thinking && !hasThinking) {
        parts.push({ text: msg.thinking, thought: true });
      }
      for (const part of norm) {
        if (part.type === "text") {
          if (part.text.length > 0) parts.push({ text: part.text });
        } else if (part.type === "thinking") {
          parts.push({
            text: part.thinking,
            thought: true,
            ...(part.signature !== undefined ? { thoughtSignature: part.signature } : {}),
          });
        } else if (part.type === "image" && part.data !== undefined) {
          parts.push({
            inlineData: { mimeType: part.mimeType, data: part.data },
          });
        } else if (part.type === "tool_call") {
          parts.push({
            functionCall: {
              name: part.name,
              args: safeParseJsonObject(part.argumentsJson),
            },
            ...(part.thoughtSignature !== undefined
              ? { thoughtSignature: part.thoughtSignature }
              : {}),
          });
        } else if (part.type === "tool_result") {
          const fnName = part.name ?? toolNameById.get(part.toolCallId) ?? "tool";
          parts.push({
            functionResponse: {
              name: fnName,
              response: part.isError ? { error: part.content } : { result: part.content },
            },
          });
        }
      }
      if (msg.role === "assistant" && msg.toolCalls) {
        for (const call of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: call.name,
              args: safeParseJsonObject(call.argumentsJson),
            },
            ...(call.thoughtSignature !== undefined
              ? { thoughtSignature: call.thoughtSignature }
              : {}),
          });
        }
      }
    }

    if (parts.length > 0) {
      contents.push({ role, parts });
    }
  }

  const tools = req.tools?.length
    ? [
        {
          functionDeclarations: req.tools.map((tool) => ({
            name: tool.name,
            ...(tool.description !== undefined ? { description: tool.description } : {}),
            parameters: tool.inputSchema,
          })),
        },
      ]
    : undefined;

  const toolConfig = encodeToolChoice(req.toolChoice);

  const thinkingConfig = req.thinking?.enabled
    ? {
        includeThoughts: true,
        ...(req.thinking.budgetTokens !== undefined
          ? { thinkingBudget: req.thinking.budgetTokens }
          : {}),
      }
    : undefined;

  const responseMimeType =
    req.responseFormat?.type === "json_object" || req.responseFormat?.type === "json_schema"
      ? "application/json"
      : undefined;
  const responseSchema =
    req.responseFormat?.type === "json_schema" ? req.responseFormat.schema : undefined;

  const hasGenerationConfig =
    req.temperature !== undefined ||
    req.topP !== undefined ||
    req.topK !== undefined ||
    req.maxTokens !== undefined ||
    req.stopSequences !== undefined ||
    req.seed !== undefined ||
    responseMimeType !== undefined ||
    responseSchema !== undefined ||
    thinkingConfig !== undefined;

  return {
    ...(systemParts.length > 0 ? { systemInstruction: { parts: systemParts } } : {}),
    contents,
    ...(tools !== undefined ? { tools } : {}),
    ...(toolConfig !== undefined ? { toolConfig } : {}),
    ...(hasGenerationConfig
      ? {
          generationConfig: {
            ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
            ...(req.topP !== undefined ? { topP: req.topP } : {}),
            ...(req.topK !== undefined ? { topK: req.topK } : {}),
            ...(req.maxTokens !== undefined ? { maxOutputTokens: req.maxTokens } : {}),
            ...(req.stopSequences !== undefined ? { stopSequences: req.stopSequences } : {}),
            ...(req.seed !== undefined ? { seed: req.seed } : {}),
            ...(responseMimeType !== undefined ? { responseMimeType } : {}),
            ...(responseSchema !== undefined ? { responseSchema } : {}),
            ...(thinkingConfig !== undefined ? { thinkingConfig } : {}),
          },
        }
      : {}),
  };
}

function decodeGeminiParts(
  rawParts: unknown,
  callCounter: { value: number },
): {
  readonly parts: ReadonlyArray<CanonicalContentPart>;
  readonly toolCalls: ReadonlyArray<CanonicalToolCall>;
  readonly toolResults: ReadonlyArray<
    Extract<CanonicalContentPart, { readonly type: "tool_result" }>
  >;
  readonly thinking: string | undefined;
} {
  if (!Array.isArray(rawParts)) {
    return { parts: [], toolCalls: [], toolResults: [], thinking: undefined };
  }
  const parts: CanonicalContentPart[] = [];
  const toolCalls: CanonicalToolCall[] = [];
  const toolResults: Array<Extract<CanonicalContentPart, { readonly type: "tool_result" }>> = [];
  const thinkingChunks: string[] = [];

  for (const rawPart of rawParts) {
    const obj = asRecord(rawPart);
    if (!obj) continue;
    const isThought = readBoolean(obj, "thought") === true;
    const thoughtSignature = readString(obj, "thoughtSignature");
    const text = readString(obj, "text");

    if (text !== undefined) {
      if (isThought) {
        thinkingChunks.push(text);
        parts.push({
          type: "thinking",
          thinking: text,
          ...(thoughtSignature !== undefined ? { signature: thoughtSignature } : {}),
        });
      } else {
        parts.push({ type: "text", text });
      }
      continue;
    }

    const inlineData = asRecord(obj.inlineData);
    if (inlineData) {
      const mimeType = readString(inlineData, "mimeType") ?? "image/png";
      const data = readString(inlineData, "data") ?? "";
      parts.push({ type: "image", mimeType, data });
      continue;
    }

    const functionCall = asRecord(obj.functionCall);
    if (functionCall) {
      const name = readString(functionCall, "name") ?? "";
      const id = `gemini_call_${callCounter.value}`;
      callCounter.value += 1;
      const argsJson = JSON.stringify(functionCall.args ?? {});
      const call: CanonicalToolCall = {
        id,
        name,
        argumentsJson: argsJson,
        ...(thoughtSignature !== undefined ? { thoughtSignature } : {}),
      };
      toolCalls.push(call);
      parts.push({
        type: "tool_call",
        id,
        name,
        argumentsJson: argsJson,
        ...(thoughtSignature !== undefined ? { thoughtSignature } : {}),
      });
      continue;
    }

    const functionResponse = asRecord(obj.functionResponse);
    if (functionResponse) {
      const name = readString(functionResponse, "name") ?? "tool";
      const respObj = asRecord(functionResponse.response);
      const errorText = respObj ? readString(respObj, "error") : undefined;
      const resultText = respObj ? (readString(respObj, "result") ?? JSON.stringify(respObj)) : "";
      const tr: Extract<CanonicalContentPart, { readonly type: "tool_result" }> = {
        type: "tool_result",
        toolCallId: name,
        name,
        content: errorText ?? resultText,
        ...(errorText !== undefined ? { isError: true } : {}),
      };
      toolResults.push(tr);
      parts.push(tr);
    }
  }

  return {
    parts,
    toolCalls,
    toolResults,
    thinking: thinkingChunks.length > 0 ? thinkingChunks.join("\n") : undefined,
  };
}

export function fromGeminiRequest(
  payload: unknown,
  model = "gemini-2.5-pro",
): CanonicalChatRequest {
  const obj = asRecord(payload);
  if (!obj || !Array.isArray(obj.contents)) {
    throw new ProtocolTranslationError({
      protocol: "gemini",
      direction: "decode",
      message: "Gemini request requires contents array",
    });
  }

  const sysObj = asRecord(obj.systemInstruction);
  const sysText =
    sysObj && Array.isArray(sysObj.parts)
      ? sysObj.parts
          .map((p) => {
            const pObj = asRecord(p);
            return pObj ? (readString(pObj, "text") ?? "") : "";
          })
          .filter((t) => t.length > 0)
          .join("\n")
      : undefined;

  const callCounter = { value: 0 };
  const messages: CanonicalMessage[] = [];
  for (const rawContent of obj.contents) {
    const item = asRecord(rawContent);
    if (!item) continue;
    const roleRaw = readString(item, "role");
    const decoded = decodeGeminiParts(item.parts, callCounter);

    if (
      roleRaw === "user" &&
      decoded.toolResults.length > 0 &&
      decoded.toolResults.length === decoded.parts.length
    ) {
      for (const tr of decoded.toolResults) {
        messages.push({
          role: "tool",
          toolCallId: tr.toolCallId,
          ...(tr.name !== undefined ? { name: tr.name } : {}),
          content: tr.content,
        });
      }
      continue;
    }

    const role = roleRaw === "model" ? "assistant" : "user";
    const content =
      decoded.parts.length === 1 && decoded.parts[0]?.type === "text"
        ? decoded.parts[0].text
        : decoded.parts;

    messages.push({
      role,
      content,
      ...(decoded.toolCalls.length > 0 ? { toolCalls: decoded.toolCalls } : {}),
      ...(decoded.thinking !== undefined ? { thinking: decoded.thinking } : {}),
    });
  }

  const tools: CanonicalToolDef[] = [];
  if (Array.isArray(obj.tools)) {
    for (const rawTool of obj.tools) {
      const toolObj = asRecord(rawTool);
      const decls =
        toolObj && Array.isArray(toolObj.functionDeclarations) ? toolObj.functionDeclarations : [];
      for (const rawDecl of decls) {
        const decl = asRecord(rawDecl);
        if (!decl) continue;
        const name = readString(decl, "name");
        if (!name) continue;
        const description = readString(decl, "description");
        tools.push({
          name,
          ...(description !== undefined ? { description } : {}),
          inputSchema: asRecord(decl.parameters) ?? { type: "object", properties: {} },
        });
      }
    }
  }

  const gen = asRecord(obj.generationConfig);
  const thinkingObj = gen ? asRecord(gen.thinkingConfig) : null;
  const includeThoughts = thinkingObj ? readBoolean(thinkingObj, "includeThoughts") : undefined;
  const thinkingBudget = thinkingObj ? readNumber(thinkingObj, "thinkingBudget") : undefined;

  const stopSequences =
    gen && Array.isArray(gen.stopSequences)
      ? gen.stopSequences.filter((x): x is string => typeof x === "string")
      : undefined;

  const responseMimeType = gen ? readString(gen, "responseMimeType") : undefined;
  const responseSchema = gen ? asRecord(gen.responseSchema) : null;
  const responseFormat =
    responseMimeType === "application/json"
      ? responseSchema
        ? ({ type: "json_schema", name: "output", schema: responseSchema } as const)
        : ({ type: "json_object" } as const)
      : undefined;

  return {
    model,
    messages,
    ...(sysText !== undefined && sysText.length > 0 ? { system: sysText } : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(decodeToolChoice(obj.toolConfig) !== undefined
      ? { toolChoice: decodeToolChoice(obj.toolConfig) }
      : {}),
    ...(gen && readNumber(gen, "temperature") !== undefined
      ? { temperature: readNumber(gen, "temperature") }
      : {}),
    ...(gen && readNumber(gen, "topP") !== undefined ? { topP: readNumber(gen, "topP") } : {}),
    ...(gen && readNumber(gen, "topK") !== undefined ? { topK: readNumber(gen, "topK") } : {}),
    ...(gen && readNumber(gen, "maxOutputTokens") !== undefined
      ? { maxTokens: readNumber(gen, "maxOutputTokens") }
      : {}),
    ...(stopSequences !== undefined ? { stopSequences } : {}),
    ...(gen && readNumber(gen, "seed") !== undefined ? { seed: readNumber(gen, "seed") } : {}),
    ...(includeThoughts || thinkingBudget !== undefined
      ? {
          thinking: {
            enabled: true,
            ...(thinkingBudget !== undefined ? { budgetTokens: thinkingBudget } : {}),
          },
        }
      : {}),
    ...(responseFormat !== undefined ? { responseFormat } : {}),
  };
}

function decodeGeminiUsage(raw: unknown): CanonicalUsage {
  const obj = asRecord(raw);
  if (!obj) return { inputTokens: 0, outputTokens: 0 };
  const inputTokens = readNumber(obj, "promptTokenCount") ?? 0;
  const outputTokens = readNumber(obj, "candidatesTokenCount") ?? 0;
  const cachedInputTokens = readNumber(obj, "cachedContentTokenCount");
  const reasoningTokens = readNumber(obj, "thoughtsTokenCount");
  const totalTokens = readNumber(obj, "totalTokenCount");
  return {
    inputTokens,
    outputTokens,
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

export function fromGeminiResponse(
  payload: unknown,
  model = "gemini-2.5-pro",
): CanonicalChatResponse {
  const obj = asRecord(payload);
  if (!obj) {
    throw new ProtocolTranslationError({
      protocol: "gemini",
      direction: "decode",
      message: "Expected object payload for Gemini response",
    });
  }
  const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  const firstCandidate = asRecord(candidates[0]);
  if (!firstCandidate) {
    throw new ProtocolTranslationError({
      protocol: "gemini",
      direction: "decode",
      message: "Gemini response missing candidates[0]",
    });
  }
  const contentObj = asRecord(firstCandidate.content) ?? {};
  const decoded = decodeGeminiParts(contentObj.parts, { value: 0 });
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
    id: readString(obj, "responseId") ?? "gemini_resp",
    model: readString(obj, "modelVersion") ?? model,
    message: {
      role: "assistant",
      content,
      ...(decoded.toolCalls.length > 0 ? { toolCalls: decoded.toolCalls } : {}),
      ...(decoded.thinking !== undefined ? { thinking: decoded.thinking } : {}),
    },
    finishReason: mapFinishReasonToCanonical(
      readString(firstCandidate, "finishReason"),
      decoded.toolCalls.length > 0,
    ),
    usage: decodeGeminiUsage(obj.usageMetadata),
  };
}

export function toGeminiResponse(res: CanonicalChatResponse): GeminiGenerateContentResponse {
  const parts: GeminiPart[] = [];
  const norm = normalizeContentParts(res.message.content);
  const hasThinking = norm.some((p) => p.type === "thinking");
  if (res.message.thinking && !hasThinking) {
    parts.push({ text: res.message.thinking, thought: true });
  }
  for (const part of norm) {
    if (part.type === "thinking") {
      parts.push({
        text: part.thinking,
        thought: true,
        ...(part.signature !== undefined ? { thoughtSignature: part.signature } : {}),
      });
    } else if (part.type === "text") {
      parts.push({ text: part.text });
    } else if (part.type === "tool_call") {
      parts.push({
        functionCall: { name: part.name, args: safeParseJsonObject(part.argumentsJson) },
        ...(part.thoughtSignature !== undefined ? { thoughtSignature: part.thoughtSignature } : {}),
      });
    }
  }
  if (res.message.toolCalls) {
    for (const call of res.message.toolCalls) {
      parts.push({
        functionCall: { name: call.name, args: safeParseJsonObject(call.argumentsJson) },
        ...(call.thoughtSignature !== undefined ? { thoughtSignature: call.thoughtSignature } : {}),
      });
    }
  }

  return {
    responseId: res.id,
    modelVersion: res.model,
    candidates: [
      {
        index: 0,
        content: { role: "model", parts },
        finishReason: mapCanonicalFinishReasonToGemini(res.finishReason),
      },
    ],
    usageMetadata: {
      promptTokenCount: res.usage.inputTokens,
      candidatesTokenCount: res.usage.outputTokens,
      ...(res.usage.cachedInputTokens !== undefined
        ? { cachedContentTokenCount: res.usage.cachedInputTokens }
        : {}),
      ...(res.usage.reasoningTokens !== undefined
        ? { thoughtsTokenCount: res.usage.reasoningTokens }
        : {}),
      totalTokenCount: res.usage.totalTokens ?? res.usage.inputTokens + res.usage.outputTokens,
    },
  };
}

export interface GeminiSseDecoder {
  readonly push: (chunk: string) => ReadonlyArray<CanonicalStreamChunk>;
  readonly flush: () => ReadonlyArray<CanonicalStreamChunk>;
}

export function createGeminiSseDecoder(defaultModel = "gemini-2.5-pro"): GeminiSseDecoder {
  const sse = createSseDecoder();
  let started = false;
  let toolIndex = 0;

  const decodeEvents = (
    events: ReturnType<typeof sse.push>,
  ): ReadonlyArray<CanonicalStreamChunk> => {
    const out: CanonicalStreamChunk[] = [];
    for (const event of events) {
      const payload = event.data.trim();
      if (!payload || payload === "[DONE]") continue;
      const parsed = safeJsonParseRecord(payload);
      if (!parsed) continue;

      const err = asRecord(parsed.error);
      if (err) {
        const codeNum = readNumber(err, "code");
        const codeStr =
          readString(err, "status") ?? (codeNum !== undefined ? String(codeNum) : undefined);
        out.push({
          type: "error",
          message: readString(err, "message") ?? "Gemini stream error",
          ...(codeStr !== undefined ? { code: codeStr } : {}),
        });
        continue;
      }

      const id = readString(parsed, "responseId") ?? "gemini_stream";
      const model = readString(parsed, "modelVersion") ?? defaultModel;
      if (!started) {
        started = true;
        out.push({ type: "message_start", id, model });
      }

      const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
      const firstCandidate = asRecord(candidates[0]);
      let emittedToolCalls = false;
      if (firstCandidate) {
        const contentObj = asRecord(firstCandidate.content);
        const parts = contentObj && Array.isArray(contentObj.parts) ? contentObj.parts : [];
        for (const rawPart of parts) {
          const part = asRecord(rawPart);
          if (!part) continue;
          const isThought = readBoolean(part, "thought") === true;
          const thoughtSignature = readString(part, "thoughtSignature");
          const text = readString(part, "text");
          if (text !== undefined && text.length > 0) {
            if (isThought) {
              out.push({
                type: "thinking_delta",
                delta: text,
                ...(thoughtSignature !== undefined ? { signature: thoughtSignature } : {}),
              });
            } else {
              out.push({ type: "text_delta", delta: text });
            }
          }
          const fc = asRecord(part.functionCall);
          if (fc) {
            emittedToolCalls = true;
            const callId = `gemini_call_${toolIndex}`;
            const idx = toolIndex;
            toolIndex += 1;
            const name = readString(fc, "name") ?? "";
            out.push({
              type: "tool_call_start",
              index: idx,
              id: callId,
              name,
              ...(thoughtSignature !== undefined ? { thoughtSignature } : {}),
            });
            out.push({
              type: "tool_call_delta",
              index: idx,
              id: callId,
              argumentsDelta: JSON.stringify(fc.args ?? {}),
            });
            out.push({ type: "tool_call_end", index: idx, id: callId });
          }
        }

        const finishReason = readString(firstCandidate, "finishReason");
        const usage =
          parsed.usageMetadata !== undefined ? decodeGeminiUsage(parsed.usageMetadata) : undefined;
        if (finishReason !== undefined) {
          out.push({
            type: "message_end",
            finishReason: mapFinishReasonToCanonical(finishReason, emittedToolCalls),
            ...(usage !== undefined ? { usage } : {}),
          });
        } else if (usage !== undefined) {
          out.push({ type: "usage", usage });
        }
      } else if (parsed.usageMetadata !== undefined) {
        out.push({ type: "usage", usage: decodeGeminiUsage(parsed.usageMetadata) });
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

export function encodeGeminiSseChunk(
  chunk: CanonicalStreamChunk,
  ctx?: { readonly model?: string },
): ReadonlyArray<string> {
  const modelVersion = ctx?.model ?? "gemini-2.5-pro";
  switch (chunk.type) {
    case "message_start":
      return [];
    case "text_delta":
      return [
        formatSseEvent({
          data: JSON.stringify({
            modelVersion,
            candidates: [{ index: 0, content: { role: "model", parts: [{ text: chunk.delta }] } }],
          }),
        }),
      ];
    case "thinking_delta":
      return [
        formatSseEvent({
          data: JSON.stringify({
            modelVersion,
            candidates: [
              {
                index: 0,
                content: {
                  role: "model",
                  parts: [
                    {
                      text: chunk.delta,
                      thought: true,
                      ...(chunk.signature !== undefined
                        ? { thoughtSignature: chunk.signature }
                        : {}),
                    },
                  ],
                },
              },
            ],
          }),
        }),
      ];
    case "tool_call_start":
    case "tool_call_delta":
    case "tool_call_end":
      return [];
    case "usage":
      return [
        formatSseEvent({
          data: JSON.stringify({
            modelVersion,
            candidates: [],
            usageMetadata: {
              promptTokenCount: chunk.usage.inputTokens,
              candidatesTokenCount: chunk.usage.outputTokens,
              ...(chunk.usage.cachedInputTokens !== undefined
                ? { cachedContentTokenCount: chunk.usage.cachedInputTokens }
                : {}),
              ...(chunk.usage.reasoningTokens !== undefined
                ? { thoughtsTokenCount: chunk.usage.reasoningTokens }
                : {}),
            },
          }),
        }),
      ];
    case "message_end":
      return [
        formatSseEvent({
          data: JSON.stringify({
            modelVersion,
            candidates: [
              {
                index: 0,
                content: { role: "model", parts: [] },
                finishReason: mapCanonicalFinishReasonToGemini(chunk.finishReason),
              },
            ],
            ...(chunk.usage !== undefined
              ? {
                  usageMetadata: {
                    promptTokenCount: chunk.usage.inputTokens,
                    candidatesTokenCount: chunk.usage.outputTokens,
                  },
                }
              : {}),
          }),
        }),
      ];
    case "error":
      return [
        formatSseEvent({
          data: JSON.stringify({
            error: {
              message: chunk.message,
              ...(chunk.code !== undefined ? { status: chunk.code } : {}),
            },
          }),
        }),
      ];
  }
}
