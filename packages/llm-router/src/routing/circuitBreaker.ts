// @effect-diagnostics globalDate:off globalRandom:off -- Pure routing utilities default to wall-clock/PRNG only when callers omit deterministic time/random overrides.
import type { CanonicalErrorCategory } from "../types.ts";

export type CircuitState = "closed" | "open" | "half-open";

export type PoolSelectionStrategy =
  | "priority-fallback"
  | "weighted"
  | "round-robin"
  | "least-latency";

export interface FailureInput {
  readonly statusCode?: number | undefined;
  readonly errorCode?: string | undefined;
  readonly message?: string | undefined;
  readonly headers?: Readonly<Record<string, string>> | undefined;
}

export interface ClassifiedProviderError {
  readonly category: CanonicalErrorCategory;
  readonly retryAfterMs?: number | undefined;
  readonly quotaResetAtMs?: number | undefined;
  readonly shouldTripCircuit: boolean;
  readonly shouldRetryAnotherAccount: boolean;
  readonly recommendedCooldownMs: number;
}

export interface CircuitBreakerConfig {
  readonly failureThreshold: number;
  readonly halfOpenMaxProbes: number;
  readonly baseCooldownMs: number;
  readonly maxCooldownMs: number;
  readonly dailyQuotaCooldownMs: number;
  readonly billingCooldownMs: number;
  readonly authCooldownMs: number;
}

export interface CircuitAccountSnapshot {
  readonly accountKey: string;
  readonly state: CircuitState;
  readonly consecutiveFailures: number;
  readonly lastErrorCategory: CanonicalErrorCategory | null;
  readonly cooldownUntilMs: number | null;
  readonly quotaResetAtMs: number | null;
  readonly ewmaLatencyMs: number | null;
  readonly ewmaSuccessRate: number;
  readonly activeHalfOpenProbes: number;
}

export interface CircuitBreakerRegistry {
  readonly getState: (accountKey: string, nowMs?: number) => CircuitAccountSnapshot;
  readonly canAttempt: (accountKey: string, nowMs?: number) => boolean;
  readonly markProbeStarted: (accountKey: string, nowMs?: number) => boolean;
  readonly recordSuccess: (
    accountKey: string,
    latencyMs?: number,
    nowMs?: number,
  ) => CircuitAccountSnapshot;
  readonly recordFailure: (
    accountKey: string,
    failure: FailureInput,
    nowMs?: number,
  ) => CircuitAccountSnapshot;
  readonly reset: (accountKey?: string) => void;
  readonly listStates: (nowMs?: number) => ReadonlyArray<CircuitAccountSnapshot>;
}

export interface PoolAccount {
  readonly id: string;
  readonly providerId: string;
  readonly weight?: number | undefined;
  readonly priority?: number | undefined;
  readonly enabled?: boolean | undefined;
  readonly ewmaLatencyMs?: number | undefined;
}

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 3,
  halfOpenMaxProbes: 1,
  baseCooldownMs: 15_000,
  maxCooldownMs: 300_000,
  dailyQuotaCooldownMs: 3_600_000,
  billingCooldownMs: 86_400_000,
  authCooldownMs: 3_600_000,
};

function getHeaderCaseInsensitive(
  headers: Readonly<Record<string, string>> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

function parseDurationTokenMs(raw: string): number | undefined {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return undefined;
    // Heuristic: values > 1_000_000_000 are Unix epoch seconds; > 1_000_000_000_000 are epoch ms.
    return undefined;
  }

  let totalMs = 0;
  let matched = false;
  const pattern = /(\d+(?:\.\d+)?)(ms|s|m|h|d)/g;
  let match: RegExpExecArray | null = pattern.exec(trimmed);
  while (match !== null) {
    matched = true;
    const amount = Number(match[1]);
    const unit = match[2];
    if (unit === "ms") totalMs += amount;
    else if (unit === "s") totalMs += amount * 1_000;
    else if (unit === "m") totalMs += amount * 60_000;
    else if (unit === "h") totalMs += amount * 3_600_000;
    else if (unit === "d") totalMs += amount * 86_400_000;
    match = pattern.exec(trimmed);
  }
  return matched ? Math.ceil(totalMs) : undefined;
}

