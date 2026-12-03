import * as Schema from "effect/Schema";

export type CanonicalErrorCategory =
  | "transient_rpm"
  | "daily_quota"
  | "billing_exhausted"
  | "context_overflow"
  | "auth_error"
  | "server_error";

export type CanonicalRole = "system" | "developer" | "user" | "assistant" | "tool";

export type AgentRoutingRole =
  | "research"
  | "implementation"
  | "review"
  | "audit"
  | "design"
  | "test"
  | (string & {});

export type RoleTierOffsets = Readonly<Record<string, number>>;

export interface RoleRoutingPolicy {
  readonly roleTierOffsets?: RoleTierOffsets | undefined;
  readonly offloadFirst?: boolean | undefined;
}

export const DEFAULT_ROLE_TIER_OFFSETS: Readonly<Record<string, number>> = {
  research: -1,
  test: -1,
  implementation: 0,
  review: 1,
  design: 1,
  audit: 1,
};

export interface CanonicalCacheControl {
  readonly type: "ephemeral";
  readonly ttl?: "5m" | "1h" | undefined;
}

export type CanonicalContentPart =
  | {
      readonly type: "text";
      readonly text: string;
      readonly cacheControl?: CanonicalCacheControl | undefined;
    }
  | {
      readonly type: "thinking";
      readonly thinking: string;
      readonly signature?: string | undefined;
      readonly redactedData?: string | undefined;
    }
  | {
      readonly type: "image";
      readonly mimeType: string;
      readonly data?: string | undefined;
      readonly url?: string | undefined;
      readonly detail?: "auto" | "low" | "high" | undefined;
    }
  | {
      readonly type: "tool_call";
      readonly id: string;
      readonly name: string;
      readonly argumentsJson: string;
      readonly thoughtSignature?: string | undefined;
    }
  | {
      readonly type: "tool_result";
      readonly toolCallId: string;
      readonly name?: string | undefined;
      readonly content: string;
      readonly isError?: boolean | undefined;
      readonly cacheControl?: CanonicalCacheControl | undefined;
    };

export interface CanonicalToolCall {
  readonly id: string;
  readonly name: string;
  readonly argumentsJson: string;
  readonly thoughtSignature?: string | undefined;
}

export interface CanonicalToolDef {
  readonly name: string;
  readonly description?: string | undefined;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly strict?: boolean | undefined;
  readonly cacheControl?: CanonicalCacheControl | undefined;
}

export type CanonicalToolChoice =
  | "auto"
  | "none"
  | "required"
  | { readonly type: "tool"; readonly name: string };

export interface CanonicalMessage {
  readonly role: CanonicalRole;
  readonly content: string | ReadonlyArray<CanonicalContentPart>;
  readonly name?: string | undefined;
  readonly toolCallId?: string | undefined;
  readonly toolCalls?: ReadonlyArray<CanonicalToolCall> | undefined;
  readonly thinking?: string | undefined;
  readonly frozen?: boolean | undefined;
  readonly cacheControl?: CanonicalCacheControl | undefined;
}

export interface CanonicalThinkingConfig {
  readonly enabled: boolean;
  readonly budgetTokens?: number | undefined;
  readonly effort?: "low" | "medium" | "high" | "xhigh" | undefined;
}

export type CanonicalResponseFormat =
  | { readonly type: "text" }
  | { readonly type: "json_object" }
  | {
      readonly type: "json_schema";
      readonly name: string;
      readonly schema: Readonly<Record<string, unknown>>;
      readonly strict?: boolean | undefined;
    };

export interface CanonicalUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens?: number | undefined;
  readonly cacheCreationTokens?: number | undefined;
  readonly reasoningTokens?: number | undefined;
  readonly totalTokens?: number | undefined;
}

export type CanonicalFinishReason =
  | "stop"
  | "length"
  | "tool_calls"
  | "content_filter"
  | "error"
  | "unknown";

export interface CanonicalChatRequest {
  readonly model: string;
  readonly messages: ReadonlyArray<CanonicalMessage>;
  readonly system?: string | ReadonlyArray<CanonicalContentPart> | undefined;
  readonly tools?: ReadonlyArray<CanonicalToolDef> | undefined;
  readonly toolChoice?: CanonicalToolChoice | undefined;
  readonly temperature?: number | undefined;
  readonly topP?: number | undefined;
  readonly topK?: number | undefined;
  readonly maxTokens?: number | undefined;
  readonly stopSequences?: ReadonlyArray<string> | undefined;
  readonly stream?: boolean | undefined;
  readonly seed?: number | undefined;
  readonly thinking?: CanonicalThinkingConfig | undefined;
  readonly responseFormat?: CanonicalResponseFormat | undefined;
  readonly user?: string | undefined;
  readonly metadata?: Readonly<Record<string, string>> | undefined;
}

export interface CanonicalChatResponse {
  readonly id: string;
  readonly model: string;
  readonly message: CanonicalMessage;
  readonly finishReason: CanonicalFinishReason;
  readonly usage: CanonicalUsage;
}

