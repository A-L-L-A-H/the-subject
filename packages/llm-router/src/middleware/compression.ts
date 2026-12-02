import {
  estimateMessagesTokens,
  extractMessageText,
  type CanonicalContentPart,
  type CanonicalMessage,
} from "../types.ts";

export type CompressionPreset = "off" | "lite" | "balanced" | "aggressive";

export interface CompressionOptions {
  readonly preset?: CompressionPreset | undefined;
  readonly tailKeepCount?: number | undefined;
  readonly toolOutputMaxChars?: number | undefined;
  readonly deduplicateFileReads?: boolean | undefined;
  readonly targetMaxTokens?: number | undefined;
}

export interface CompressionResult {
  readonly messages: ReadonlyArray<CanonicalMessage>;
  readonly originalTokens: number;
  readonly compressedTokens: number;
  readonly tokensSaved: number;
  readonly droppedMessageCount: number;
  readonly deduplicatedReads: number;
}

interface PresetConfig {
  readonly tailKeepCount: number;
  readonly toolOutputMaxChars: number;
  readonly dropMiddleNonAnchors: boolean;
}

const PRESET_DEFAULTS: Record<Exclude<CompressionPreset, "off">, PresetConfig> = {
  lite: {
    tailKeepCount: 8,
    toolOutputMaxChars: 8_000,
    dropMiddleNonAnchors: false,
  },
  balanced: {
    tailKeepCount: 4,
    toolOutputMaxChars: 3_000,
    dropMiddleNonAnchors: true,
  },
  aggressive: {
    tailKeepCount: 2,
    toolOutputMaxChars: 1_000,
    dropMiddleNonAnchors: true,
  },
};

const ERROR_PATTERN =
  /\b(?:error|exception|traceback|fatal|panic|failed|fail\b|ts\d{4,5}|enoent|eacces|typeerror|referenceerror|syntaxerror|assertionerror|exit code [1-9]\d*)\b/i;

const FILE_READ_PATH_PATTERNS = [
  /(?:^|\s)(?:File|Reading file|Read|Path)\s*:\s*([^\s"'`\n]+(?:\.[A-Za-z0-9]{1,12}|\/[^\s"'`\n]+))/im,
  /"(?:file_path|filePath|path|uri)"\s*:\s*"([^"]+)"/,
];

const SYMBOL_DEF_PATTERN =
  /\b(?:export\s+(?:async\s+)?(?:function|class|interface|type|const|enum)|function|class|interface|type|def|struct|fn)\s+([A-Za-z_][A-Za-z0-9_]{2,})/g;

const IDENTIFIER_PATTERN = /\b([A-Za-z_][A-Za-z0-9_]{2,})\b/g;

function extractFileReadPath(message: CanonicalMessage): string | undefined {
  if (message.role !== "tool" && message.role !== "user") {
    return undefined;
  }
  const text = extractMessageText(message);
  if (!text) return undefined;
  for (const pattern of FILE_READ_PATH_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return undefined;
}

function isErrorAnchor(message: CanonicalMessage): boolean {
  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part.type === "tool_result" && part.isError) return true;
    }
  }
  const text = extractMessageText(message);
  return ERROR_PATTERN.test(text);
}

function extractDefinedSymbols(text: string): ReadonlyArray<string> {
  const defs: string[] = [];
  const regex = new RegExp(SYMBOL_DEF_PATTERN.source, "g");
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    if (match[1]) defs.push(match[1]);
    match = regex.exec(text);
  }
  return defs;
}

function extractReferencedIdentifiers(text: string): ReadonlySet<string> {
  const refs = new Set<string>();
  const regex = new RegExp(IDENTIFIER_PATTERN.source, "g");
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    if (match[1]) refs.add(match[1]);
    match = regex.exec(text);
  }
  return refs;
}

function truncateMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars || maxChars < 80) return text;
  const headChars = Math.floor(maxChars * 0.6);
  const tailChars = Math.floor(maxChars * 0.3);
  const omitted = text.length - headChars - tailChars;
  return `${text.slice(0, headChars)}\n... [truncated ${omitted} chars] ...\n${text.slice(text.length - tailChars)}`;
}

function truncateToolMessage(message: CanonicalMessage, maxChars: number): CanonicalMessage {
  if (message.frozen || message.cacheControl !== undefined) return message;
  if (typeof message.content === "string") {
    const truncated = truncateMiddle(message.content, maxChars);
    return truncated === message.content ? message : { ...message, content: truncated };
  }
  let changed = false;
  const nextParts: CanonicalContentPart[] = message.content.map((part) => {
    if (part.type === "tool_result" && !part.isError && part.cacheControl === undefined) {
      const truncated = truncateMiddle(part.content, maxChars);
      if (truncated !== part.content) {
        changed = true;
        return { ...part, content: truncated };
      }
    }
    return part;
  });
  return changed ? { ...message, content: nextParts } : message;
}

function findFrozenPrefixBoundary(messages: ReadonlyArray<CanonicalMessage>): number {
  let lastFrozen = -1;
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!;
    if (msg.frozen === true || msg.cacheControl !== undefined) {
      lastFrozen = i;
      continue;
    }
    if (i === lastFrozen + 1 && (msg.role === "system" || msg.role === "developer")) {
      lastFrozen = i;
      continue;
    }
    break;
  }
  return lastFrozen + 1;
}