export function parseRetryHeaders(
  headers: Readonly<Record<string, string>> | undefined,
  nowMs = Date.now(),
): { readonly retryAfterMs?: number | undefined; readonly quotaResetAtMs?: number | undefined } {
  if (!headers) return {};

  const retryAfterMsRaw = getHeaderCaseInsensitive(headers, "retry-after-ms");
  if (retryAfterMsRaw !== undefined) {
    const parsed = Number(retryAfterMsRaw.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      return { retryAfterMs: Math.ceil(parsed), quotaResetAtMs: nowMs + Math.ceil(parsed) };
    }
  }

  const retryAfterRaw = getHeaderCaseInsensitive(headers, "retry-after");
  if (retryAfterRaw !== undefined) {
    const trimmed = retryAfterRaw.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const secs = Number(trimmed);
      if (Number.isFinite(secs) && secs >= 0) {
        const ms = Math.ceil(secs * 1_000);
        return { retryAfterMs: ms, quotaResetAtMs: nowMs + ms };
      }
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      const ms = Math.max(0, parsedDate - nowMs);
      return { retryAfterMs: ms, quotaResetAtMs: parsedDate };
    }
  }

  const resetCandidates = [
    getHeaderCaseInsensitive(headers, "x-ratelimit-reset-requests"),
    getHeaderCaseInsensitive(headers, "x-ratelimit-reset-tokens"),
    getHeaderCaseInsensitive(headers, "x-ratelimit-reset"),
    getHeaderCaseInsensitive(headers, "anthropic-ratelimit-unified-reset"),
  ];

  for (const raw of resetCandidates) {
    if (!raw) continue;
    const trimmed = raw.trim();
    const durationMs = parseDurationTokenMs(trimmed);
    if (durationMs !== undefined) {
      return { retryAfterMs: durationMs, quotaResetAtMs: nowMs + durationMs };
    }
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num)) continue;
      if (num > 1_000_000_000_000) {
        return { retryAfterMs: Math.max(0, num - nowMs), quotaResetAtMs: num };
      }
      if (num > 1_000_000_000) {
        const epochMs = Math.ceil(num * 1_000);
        return { retryAfterMs: Math.max(0, epochMs - nowMs), quotaResetAtMs: epochMs };
      }
      const ms = Math.ceil(num * 1_000);
      return { retryAfterMs: ms, quotaResetAtMs: nowMs + ms };
    }
    const isoMs = Date.parse(trimmed);
    if (Number.isFinite(isoMs)) {
      return { retryAfterMs: Math.max(0, isoMs - nowMs), quotaResetAtMs: isoMs };
    }
  }

  return {};
}

