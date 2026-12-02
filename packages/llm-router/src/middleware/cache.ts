// @effect-diagnostics globalDate:off -- Pure cache/idempotency utilities default to wall-clock only when callers omit explicit nowMs.
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { CanonicalChatRequest } from "../types.ts";

export interface CacheabilityCheck {
  readonly cacheable: boolean;
  readonly reason?: string | undefined;
}

export function isRequestCacheable(
  req: CanonicalChatRequest,
  options?: { readonly hasUncachedSecrets?: boolean | undefined },
): CacheabilityCheck {
  if (options?.hasUncachedSecrets === true) {
    return { cacheable: false, reason: "request contains unmasked or uncacheable secrets" };
  }
  if (req.stream === true) {
    return { cacheable: false, reason: "streaming responses are not cached" };
  }
  if (req.temperature !== 0 && req.seed === undefined) {
    return {
      cacheable: false,
      reason: "deterministic caching requires temperature === 0 or explicit seed",
    };
  }
  return { cacheable: true };
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (typeof value === "object" && value !== null) {
    const input = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) {
      const entry = input[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function computeRequestFingerprint(
  req: CanonicalChatRequest,
  options?: {
    readonly namespace?: string | undefined;
    readonly extraKeys?: Readonly<Record<string, unknown>> | undefined;
  },
): string {
  const payload = canonicalizeValue({
    namespace: options?.namespace ?? "llm-router/v1",
    model: req.model,
    system: req.system,
    messages: req.messages,
    tools: req.tools,
    toolChoice: req.toolChoice,
    temperature: req.temperature,
    topP: req.topP,
    topK: req.topK,
    maxTokens: req.maxTokens,
    stopSequences: req.stopSequences,
    seed: req.seed,
    thinking: req.thinking,
    responseFormat: req.responseFormat,
    ...(options?.extraKeys ? { extra: options.extraKeys } : {}),
  });
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(payload))));
}

export interface CachedResponseEntry<T> {
  readonly key: string;
  readonly value: T;
  readonly byteSize: number;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export interface ResponseCache<T> {
  readonly get: (key: string, nowMs?: number) => T | undefined;
  readonly set: (
    key: string,
    value: T,
    options?: { readonly ttlMs?: number; readonly nowMs?: number },
  ) => boolean;
  readonly delete: (key: string) => boolean;
  readonly clear: () => void;
  readonly stats: () => { readonly entries: number; readonly totalBytes: number };
}

export function createResponseCache<T>(options?: {
  readonly maxEntries?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly defaultTtlMs?: number | undefined;
}): ResponseCache<T> {
  const maxEntries = Math.max(1, options?.maxEntries ?? 512);
  const maxBytes = Math.max(1024, options?.maxBytes ?? 16 * 1024 * 1024);
  const defaultTtlMs = Math.max(1000, options?.defaultTtlMs ?? 300_000);
  const store = new Map<string, CachedResponseEntry<T>>();
  let totalBytes = 0;

  const evictEntry = (key: string): void => {
    const existing = store.get(key);
    if (!existing) return;
    totalBytes = Math.max(0, totalBytes - existing.byteSize);
    store.delete(key);
  };

  const pruneExpired = (nowMs: number): void => {
    for (const [key, entry] of store.entries()) {
      if (nowMs >= entry.expiresAtMs) {
        evictEntry(key);
      }
    }
  };

  return {
    get(key, nowMs = Date.now()) {
      const existing = store.get(key);
      if (!existing) return undefined;
      if (nowMs >= existing.expiresAtMs) {
        evictEntry(key);
        return undefined;
      }
      // Refresh LRU insertion order.
      store.delete(key);
      store.set(key, existing);
      return existing.value;
    },
    set(key, value, opts) {
      const nowMs = opts?.nowMs ?? Date.now();
      const ttlMs = opts?.ttlMs ?? defaultTtlMs;
      pruneExpired(nowMs);
      const serialized = JSON.stringify(value) ?? "";
      const byteSize = utf8ToBytes(serialized).byteLength;
      if (byteSize > maxBytes) {
        return false;
      }
      evictEntry(key);
      while (store.size >= maxEntries || totalBytes + byteSize > maxBytes) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        const oldest = store.get(oldestKey);
        if (oldest) {
          totalBytes = Math.max(0, totalBytes - oldest.byteSize);
        }
        store.delete(oldestKey);
      }
      store.set(key, {
        key,
        value,
        byteSize,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + ttlMs,
      });
      totalBytes += byteSize;
      return true;
    },
    delete(key) {
      const existed = store.has(key);
      evictEntry(key);
      return existed;
    },
    clear() {
      store.clear();
      totalBytes = 0;
    },
    stats() {
      return { entries: store.size, totalBytes };
    },
  };
}

