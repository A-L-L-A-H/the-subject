import { describe, expect, it } from "vite-plus/test";
import {
  estimateMessagesTokens,
  estimateTokenCount,
  extractMessageText,
  normalizeContentParts,
  type CanonicalChatRequest,
  type CanonicalChatResponse,
  type CanonicalStreamChunk,
} from "../types.ts";
import {
  createOpenAiChatSseDecoder,
  createOpenAiResponsesSseDecoder,
  encodeOpenAiChatSseChunk,
  fromOpenAiChatRequest,
  fromOpenAiChatResponse,
  fromOpenAiEmbeddingRequest,
  fromOpenAiEmbeddingResponse,
  fromOpenAiResponsesRequest,
  fromOpenAiResponsesResponse,
  toOpenAiChatRequest,
  toOpenAiChatResponse,
  toOpenAiEmbeddingRequest,
  toOpenAiEmbeddingResponse,
  toOpenAiResponsesRequest,
  toOpenAiResponsesResponse,
} from "./openai.ts";
import {
  createAnthropicSseDecoder,
  encodeAnthropicSseChunk,
  fromAnthropicRequest,
  fromAnthropicResponse,
  toAnthropicRequest,
  toAnthropicResponse,
} from "./anthropic.ts";
import {
  createGeminiSseDecoder,
  encodeGeminiSseChunk,
  fromGeminiRequest,
  fromGeminiResponse,
  toGeminiRequest,
  toGeminiResponse,
} from "./gemini.ts";

describe("types helpers", () => {
  it("normalizes and estimates canonical message tokens", () => {
    expect(normalizeContentParts("")).toEqual([]);
    expect(normalizeContentParts("hello")).toEqual([{ type: "text", text: "hello" }]);
    expect(
      extractMessageText({
        role: "tool",
        toolCallId: "tc_1",
        content: [{ type: "tool_result", toolCallId: "tc_1", content: "ok" }],
      }),
    ).toBe("ok");
    expect(estimateTokenCount("12345678")).toBe(2);
    expect(
      estimateMessagesTokens([
        { role: "user", content: "hello world" },
        { role: "assistant", content: [{ type: "image", mimeType: "image/png", data: "abc" }] },
      ]),
    ).toBeGreaterThan(250);
  });
});