export function classifyProviderFailure(
  input: FailureInput,
  nowMs = Date.now(),
): ClassifiedProviderError {
  const status = input.statusCode;
  const code = (input.errorCode ?? "").toLowerCase();
  const msg = (input.message ?? "").toLowerCase();
  const combined = `${code} ${msg}`;
  const parsedHeaders = parseRetryHeaders(input.headers, nowMs);

  const isContextOverflow =
    combined.includes("context_length_exceeded") ||
    combined.includes("context length") ||
    combined.includes("maximum context") ||
    combined.includes("prompt is too long") ||
    combined.includes("too many tokens") ||
    combined.includes("token limit") ||
    status === 413;

  if (isContextOverflow) {
    return {
      category: "context_overflow",
      shouldTripCircuit: false,
      shouldRetryAnotherAccount: false,
      recommendedCooldownMs: 0,
    };
  }

  const isBillingExhausted =
    status === 402 ||
    combined.includes("insufficient_quota") ||
    combined.includes("billing") ||
    combined.includes("credit balance") ||
    combined.includes("exceeded your current quota") ||
    combined.includes("payment required") ||
    combined.includes("account deactivated");

  if (isBillingExhausted) {
    return {
      category: "billing_exhausted",
      ...(parsedHeaders.retryAfterMs !== undefined
        ? { retryAfterMs: parsedHeaders.retryAfterMs }
        : {}),
      ...(parsedHeaders.quotaResetAtMs !== undefined
        ? { quotaResetAtMs: parsedHeaders.quotaResetAtMs }
        : {}),
      shouldTripCircuit: true,
      shouldRetryAnotherAccount: true,
      recommendedCooldownMs: parsedHeaders.retryAfterMs ?? DEFAULT_CONFIG.billingCooldownMs,
    };
  }

  const isAuthError =
    status === 401 ||
    status === 403 ||
    combined.includes("invalid_api_key") ||
    combined.includes("invalid api key") ||
    combined.includes("unauthorized") ||
    combined.includes("authentication") ||
    combined.includes("expired token") ||
    combined.includes("invalid_grant");

  if (isAuthError) {
    return {
      category: "auth_error",
      shouldTripCircuit: true,
      shouldRetryAnotherAccount: true,
      recommendedCooldownMs: DEFAULT_CONFIG.authCooldownMs,
    };
  }

  const isDailyQuota =
    combined.includes("daily quota") ||
    combined.includes("daily limit") ||
    combined.includes("requests per day") ||
    combined.includes("rpd") ||
    combined.includes("quota exceeded for today") ||
    (parsedHeaders.retryAfterMs !== undefined && parsedHeaders.retryAfterMs >= 3_600_000);

  if (isDailyQuota) {
    return {
      category: "daily_quota",
      ...(parsedHeaders.retryAfterMs !== undefined
        ? { retryAfterMs: parsedHeaders.retryAfterMs }
        : {}),
      ...(parsedHeaders.quotaResetAtMs !== undefined
        ? { quotaResetAtMs: parsedHeaders.quotaResetAtMs }
        : {}),
      shouldTripCircuit: true,
      shouldRetryAnotherAccount: true,
      recommendedCooldownMs: parsedHeaders.retryAfterMs ?? DEFAULT_CONFIG.dailyQuotaCooldownMs,
    };
  }

  const isTransientRpm =
    status === 429 ||
    combined.includes("rate_limit") ||
    combined.includes("rate limit") ||
    combined.includes("too many requests") ||
    combined.includes("requests per min") ||
    combined.includes("tokens per min");

  if (isTransientRpm) {
    return {
      category: "transient_rpm",
      ...(parsedHeaders.retryAfterMs !== undefined
        ? { retryAfterMs: parsedHeaders.retryAfterMs }
        : {}),
      ...(parsedHeaders.quotaResetAtMs !== undefined
        ? { quotaResetAtMs: parsedHeaders.quotaResetAtMs }
        : {}),
      shouldTripCircuit: true,
      shouldRetryAnotherAccount: true,
      recommendedCooldownMs: parsedHeaders.retryAfterMs ?? DEFAULT_CONFIG.baseCooldownMs,
    };
  }

  return {
    category: "server_error",
    ...(parsedHeaders.retryAfterMs !== undefined
      ? { retryAfterMs: parsedHeaders.retryAfterMs }
      : {}),
    ...(parsedHeaders.quotaResetAtMs !== undefined
      ? { quotaResetAtMs: parsedHeaders.quotaResetAtMs }
      : {}),
    shouldTripCircuit: true,
    shouldRetryAnotherAccount: true,
    recommendedCooldownMs: parsedHeaders.retryAfterMs ?? DEFAULT_CONFIG.baseCooldownMs,
  };
}

interface InternalCircuitState {
  state: CircuitState;
  consecutiveFailures: number;
  lastErrorCategory: CanonicalErrorCategory | null;
  cooldownUntilMs: number | null;
  quotaResetAtMs: number | null;
  ewmaLatencyMs: number | null;
  ewmaSuccessRate: number;
  activeHalfOpenProbes: number;
}