export function compressMessages(
  messages: ReadonlyArray<CanonicalMessage>,
  options?: CompressionOptions,
): CompressionResult {
  const originalTokens = estimateMessagesTokens(messages);
  const preset = options?.preset ?? "balanced";
  if (preset === "off" || messages.length === 0) {
    return {
      messages: [...messages],
      originalTokens,
      compressedTokens: originalTokens,
      tokensSaved: 0,
      droppedMessageCount: 0,
      deduplicatedReads: 0,
    };
  }

  const presetConfig = PRESET_DEFAULTS[preset];
  const tailKeepCount = Math.max(1, options?.tailKeepCount ?? presetConfig.tailKeepCount);
  const toolOutputMaxChars = Math.max(
    120,
    options?.toolOutputMaxChars ?? presetConfig.toolOutputMaxChars,
  );
  const deduplicateReads = options?.deduplicateFileReads ?? true;

  // Never mutate frozen prefix zones (Zone 0 / Zone 1 / explicit frozen or cached prefix).
  const mutableStart = findFrozenPrefixBoundary(messages);
  const frozenPrefix = messages.slice(0, mutableStart);
  const mutableMessages = messages.slice(mutableStart);

  if (mutableMessages.length === 0) {
    return {
      messages: [...messages],
      originalTokens,
      compressedTokens: originalTokens,
      tokensSaved: 0,
      droppedMessageCount: 0,
      deduplicatedReads: 0,
    };
  }

  const tailStart = Math.max(0, mutableMessages.length - tailKeepCount);
  const firstUserIdx = mutableMessages.findIndex((msg) => msg.role === "user");

  // Map latest file read index per path so superseded earlier reads can be tombstoned.
  const latestReadByPath = new Map<string, number>();
  if (deduplicateReads) {
    for (let i = 0; i < mutableMessages.length; i += 1) {
      const msg = mutableMessages[i]!;
      const path = extractFileReadPath(msg);
      if (path !== undefined) {
        latestReadByPath.set(path, i);
      }
    }
  }

  // Collect symbols referenced in tail or error anchors to preserve def-use anchors.
  const referencedInTailOrErrors = new Set<string>();
  for (let i = 0; i < mutableMessages.length; i += 1) {
    const msg = mutableMessages[i]!;
    if (i >= tailStart || isErrorAnchor(msg)) {
      for (const id of extractReferencedIdentifiers(extractMessageText(msg))) {
        referencedInTailOrErrors.add(id);
      }
    }
  }

  const keptToolCallIds = new Set<string>();
  const anchorFlags = mutableMessages.map((msg, idx) => {
    if (msg.frozen === true || msg.cacheControl !== undefined) return true;
    if (idx === firstUserIdx) return true;
    if (idx >= tailStart) return true;
    if (isErrorAnchor(msg)) return true;

    const defs = extractDefinedSymbols(extractMessageText(msg));
    if (defs.some((symbol) => referencedInTailOrErrors.has(symbol))) {
      return true;
    }
    return false;
  });

  // Preserve assistant tool_call messages when their corresponding tool result is anchored.
  for (let i = 0; i < mutableMessages.length; i += 1) {
    const msg = mutableMessages[i]!;
    if (anchorFlags[i] && msg.role === "tool" && msg.toolCallId) {
      keptToolCallIds.add(msg.toolCallId);
    }
  }
  for (let i = 0; i < mutableMessages.length; i += 1) {
    const msg = mutableMessages[i]!;
    if (msg.role === "assistant" && msg.toolCalls?.some((call) => keptToolCallIds.has(call.id))) {
      anchorFlags[i] = true;
    }
  }

  let deduplicatedReads = 0;
  let droppedMessageCount = 0;
  const compressedMutable: CanonicalMessage[] = [];

  for (let i = 0; i < mutableMessages.length; i += 1) {
    const msg = mutableMessages[i]!;
    const isFrozenMessage = msg.frozen === true || msg.cacheControl !== undefined;

    if (!isFrozenMessage && deduplicateReads) {
      const readPath = extractFileReadPath(msg);
      const latestIdx = readPath !== undefined ? latestReadByPath.get(readPath) : undefined;
      if (
        readPath !== undefined &&
        latestIdx !== undefined &&
        latestIdx > i &&
        !isErrorAnchor(msg)
      ) {
        deduplicatedReads += 1;
        const tombstone = `[Superseded read of ${readPath} omitted; latest version is preserved later in context]`;
        if (msg.role === "tool" && msg.toolCallId) {
          compressedMutable.push({
            ...msg,
            content: tombstone,
          });
        } else if (!presetConfig.dropMiddleNonAnchors) {
          compressedMutable.push({
            ...msg,
            content: tombstone,
          });
        } else {
          droppedMessageCount += 1;
        }
        continue;
      }
    }

    const isAnchor = anchorFlags[i] === true;
    const withinBudgetOverride =
      options?.targetMaxTokens !== undefined && originalTokens <= options.targetMaxTokens;

    if (
      !isFrozenMessage &&
      !isAnchor &&
      presetConfig.dropMiddleNonAnchors &&
      !withinBudgetOverride
    ) {
      droppedMessageCount += 1;
      continue;
    }

    if (!isFrozenMessage && (msg.role === "tool" || Array.isArray(msg.content))) {
      compressedMutable.push(truncateToolMessage(msg, toolOutputMaxChars));
    } else {
      compressedMutable.push(msg);
    }
  }

  const finalMessages = [...frozenPrefix, ...compressedMutable];
  const compressedTokens = estimateMessagesTokens(finalMessages);

  return {
    messages: finalMessages,
    originalTokens,
    compressedTokens,
    tokensSaved: Math.max(0, originalTokens - compressedTokens),
    droppedMessageCount,
    deduplicatedReads,
  };
}