describe("OpenAI translator", () => {
  it("round-trips Chat Completions requests and responses with tools and reasoning", () => {
    const req: CanonicalChatRequest = {
      model: "gpt-4.1",
      system: "Be concise.",
      messages: [
        { role: "user", content: "Read foo.ts" },
        {
          role: "assistant",
          content: "Calling tool",
          thinking: "Need file contents",
          toolCalls: [{ id: "call_1", name: "read_file", argumentsJson: '{"path":"foo.ts"}' }],
        },
        { role: "tool", toolCallId: "call_1", content: "export const x = 1;" },
      ],
      tools: [
        {
          name: "read_file",
          description: "Read a file",
          inputSchema: { type: "object", properties: { path: { type: "string" } } },
          strict: true,
        },
      ],
      toolChoice: { type: "tool", name: "read_file" },
      temperature: 0,
      maxTokens: 1024,
      seed: 42,
      thinking: { enabled: true, effort: "high" },
      responseFormat: {
        type: "json_schema",
        name: "result",
        schema: { type: "object" },
        strict: true,
      },
      stream: true,
    };

    const wire = toOpenAiChatRequest(req);
    expect(wire.stream_options).toEqual({ include_usage: true });
    expect(wire.reasoning_effort).toBe("high");
    expect(wire.messages[0]).toEqual({ role: "system", content: "Be concise." });
    expect(wire.messages[3]).toEqual({
      role: "tool",
      tool_call_id: "call_1",
      content: "export const x = 1;",
    });

    const decoded = fromOpenAiChatRequest(wire);
    expect(decoded.model).toBe("gpt-4.1");
    expect(decoded.system).toBe("Be concise.");
    expect(decoded.tools?.[0]?.name).toBe("read_file");
    expect(decoded.toolChoice).toEqual({ type: "tool", name: "read_file" });
    expect(decoded.seed).toBe(42);
    expect(decoded.thinking?.effort).toBe("high");

    const canonicalRes: CanonicalChatResponse = {
      id: "chatcmpl_123",
      model: "gpt-4.1",
      message: {
        role: "assistant",
        content: "Done",
        thinking: "Checked x",
        toolCalls: [{ id: "call_2", name: "done", argumentsJson: "{}" }],
      },
      finishReason: "tool_calls",
      usage: {
        inputTokens: 100,
        outputTokens: 25,
        cachedInputTokens: 60,
        reasoningTokens: 10,
        totalTokens: 125,
      },
    };
    const wireRes = toOpenAiChatResponse(canonicalRes);
    const roundTripped = fromOpenAiChatResponse(wireRes);
    expect(roundTripped.finishReason).toBe("tool_calls");
    expect(roundTripped.message.thinking).toBe("Checked x");
    expect(roundTripped.message.toolCalls?.[0]?.name).toBe("done");
    expect(roundTripped.usage.cachedInputTokens).toBe(60);
    expect(roundTripped.usage.reasoningTokens).toBe(10);
  });

  it("decodes and encodes OpenAI Chat SSE streams across partial chunks", () => {
    const decoder = createOpenAiChatSseDecoder();
    const ssePayloads: CanonicalStreamChunk[] = [
      { type: "message_start", id: "cmpl_1", model: "gpt-4.1" },
      { type: "thinking_delta", delta: "plan" },
      { type: "text_delta", delta: "Hello " },
      { type: "tool_call_start", index: 0, id: "call_9", name: "grep" },
      { type: "tool_call_delta", index: 0, id: "call_9", argumentsDelta: '{"q":"a"}' },
      {
        type: "message_end",
        finishReason: "tool_calls",
        usage: { inputTokens: 10, outputTokens: 5 },
      },
    ];
    const rawSse = ssePayloads
      .flatMap((c) => encodeOpenAiChatSseChunk(c, { id: "cmpl_1", model: "gpt-4.1" }))
      .join("");
    const splitAt = Math.floor(rawSse.length / 2);
    const chunks = [
      ...decoder.push(rawSse.slice(0, splitAt)),
      ...decoder.push(rawSse.slice(splitAt)),
      ...decoder.flush(),
    ];

    expect(chunks.some((c) => c.type === "message_start")).toBe(true);
    expect(chunks.some((c) => c.type === "thinking_delta" && c.delta === "plan")).toBe(true);
    expect(chunks.some((c) => c.type === "text_delta" && c.delta === "Hello ")).toBe(true);
    expect(chunks.some((c) => c.type === "tool_call_start" && c.name === "grep")).toBe(true);
    expect(chunks.some((c) => c.type === "tool_call_end" && c.id === "call_9")).toBe(true);
    expect(chunks.some((c) => c.type === "message_end" && c.finishReason === "tool_calls")).toBe(
      true,
    );
  });

  it("translates Responses API requests, responses, SSE, and Embeddings", () => {
    const respReq = toOpenAiResponsesRequest({
      model: "gpt-5",
      instructions: "Follow rules",
      input: [
        { role: "user", content: "Hi" },
        {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "fc_1", name: "ping", argumentsJson: '{"x":1}' }],
        },
        { role: "tool", toolCallId: "fc_1", content: "pong" },
      ],
      reasoning: { effort: "medium", summary: "concise" },
      textFormat: { type: "json_object" },
    });
    const decodedReq = fromOpenAiResponsesRequest(respReq);
    expect(decodedReq.instructions).toBe("Follow rules");
    expect(Array.isArray(decodedReq.input)).toBe(true);

    const wireResp = toOpenAiResponsesResponse({
      id: "resp_1",
      model: "gpt-5",
      status: "completed",
      outputText: "All good",
      outputMessages: [{ role: "assistant", content: "All good" }],
      toolCalls: [{ id: "fc_2", name: "check", argumentsJson: "{}" }],
      thinking: "Thought summary",
      usage: { inputTokens: 50, outputTokens: 20, cachedInputTokens: 10, reasoningTokens: 5 },
    });
    const decodedResp = fromOpenAiResponsesResponse(wireResp);
    expect(decodedResp.outputText).toBe("All good");
    expect(decodedResp.thinking).toBe("Thought summary");
    expect(decodedResp.toolCalls[0]?.id).toBe("fc_2");
    expect(decodedResp.usage.cachedInputTokens).toBe(10);

    const respSse = createOpenAiResponsesSseDecoder();
    const events = [
      'event: response.created\ndata: {"type":"response.created","response":{"id":"r1","model":"gpt-5"}}\n\n',
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"ok"}\n\n',
      'event: response.output_item.added\ndata: {"type":"response.output_item.added","item":{"type":"function_call","id":"item_1","call_id":"call_1","name":"ls"}}\n\n',
      'event: response.function_call_arguments.delta\ndata: {"type":"response.function_call_arguments.delta","item_id":"item_1","delta":"{}"}\n\n',
      'event: response.function_call_arguments.done\ndata: {"type":"response.function_call_arguments.done","item_id":"item_1"}\n\n',
      'event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":8,"output_tokens":3}}}\n\n',
    ].join("");
    const decodedStream = [...respSse.push(events), ...respSse.flush()];
    expect(decodedStream.map((c) => c.type)).toEqual([
      "message_start",
      "text_delta",
      "tool_call_start",
      "tool_call_delta",
      "tool_call_end",
      "message_end",
    ]);

    const embReq = toOpenAiEmbeddingRequest({
      model: "text-embedding-3-small",
      input: ["hello", "world"],
      dimensions: 256,
      encodingFormat: "float",
    });
    expect(fromOpenAiEmbeddingRequest(embReq)).toEqual({
      model: "text-embedding-3-small",
      input: ["hello", "world"],
      dimensions: 256,
      encodingFormat: "float",
    });
    const embRes = toOpenAiEmbeddingResponse({
      model: "text-embedding-3-small",
      embeddings: [{ index: 0, embedding: [0.1, 0.2] }],
      usage: { promptTokens: 2, totalTokens: 2 },
    });
    expect(fromOpenAiEmbeddingResponse(embRes).embeddings[0]?.embedding).toEqual([0.1, 0.2]);
  });
});