export function createCircuitBreakerRegistry(
  overrides?: Partial<CircuitBreakerConfig>,
): CircuitBreakerRegistry {
  const config: CircuitBreakerConfig = { ...DEFAULT_CONFIG, ...overrides };
  const accounts = new Map<string, InternalCircuitState>();

  const getOrCreate = (accountKey: string): InternalCircuitState => {
    const existing = accounts.get(accountKey);
    if (existing) return existing;
    const initial: InternalCircuitState = {
      state: "closed",
      consecutiveFailures: 0,
      lastErrorCategory: null,
      cooldownUntilMs: null,
      quotaResetAtMs: null,
      ewmaLatencyMs: null,
      ewmaSuccessRate: 1,
      activeHalfOpenProbes: 0,
    };
    accounts.set(accountKey, initial);
    return initial;
  };

  const refreshState = (entry: InternalCircuitState, nowMs: number): void => {
    if (
      entry.state === "open" &&
      entry.cooldownUntilMs !== null &&
      nowMs >= entry.cooldownUntilMs
    ) {
      entry.state = "half-open";
      entry.activeHalfOpenProbes = 0;
    }
  };

  const toSnapshot = (accountKey: string, entry: InternalCircuitState): CircuitAccountSnapshot => ({
    accountKey,
    state: entry.state,
    consecutiveFailures: entry.consecutiveFailures,
    lastErrorCategory: entry.lastErrorCategory,
    cooldownUntilMs: entry.cooldownUntilMs,
    quotaResetAtMs: entry.quotaResetAtMs,
    ewmaLatencyMs: entry.ewmaLatencyMs,
    ewmaSuccessRate: entry.ewmaSuccessRate,
    activeHalfOpenProbes: entry.activeHalfOpenProbes,
  });

  const canAttempt = (accountKey: string, nowMs = Date.now()): boolean => {
    const entry = getOrCreate(accountKey);
    refreshState(entry, nowMs);
    if (entry.state === "closed") return true;
    if (entry.state === "half-open") {
      return entry.activeHalfOpenProbes < config.halfOpenMaxProbes;
    }
    return false;
  };

  return {
    getState(accountKey, nowMs = Date.now()) {
      const entry = getOrCreate(accountKey);
      refreshState(entry, nowMs);
      return toSnapshot(accountKey, entry);
    },
    canAttempt,
    markProbeStarted(accountKey, nowMs = Date.now()) {
      const entry = getOrCreate(accountKey);
      refreshState(entry, nowMs);
      if (entry.state === "closed") return true;
      if (entry.state === "half-open" && entry.activeHalfOpenProbes < config.halfOpenMaxProbes) {
        entry.activeHalfOpenProbes += 1;
        return true;
      }
      return false;
    },
    recordSuccess(accountKey, latencyMs, nowMs = Date.now()) {
      const entry = getOrCreate(accountKey);
      refreshState(entry, nowMs);
      entry.state = "closed";
      entry.consecutiveFailures = 0;
      entry.lastErrorCategory = null;
      entry.cooldownUntilMs = null;
      entry.quotaResetAtMs = null;
      entry.activeHalfOpenProbes = 0;
      entry.ewmaSuccessRate = entry.ewmaSuccessRate * 0.8 + 0.2;
      if (latencyMs !== undefined && Number.isFinite(latencyMs) && latencyMs >= 0) {
        entry.ewmaLatencyMs =
          entry.ewmaLatencyMs === null ? latencyMs : entry.ewmaLatencyMs * 0.7 + latencyMs * 0.3;
      }
      return toSnapshot(accountKey, entry);
    },
    recordFailure(accountKey, failure, nowMs = Date.now()) {
      const entry = getOrCreate(accountKey);
      refreshState(entry, nowMs);
      const classified = classifyProviderFailure(failure, nowMs);
      entry.lastErrorCategory = classified.category;

      if (!classified.shouldTripCircuit) {
        // Request-specific errors (like context_overflow) should not poison provider health.
        return toSnapshot(accountKey, entry);
      }

      entry.consecutiveFailures += 1;
      entry.ewmaSuccessRate = entry.ewmaSuccessRate * 0.8;
      entry.activeHalfOpenProbes = Math.max(0, entry.activeHalfOpenProbes - 1);

      const immediateOpen =
        classified.category === "billing_exhausted" ||
        classified.category === "auth_error" ||
        classified.category === "daily_quota" ||
        classified.retryAfterMs !== undefined ||
        entry.state === "half-open";

      if (immediateOpen || entry.consecutiveFailures >= config.failureThreshold) {
        entry.state = "open";
        const exponent = Math.max(0, entry.consecutiveFailures - 1);
        const backoffMs = Math.min(config.maxCooldownMs, config.baseCooldownMs * 2 ** exponent);
        const cooldownMs =
          classified.category === "billing_exhausted"
            ? config.billingCooldownMs
            : classified.category === "auth_error"
              ? config.authCooldownMs
              : classified.category === "daily_quota"
                ? Math.max(config.dailyQuotaCooldownMs, classified.recommendedCooldownMs)
                : Math.max(backoffMs, classified.recommendedCooldownMs);
        entry.cooldownUntilMs = nowMs + cooldownMs;
        entry.quotaResetAtMs = classified.quotaResetAtMs ?? entry.cooldownUntilMs;
      }

      return toSnapshot(accountKey, entry);
    },
    reset(accountKey) {
      if (accountKey !== undefined) {
        accounts.delete(accountKey);
        return;
      }
      accounts.clear();
    },
    listStates(nowMs = Date.now()) {
      const list: CircuitAccountSnapshot[] = [];
      for (const [key, entry] of accounts.entries()) {
        refreshState(entry, nowMs);
        list.push(toSnapshot(key, entry));
      }
      return list;
    },
  };
}