export type CanonicalStreamChunk =
  | {
      readonly type: "message_start";
      readonly id: string;
      readonly model: string;
      readonly usage?: CanonicalUsage | undefined;
    }
  | {
      readonly type: "text_delta";
      readonly delta: string;
      readonly index?: number | undefined;
    }
  | {
      readonly type: "thinking_delta";
      readonly delta: string;
      readonly signature?: string | undefined;
      readonly index?: number | undefined;
    }
  | {
      readonly type: "tool_call_start";
      readonly index: number;
      readonly id: string;
      readonly name: string;
      readonly thoughtSignature?: string | undefined;
    }
  | {
      readonly type: "tool_call_delta";
      readonly index: number;
      readonly id?: string | undefined;
      readonly argumentsDelta: string;
    }
  | {
      readonly type: "tool_call_end";
      readonly index: number;
      readonly id?: string | undefined;
    }
  | {
      readonly type: "usage";
      readonly usage: CanonicalUsage;
    }
  | {
      readonly type: "message_end";
      readonly finishReason: CanonicalFinishReason;
      readonly usage?: CanonicalUsage | undefined;
    }
  | {
      readonly type: "error";
      readonly message: string;
      readonly code?: string | undefined;
      readonly category?: CanonicalErrorCategory | undefined;
    };

export interface CanonicalResponsesRequest {
  readonly model: string;
  readonly input: string | ReadonlyArray<CanonicalMessage>;
  readonly instructions?: string | undefined;
  readonly tools?: ReadonlyArray<CanonicalToolDef> | undefined;
  readonly toolChoice?: CanonicalToolChoice | undefined;
  readonly temperature?: number | undefined;
  readonly topP?: number | undefined;
  readonly maxOutputTokens?: number | undefined;
  readonly stream?: boolean | undefined;
  readonly previousResponseId?: string | undefined;
  readonly store?: boolean | undefined;
  readonly reasoning?:
    | {
        readonly effort?: "low" | "medium" | "high" | "xhigh" | undefined;
        readonly summary?: "auto" | "concise" | "detailed" | undefined;
      }
    | undefined;
  readonly textFormat?: CanonicalResponseFormat | undefined;
  readonly metadata?: Readonly<Record<string, string>> | undefined;
}

export interface CanonicalResponsesResponse {
  readonly id: string;
  readonly model: string;
  readonly status: "completed" | "incomplete" | "failed" | "in_progress";
  readonly outputText: string;
  readonly outputMessages: ReadonlyArray<CanonicalMessage>;
  readonly toolCalls: ReadonlyArray<CanonicalToolCall>;
  readonly thinking?: string | undefined;
  readonly usage: CanonicalUsage;
}

export interface CanonicalEmbeddingRequest {
  readonly model: string;
  readonly input: string | ReadonlyArray<string>;
  readonly dimensions?: number | undefined;
  readonly encodingFormat?: "float" | "base64" | undefined;
  readonly user?: string | undefined;
}

export interface CanonicalEmbeddingResponse {
  readonly model: string;
  readonly embeddings: ReadonlyArray<{
    readonly index: number;
    readonly embedding: ReadonlyArray<number> | string;
  }>;
  readonly usage: {
    readonly promptTokens: number;
    readonly totalTokens: number;
  };
}

export class ProtocolTranslationError extends Schema.TaggedError<
  ProtocolTranslationError,
  { readonly brand: unique symbol }
>()("ProtocolTranslationError", {
  protocol: Schema.String,
  direction: Schema.Literals(["encode", "decode"]),
  message: Schema.String,
}) {}

export function normalizeContentParts(
  content: string | ReadonlyArray<CanonicalContentPart>,
): ReadonlyArray<CanonicalContentPart> {
  if (typeof content === "string") {
    return content.length === 0 ? [] : [{ type: "text", text: content }];
  }
  return content;
}

export function extractMessageText(message: CanonicalMessage): string {
  if (typeof message.content === "string") {
    return message.content;
  }
  const segments: string[] = [];
  for (const part of message.content) {
    if (part.type === "text") {
      segments.push(part.text);
    } else if (part.type === "tool_result") {
      segments.push(part.content);
    }
  }
  return segments.join("\n");
}

export function estimateTokenCount(text: string): number {
  if (text.length === 0) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateMessageTokens(message: CanonicalMessage): number {
  let chars = message.role.length + (message.thinking?.length ?? 0);
  if (typeof message.content === "string") {
    chars += message.content.length;
  } else {
    for (const part of message.content) {
      if (part.type === "text") {
        chars += part.text.length;
      } else if (part.type === "thinking") {
        chars += part.thinking.length;
      } else if (part.type === "tool_call") {
        chars += part.name.length + part.argumentsJson.length;
      } else if (part.type === "tool_result") {
        chars += part.content.length;
      } else if (part.type === "image") {
        // Approximate fixed vision token budget (~256 tokens -> 1024 chars).
        chars += 1024;
      }
    }
  }
  if (message.toolCalls) {
    for (const call of message.toolCalls) {
      chars += call.name.length + call.argumentsJson.length + 16;
    }
  }
  return estimateTokenCount("x".repeat(chars)) + 4;
}

export function estimateMessagesTokens(messages: ReadonlyArray<CanonicalMessage>): number {
  let total = 0;
  for (const message of messages) {
    total += estimateMessageTokens(message);
  }
  return total;
}