describe("Anthropic translator", () => {
  it("preserves cache_control, extended thinking, tool_use/tool_result, and coalesces turns", () => {
    const req: CanonicalChatRequest = {
      model: "claude-sonnet-4-5",
      system: [
        { type: "text", text: "System prompt", cacheControl: { type: "ephemeral", ttl: "1h" } },
      ],
      messages: [
        { role: "user", content: "Hello", cacheControl: { type: "ephemeral" } },
        { role: "user", content: "Second user line" },
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "Step 1", signature: "sig_1" },
            { type: "text", text: "Running tool" },
          ],
          toolCalls: [{ id: "toolu_1", name: "read", argumentsJson: '{"file":"a.ts"}' }],
        },
        {
          role: "tool",
          toolCallId: "toolu_1",
          content: "file data",
          cacheControl: { type: "ephemeral" },
        },
      ],
      tools: [
        {
          name: "read",
          description: "Read file",
          inputSchema: { type: "object" },
          cacheControl: { type: "ephemeral" },
        },
      ],
      thinking: { enabled: true, budgetTokens: 2048 },
      temperature: 0.7,
    };

    const wire = toAnthropicRequest(req);
    expect(Array.isArray(wire.system)).toBe(true);
    expect(wire.temperature).toBeUndefined();
    expect(wire.thinking).toEqual({ type: "enabled", budget_tokens: 2048 });
    // Consecutive user turns coalesced into one user turn
    expect(wire.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);

    const decodedReq = fromAnthropicRequest(wire);
    expect(decodedReq.thinking).toEqual({ enabled: true, budgetTokens: 2048 });
    expect(decodedReq.tools?.[0]?.cacheControl).toEqual({ type: "ephemeral" });

    const wireRes = toAnthropicResponse({
      id: "msg_1",
      model: "claude-sonnet-4-5",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "Deep thought", signature: "sig_abc" },
          { type: "text", text: "Answer" },
          { type: "tool_call", id: "toolu_2", name: "grep", argumentsJson: '{"q":"foo"}' },
        ],
      },
      finishReason: "tool_calls",
      usage: {
        inputTokens: 120,
        outputTokens: 30,
        cachedInputTokens: 90,
        cacheCreationTokens: 15,
      },
    });
    const decodedRes = fromAnthropicResponse(wireRes);
    expect(decodedRes.finishReason).toBe("tool_calls");
    expect(decodedRes.message.thinking).toBe("Deep thought");
    expect(decodedRes.message.toolCalls?.[0]?.name).toBe("grep");
    expect(decodedRes.usage.cachedInputTokens).toBe(90);
    expect(decodedRes.usage.cacheCreationTokens).toBe(15);
  });

  it("decodes Anthropic SSE stream including thinking, signature, and tool input JSON deltas", () => {
    const decoder = createAnthropicSseDecoder();
    const chunksToEncode: CanonicalStreamChunk[] = [
      {
        type: "message_start",
        id: "msg_s1",
        model: "claude-sonnet-4-5",
        usage: { inputTokens: 40, outputTokens: 0 },
      },
      { type: "thinking_delta", delta: "analyzing", index: 0 },
      { type: "thinking_delta", delta: "", signature: "sig_xyz", index: 0 },
      { type: "text_delta", delta: "Hi", index: 1 },
      { type: "tool_call_start", index: 2, id: "toolu_9", name: "edit" },
      { type: "tool_call_delta", index: 2, id: "toolu_9", argumentsDelta: '{"ok":true}' },
      { type: "tool_call_end", index: 2, id: "toolu_9" },
      {
        type: "message_end",
        finishReason: "tool_calls",
        usage: { inputTokens: 40, outputTokens: 18 },
      },
    ];
    const sseText = chunksToEncode.flatMap(encodeAnthropicSseChunk).join("");
    const decoded = [...decoder.push(sseText), ...decoder.flush()];
    expect(decoded.some((c) => c.type === "thinking_delta" && c.delta === "analyzing")).toBe(true);
    expect(decoded.some((c) => c.type === "thinking_delta" && c.signature === "sig_xyz")).toBe(
      true,
    );
    expect(
      decoded.some((c) => c.type === "tool_call_delta" && c.argumentsDelta === '{"ok":true}'),
    ).toBe(true);
    expect(decoded.some((c) => c.type === "message_end" && c.usage?.outputTokens === 18)).toBe(
      true,
    );
  });
});