export interface AccountPoolSelector {
  readonly select: (
    accounts: ReadonlyArray<PoolAccount>,
    options?: {
      readonly strategy?: PoolSelectionStrategy | undefined;
      readonly poolKey?: string | undefined;
      readonly nowMs?: number | undefined;
      readonly randomValue?: number | undefined;
    },
  ) => PoolAccount | null;
}

export function createAccountPoolSelector(registry: CircuitBreakerRegistry): AccountPoolSelector {
  const roundRobinCursor = new Map<string, number>();

  return {
    select(accounts, options) {
      const nowMs = options?.nowMs ?? Date.now();
      const strategy = options?.strategy ?? "priority-fallback";
      const poolKey = options?.poolKey ?? "default";

      const eligible = accounts.filter(
        (account) => account.enabled !== false && registry.canAttempt(account.id, nowMs),
      );
      if (eligible.length === 0) return null;

      if (strategy === "priority-fallback") {
        const sorted = [...eligible].sort((a, b) => {
          const pa = a.priority ?? 100;
          const pb = b.priority ?? 100;
          if (pa !== pb) return pa - pb;
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
        return sorted[0] ?? null;
      }

      if (strategy === "least-latency") {
        const sorted = [...eligible].sort((a, b) => {
          const la =
            a.ewmaLatencyMs ??
            registry.getState(a.id, nowMs).ewmaLatencyMs ??
            Number.MAX_SAFE_INTEGER;
          const lb =
            b.ewmaLatencyMs ??
            registry.getState(b.id, nowMs).ewmaLatencyMs ??
            Number.MAX_SAFE_INTEGER;
          if (la !== lb) return la - lb;
          return (a.priority ?? 100) - (b.priority ?? 100);
        });
        return sorted[0] ?? null;
      }

      if (strategy === "round-robin") {
        const cursor = roundRobinCursor.get(poolKey) ?? 0;
        const selected = eligible[cursor % eligible.length] ?? null;
        roundRobinCursor.set(poolKey, (cursor + 1) % eligible.length);
        return selected;
      }

      // weighted
      const totalWeight = eligible.reduce(
        (sum, account) => sum + Math.max(0.01, account.weight ?? 1),
        0,
      );
      const r =
        Math.max(0, Math.min(0.999999, options?.randomValue ?? Math.random())) * totalWeight;
      let acc = 0;
      for (const account of eligible) {
        acc += Math.max(0.01, account.weight ?? 1);
        if (r < acc) return account;
      }
      return eligible[eligible.length - 1] ?? null;
    },
  };
}