export type IdempotencyStatus = "in_flight" | "completed" | "failed";

export interface IdempotencyRecord<T = unknown> {
  readonly key: string;
  readonly requestFingerprint: string;
  readonly status: IdempotencyStatus;
  readonly response?: T | undefined;
  readonly errorMessage?: string | undefined;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
}

export type IdempotencyAcquireResult<T = unknown> =
  | { readonly kind: "acquired"; readonly record: IdempotencyRecord<T> }
  | { readonly kind: "in_flight"; readonly record: IdempotencyRecord<T> }
  | { readonly kind: "replay"; readonly record: IdempotencyRecord<T> }
  | { readonly kind: "conflict"; readonly existingFingerprint: string };

export interface IdempotencyTracker<T = unknown> {
  readonly acquire: (
    key: string,
    requestFingerprint: string,
    nowMs?: number,
  ) => IdempotencyAcquireResult<T>;
  readonly complete: (key: string, response: T, nowMs?: number) => IdempotencyRecord<T> | undefined;
  readonly fail: (
    key: string,
    errorMessage: string,
    nowMs?: number,
  ) => IdempotencyRecord<T> | undefined;
  readonly get: (key: string, nowMs?: number) => IdempotencyRecord<T> | undefined;
  readonly delete: (key: string) => boolean;
  readonly prune: (nowMs?: number) => number;
}

export function createIdempotencyTracker<T = unknown>(options?: {
  readonly ttlMs?: number | undefined;
}): IdempotencyTracker<T> {
  const ttlMs = Math.max(1000, options?.ttlMs ?? 600_000);
  const records = new Map<string, IdempotencyRecord<T>>();

  const getValid = (key: string, nowMs: number): IdempotencyRecord<T> | undefined => {
    const existing = records.get(key);
    if (!existing) return undefined;
    if (nowMs >= existing.expiresAtMs) {
      records.delete(key);
      return undefined;
    }
    return existing;
  };

  return {
    acquire(key, requestFingerprint, nowMs = Date.now()) {
      const existing = getValid(key, nowMs);
      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint) {
          return { kind: "conflict", existingFingerprint: existing.requestFingerprint };
        }
        if (existing.status === "completed") {
          return { kind: "replay", record: existing };
        }
        if (existing.status === "in_flight") {
          return { kind: "in_flight", record: existing };
        }
        // Failed records allow re-acquisition with the same key & fingerprint.
      }
      const next: IdempotencyRecord<T> = {
        key,
        requestFingerprint,
        status: "in_flight",
        createdAtMs: nowMs,
        expiresAtMs: nowMs + ttlMs,
      };
      records.set(key, next);
      return { kind: "acquired", record: next };
    },
    complete(key, response, nowMs = Date.now()) {
      const existing = getValid(key, nowMs);
      if (!existing) return undefined;
      const updated: IdempotencyRecord<T> = {
        ...existing,
        status: "completed",
        response,
        expiresAtMs: nowMs + ttlMs,
      };
      records.set(key, updated);
      return updated;
    },
    fail(key, errorMessage, nowMs = Date.now()) {
      const existing = getValid(key, nowMs);
      if (!existing) return undefined;
      const updated: IdempotencyRecord<T> = {
        ...existing,
        status: "failed",
        errorMessage,
        expiresAtMs: nowMs + ttlMs,
      };
      records.set(key, updated);
      return updated;
    },
    get(key, nowMs = Date.now()) {
      return getValid(key, nowMs);
    },
    delete(key) {
      return records.delete(key);
    },
    prune(nowMs = Date.now()) {
      let removed = 0;
      for (const [key, entry] of records.entries()) {
        if (nowMs >= entry.expiresAtMs) {
          records.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
}