describe("Gemini translator", () => {
  it("translates systemInstruction, thought parts with thoughtSignature, functionCall/functionResponse, and SSE", () => {
    const req: CanonicalChatRequest = {
      model: "gemini-2.5-pro",
      system: "Strict TS",
      messages: [
        { role: "user", content: "Inspect main.ts" },
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "Check main", signature: "tsig_1" },
            {
              type: "tool_call",
              id: "c1",
              name: "read_file",
              argumentsJson: '{"path":"main.ts"}',
              thoughtSignature: "tsig_2",
            },
          ],
        },
        { role: "tool", toolCallId: "c1", content: "console.log(1)" },
      ],
      tools: [{ name: "read_file", description: "Read", inputSchema: { type: "object" } }],
      toolChoice: "required",
      thinking: { enabled: true, budgetTokens: 1024 },
      responseFormat: { type: "json_object" },
    };

    const wire = toGeminiRequest(req);
    expect(wire.systemInstruction?.parts[0]?.text).toBe("Strict TS");
    expect(wire.toolConfig?.functionCallingConfig.mode).toBe("ANY");
    expect(wire.generationConfig?.thinkingConfig?.includeThoughts).toBe(true);
    expect(wire.contents[2]?.parts[0]?.functionResponse?.name).toBe("read_file");

    const decodedReq = fromGeminiRequest(wire, "gemini-2.5-pro");
    expect(decodedReq.system).toBe("Strict TS");
    expect(decodedReq.toolChoice).toBe("required");
    expect(decodedReq.messages[1]?.toolCalls?.[0]?.thoughtSignature).toBe("tsig_2");

    const wireRes = toGeminiResponse({
      id: "gem_1",
      model: "gemini-2.5-pro",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "Reasoning", signature: "sig_g" },
          { type: "text", text: "Result" },
        ],
      },
      finishReason: "stop",
      usage: { inputTokens: 80, outputTokens: 12, cachedInputTokens: 30, reasoningTokens: 4 },
    });
    const decodedRes = fromGeminiResponse(wireRes);
    expect(decodedRes.message.thinking).toBe("Reasoning");
    expect(decodedRes.usage.cachedInputTokens).toBe(30);
    expect(decodedRes.usage.reasoningTokens).toBe(4);

    const sse = createGeminiSseDecoder("gemini-2.5-pro");
    const streamRaw = [
      ...encodeGeminiSseChunk({ type: "thinking_delta", delta: "hmm", signature: "sg" }),
      ...encodeGeminiSseChunk({ type: "text_delta", delta: "done" }),
      ...encodeGeminiSseChunk({
        type: "message_end",
        finishReason: "stop",
        usage: { inputTokens: 10, outputTokens: 5 },
      }),
    ].join("");
    const streamChunks = [...sse.push(streamRaw), ...sse.flush()];
    expect(streamChunks.some((c) => c.type === "thinking_delta" && c.signature === "sg")).toBe(
      true,
    );
    expect(streamChunks.some((c) => c.type === "text_delta" && c.delta === "done")).toBe(true);
    expect(streamChunks.some((c) => c.type === "message_end" && c.finishReason === "stop")).toBe(
      true,
    );
  });
});
