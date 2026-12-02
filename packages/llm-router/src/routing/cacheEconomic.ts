// @effect-diagnostics globalDate:off -- Default wall-clock fallback when callers omit explicit nowMs.
import type { ModelPricingEntry } from "./pricing.ts";

export interface CacheEconomicInput {
  readonly cachedPrefixTokens: number;
  readonly uncachedInputTokens: number;
  readonly expectedOutputTokens: number;
  readonly pricing: ModelPricingEntry;
  readonly hasWarmCacheOnCandidate: boolean;
}

export interface CacheEconomicEvaluation {
  readonly effectiveCostUsd: number;
  readonly uncachedPrefixPenaltyUsd: number;
  readonly deltaCostUsd: number;
  readonly cacheSavingsUsd: number;
}

export interface SessionAffinityPin {
  readonly sessionId: string;
  readonly candidateKey: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly pinnedAtMs: number;
  readonly lastUsedAtMs: number;
  readonly estimatedPrefixTokens: number;
}

export interface SessionSwitchDecision {
  readonly shouldSwitch: boolean;
  readonly reason: string;
  readonly requiredSavingsThresholdUsd: number;
  readonly actualSavingsUsd: number;
}

export interface SessionAffinityStore {
  readonly getPin: (sessionId: string, nowMs?: number) => SessionAffinityPin | undefined;
  readonly pin: (
    sessionId: string,
    input: {
      readonly candidateKey: string;
      readonly providerId: string;
      readonly modelId: string;
      readonly estimatedPrefixTokens?: number | undefined;
    },
    nowMs?: number,
  ) => SessionAffinityPin;
  readonly unpin: (sessionId: string) => boolean;
  readonly shouldSwitchCandidate: (input: {
    readonly sessionId: string;
    readonly pinnedCandidateHealthy: boolean;
    readonly currentCandidateCostUsd: number;
    readonly challengerCandidateCostUsd: number;
    readonly switchThresholdRatio?: number | undefined;
    readonly nowMs?: number | undefined;
  }) => SessionSwitchDecision;
  readonly clear: () => void;
}

export function evaluateCacheEconomicCost(input: CacheEconomicInput): CacheEconomicEvaluation {
  const prefixTokens = Math.max(0, input.cachedPrefixTokens);
  const uncachedTokens = Math.max(0, input.uncachedInputTokens);
  const outputTokens = Math.max(0, input.expectedOutputTokens);

  const inputRate = input.pricing.inputPer1MTokensUsd;
  const cachedRate = input.pricing.cachedInputPer1MTokensUsd ?? inputRate;
  const cacheWriteRate = input.pricing.cacheWritePer1MTokensUsd ?? inputRate;
  const outputRate = input.pricing.outputPer1MTokensUsd;

  const warmPrefixCostUsd = (prefixTokens * cachedRate) / 1_000_000;
  const coldPrefixCostUsd = (prefixTokens * cacheWriteRate) / 1_000_000;
  const deltaCostUsd = (uncachedTokens * inputRate + outputTokens * outputRate) / 1_000_000;

  const uncachedPrefixPenaltyUsd = input.hasWarmCacheOnCandidate
    ? warmPrefixCostUsd
    : coldPrefixCostUsd;

  const fullUncachedPrefixCostUsd = (prefixTokens * inputRate) / 1_000_000;
  const cacheSavingsUsd = input.hasWarmCacheOnCandidate
    ? Math.max(0, fullUncachedPrefixCostUsd - warmPrefixCostUsd)
    : 0;

  return {
    effectiveCostUsd: uncachedPrefixPenaltyUsd + deltaCostUsd,
    uncachedPrefixPenaltyUsd,
    deltaCostUsd,
    cacheSavingsUsd,
  };
}

export function createSessionAffinityStore(options?: {
  readonly ttlMs?: number | undefined;
  readonly switchThresholdRatio?: number | undefined;
}): SessionAffinityStore {
  const ttlMs = options?.ttlMs ?? 300_000;
  const defaultSwitchThresholdRatio = options?.switchThresholdRatio ?? 0.15;
  const pins = new Map<string, SessionAffinityPin>();

  const getPin = (sessionId: string, nowMs = Date.now()): SessionAffinityPin | undefined => {
    const existing = pins.get(sessionId);
    if (!existing) return undefined;
    if (nowMs - existing.lastUsedAtMs > ttlMs) {
      pins.delete(sessionId);
      return undefined;
    }
    return existing;
  };

  return {
    getPin,
    pin(sessionId, input, nowMs = Date.now()) {
      const previous = getPin(sessionId, nowMs);
      const next: SessionAffinityPin = {
        sessionId,
        candidateKey: input.candidateKey,
        providerId: input.providerId,
        modelId: input.modelId,
        pinnedAtMs: previous?.candidateKey === input.candidateKey ? previous.pinnedAtMs : nowMs,
        lastUsedAtMs: nowMs,
        estimatedPrefixTokens: input.estimatedPrefixTokens ?? previous?.estimatedPrefixTokens ?? 0,
      };
      pins.set(sessionId, next);
      return next;
    },
    unpin(sessionId) {
      return pins.delete(sessionId);
    },
    shouldSwitchCandidate(input) {
      const nowMs = input.nowMs ?? Date.now();
      const pin = getPin(input.sessionId, nowMs);
      if (!pin) {
        return {
          shouldSwitch: true,
          reason: "no active session affinity pin",
          requiredSavingsThresholdUsd: 0,
          actualSavingsUsd: Math.max(
            0,
            input.currentCandidateCostUsd - input.challengerCandidateCostUsd,
          ),
        };
      }
      if (!input.pinnedCandidateHealthy) {
        return {
          shouldSwitch: true,
          reason: "pinned candidate is unhealthy or circuit-open",
          requiredSavingsThresholdUsd: 0,
          actualSavingsUsd: Math.max(
            0,
            input.currentCandidateCostUsd - input.challengerCandidateCostUsd,
          ),
        };
      }

      const thresholdRatio = input.switchThresholdRatio ?? defaultSwitchThresholdRatio;
      const requiredSavingsThresholdUsd = input.currentCandidateCostUsd * thresholdRatio;
      const actualSavingsUsd = input.currentCandidateCostUsd - input.challengerCandidateCostUsd;

      if (actualSavingsUsd > requiredSavingsThresholdUsd && actualSavingsUsd > 0) {
        return {
          shouldSwitch: true,
          reason: "challenger beats pinned candidate beyond switch threshold after prefix penalty",
          requiredSavingsThresholdUsd,
          actualSavingsUsd,
        };
      }

      return {
        shouldSwitch: false,
        reason: "retained sticky session cache pin within switch threshold",
        requiredSavingsThresholdUsd,
        actualSavingsUsd,
      };
    },
    clear() {
      pins.clear();
    },
  };
}
