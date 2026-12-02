// @effect-diagnostics globalDate:off -- Pure routing utilities default to wall-clock only when callers omit explicit nowMs.
import {
  isAirgapAllowedRuntime,
  isLocalRuntime,
  type AiRoutingPolicy,
  type LocalAiRuntimeContract,
} from "@thesubject/intelligence";
import { evaluateCacheEconomicCost, type SessionAffinityStore } from "./cacheEconomic.ts";
import type { CircuitBreakerRegistry } from "./circuitBreaker.ts";
import type { ModelPricingEntry, PricingCatalog } from "./pricing.ts";
import type { TruthBandit } from "./truthBandit.ts";

export type AutoRouteProfile =
  | "auto/coding"
  | "auto/best"
  | "auto/fast"
  | "auto/cheap"
  | "auto/local"
  | "auto/reasoning";

export interface RouterCandidateCapabilities {
  readonly coding?: boolean | undefined;
  readonly reasoning?: boolean | undefined;
  readonly tools?: boolean | undefined;
  readonly vision?: boolean | undefined;
}

export interface RouterCandidate {
  readonly id: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly accountId?: string | undefined;
  readonly runtime: LocalAiRuntimeContract;
  readonly latencyMs?: number | undefined;
  readonly capabilities?: RouterCandidateCapabilities | undefined;
}

export interface RouterScoreWeights {
  readonly cacheAffinityWeight: number;
  readonly truthBanditWeight: number;
  readonly latencyWeight: number;
  readonly costWeight: number;
  readonly reliabilityWeight: number;
}

export interface ScoreRouteContext {
  readonly sessionId?: string | undefined;
  readonly repoKey?: string | undefined;
  readonly language?: string | undefined;
  readonly taskKind?: string | undefined;
  readonly estimatedInputTokens?: number | undefined;
  readonly estimatedOutputTokens?: number | undefined;
  readonly cachedPrefixTokens?: number | undefined;
  readonly requiresTools?: boolean | undefined;
  readonly requiresVision?: boolean | undefined;
  readonly requiresReasoning?: boolean | undefined;
  readonly banditMode?: "thompson" | "mean" | "ucb" | undefined;
  readonly nowMs?: number | undefined;
}

export interface ScoredCandidate {
  readonly candidate: RouterCandidate;
  readonly totalScore: number;
  readonly effectiveCostUsd: number;
  readonly truthScore: number;
  readonly reliabilityScore: number;
  readonly latencyScore: number;
  readonly costScore: number;
  readonly tierBonus: number;
  readonly isLocal: boolean;
  readonly isWarmCachePinned: boolean;
}

export interface ScoredRouteDecision {
  readonly selected: RouterCandidate;
  readonly ranked: ReadonlyArray<ScoredCandidate>;
  readonly profile: AutoRouteProfile | "explicit";
  readonly reason: string;
  readonly effectiveCostUsd: number;
  readonly cacheStickyUsed: boolean;
  readonly airgapped: boolean;
}

export interface ScoreAndRouteInput {
  readonly targetModel: string;
  readonly candidates: ReadonlyArray<RouterCandidate>;
  readonly policy?: Partial<AiRoutingPolicy> | undefined;
  readonly weights?: Partial<RouterScoreWeights> | undefined;
  readonly context?: ScoreRouteContext | undefined;
  readonly deps: {
    readonly pricing: PricingCatalog;
    readonly circuitBreaker: CircuitBreakerRegistry;
    readonly cacheAffinity?: SessionAffinityStore | undefined;
    readonly truthBandit?: TruthBandit | undefined;
    readonly random?: (() => number) | undefined;
  };
}

const DEFAULT_WEIGHTS: RouterScoreWeights = {
  cacheAffinityWeight: 0.25,
  truthBanditWeight: 0.3,
  latencyWeight: 0.15,
  costWeight: 0.15,
  reliabilityWeight: 0.15,
};

function isAutoProfile(model: string): model is AutoRouteProfile {
  return (
    model === "auto/coding" ||
    model === "auto/best" ||
    model === "auto/fast" ||
    model === "auto/cheap" ||
    model === "auto/local" ||
    model === "auto/reasoning"
  );
}

function getProfileWeights(
  profile: AutoRouteProfile | "explicit",
  overrides?: Partial<RouterScoreWeights>,
): RouterScoreWeights {
  let base = DEFAULT_WEIGHTS;
  if (profile === "auto/coding") {
    base = {
      cacheAffinityWeight: 0.25,
      truthBanditWeight: 0.38,
      latencyWeight: 0.12,
      costWeight: 0.1,
      reliabilityWeight: 0.15,
    };
  } else if (profile === "auto/best") {
    base = {
      cacheAffinityWeight: 0.2,
      truthBanditWeight: 0.4,
      latencyWeight: 0.1,
      costWeight: 0.05,
      reliabilityWeight: 0.25,
    };
  } else if (profile === "auto/fast") {
    base = {
      cacheAffinityWeight: 0.15,
      truthBanditWeight: 0.15,
      latencyWeight: 0.45,
      costWeight: 0.1,
      reliabilityWeight: 0.15,
    };
  } else if (profile === "auto/cheap") {
    base = {
      cacheAffinityWeight: 0.25,
      truthBanditWeight: 0.15,
      latencyWeight: 0.05,
      costWeight: 0.45,
      reliabilityWeight: 0.1,
    };
  } else if (profile === "auto/reasoning") {
    base = {
      cacheAffinityWeight: 0.2,
      truthBanditWeight: 0.4,
      latencyWeight: 0.05,
      costWeight: 0.1,
      reliabilityWeight: 0.25,
    };
  } else if (profile === "auto/local") {
    base = {
      cacheAffinityWeight: 0.2,
      truthBanditWeight: 0.25,
      latencyWeight: 0.3,
      costWeight: 0.05,
      reliabilityWeight: 0.2,
    };
  }
  return { ...base, ...overrides };
}

function fallbackPricing(candidate: RouterCandidate, isLocal: boolean): ModelPricingEntry {
  return {
    modelPattern: candidate.modelId,
    provider: candidate.providerId,
    inputPer1MTokensUsd: isLocal ? 0 : 2,
    outputPer1MTokensUsd: isLocal ? 0 : 8,
    cachedInputPer1MTokensUsd: isLocal ? 0 : 0.5,
    contextWindow: candidate.runtime.contextWindow,
    tier: isLocal ? "local" : "balanced",
  };
}

export function scoreAndRoute(input: ScoreAndRouteInput): ScoredRouteDecision | null {
  const nowMs = input.context?.nowMs ?? Date.now();
  const profile: AutoRouteProfile | "explicit" = isAutoProfile(input.targetModel)
    ? input.targetModel
    : "explicit";
  const policy = input.policy;
  const airgapped = policy?.airgapped === true || policy?.routingMode === "airgapped";
  const localOnly = airgapped || policy?.routingMode === "local-only" || profile === "auto/local";
  const remoteOnly = !airgapped && !localOnly && policy?.routingMode === "remote-only";

  const estimatedInputTokens = input.context?.estimatedInputTokens ?? 2000;
  const estimatedOutputTokens = input.context?.estimatedOutputTokens ?? 512;
  const cachedPrefixTokens = input.context?.cachedPrefixTokens ?? 0;

  const eligible: RouterCandidate[] = [];
  for (const candidate of input.candidates) {
    if (
      profile === "explicit" &&
      candidate.modelId !== input.targetModel &&
      candidate.id !== input.targetModel
    ) {
      continue;
    }

    const local = isLocalRuntime(candidate.runtime);
    if (airgapped && !isAirgapAllowedRuntime(candidate.runtime)) continue;
    if (localOnly && !local) continue;
    if (remoteOnly && local) continue;

    if (estimatedInputTokens > candidate.runtime.contextWindow) continue;
    if (input.context?.requiresTools && candidate.capabilities?.tools === false) continue;
    if (input.context?.requiresVision && candidate.capabilities?.vision === false) continue;
    if (
      (input.context?.requiresReasoning || profile === "auto/reasoning") &&
      candidate.capabilities?.reasoning === false
    ) {
      continue;
    }

    const accountKey = candidate.accountId ?? candidate.id;
    if (!input.deps.circuitBreaker.canAttempt(accountKey, nowMs)) continue;

    const circuit = input.deps.circuitBreaker.getState(accountKey, nowMs);
    const effectiveLatency = candidate.latencyMs ?? circuit.ewmaLatencyMs;
    if (
      policy?.maxLatencyMs !== undefined &&
      effectiveLatency !== null &&
      effectiveLatency !== undefined &&
      effectiveLatency > policy.maxLatencyMs
    ) {
      continue;
    }

    eligible.push(candidate);
  }

  if (eligible.length === 0) return null;

  const weights = getProfileWeights(profile, input.weights);
  const activePin =
    input.context?.sessionId && input.deps.cacheAffinity
      ? input.deps.cacheAffinity.getPin(input.context.sessionId, nowMs)
      : undefined;

  const evaluations = eligible.map((candidate) => {
    const local = isLocalRuntime(candidate.runtime);
    const accountKey = candidate.accountId ?? candidate.id;
    const circuit = input.deps.circuitBreaker.getState(accountKey, nowMs);
    const pricing =
      input.deps.pricing.lookup(candidate.modelId, candidate.providerId) ??
      fallbackPricing(candidate, local);
    const isWarmCachePinned = activePin?.candidateKey === candidate.id;

    const cacheEval = evaluateCacheEconomicCost({
      cachedPrefixTokens,
      uncachedInputTokens: Math.max(0, estimatedInputTokens - cachedPrefixTokens),
      expectedOutputTokens: estimatedOutputTokens,
      pricing,
      hasWarmCacheOnCandidate: isWarmCachePinned,
    });

    const truthScore = input.deps.truthBandit
      ? input.deps.truthBandit.sampleScore(
          {
            repoKey: input.context?.repoKey ?? "default",
            language: input.context?.language ?? "typescript",
            taskKind: input.context?.taskKind ?? "coding",
            providerModelKey: `${candidate.providerId}:${candidate.modelId}`,
          },
          {
            mode: input.context?.banditMode ?? "mean",
            ...(input.deps.random !== undefined ? { random: input.deps.random } : {}),
          },
        )
      : 0.5;

    const latencyMs = candidate.latencyMs ?? circuit.ewmaLatencyMs ?? 1000;
    const latencyScore = 1 / (1 + Math.max(0, latencyMs) / 1000);
    const reliabilityScore = circuit.ewmaSuccessRate;

    let tierBonus = 0;
    if (profile === "auto/best" || profile === "auto/reasoning") {
      if (pricing.tier === "frontier") tierBonus += 0.2;
      if (candidate.capabilities?.reasoning) tierBonus += 0.15;
    } else if (profile === "auto/coding") {
      if (candidate.capabilities?.coding) tierBonus += 0.12;
      if (pricing.tier === "balanced" || pricing.tier === "frontier") tierBonus += 0.08;
    } else if (profile === "auto/fast" && pricing.tier === "fast") {
      tierBonus += 0.15;
    } else if (profile === "auto/cheap" && (pricing.tier === "fast" || pricing.tier === "local")) {
      tierBonus += 0.1;
    }
    if (policy?.preferLocal && local && profile !== "auto/best" && profile !== "auto/reasoning") {
      tierBonus += 0.08;
    }

    return {
      candidate,
      local,
      isWarmCachePinned,
      effectiveCostUsd: cacheEval.effectiveCostUsd,
      truthScore,
      reliabilityScore,
      latencyScore,
      tierBonus,
    };
  });

  const maxCost = Math.max(1e-6, ...evaluations.map((e) => e.effectiveCostUsd));

  const ranked: ScoredCandidate[] = evaluations
    .map((entry) => {
      const costScore = 1 - entry.effectiveCostUsd / (maxCost * 1.1);
      const cacheStickyBoost = entry.isWarmCachePinned ? weights.cacheAffinityWeight : 0;
      const totalScore =
        weights.truthBanditWeight * entry.truthScore +
        weights.latencyWeight * entry.latencyScore +
        weights.costWeight * costScore +
        weights.reliabilityWeight * entry.reliabilityScore +
        cacheStickyBoost +
        entry.tierBonus;

      return {
        candidate: entry.candidate,
        totalScore,
        effectiveCostUsd: entry.effectiveCostUsd,
        truthScore: entry.truthScore,
        reliabilityScore: entry.reliabilityScore,
        latencyScore: entry.latencyScore,
        costScore,
        tierBonus: entry.tierBonus,
        isLocal: entry.local,
        isWarmCachePinned: entry.isWarmCachePinned,
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore);

  let selectedEntry = ranked[0]!;
  let cacheStickyUsed = selectedEntry.isWarmCachePinned;
  let reason =
    profile === "explicit"
      ? `routed explicit model ${input.targetModel}`
      : `scored ${profile} top candidate ${selectedEntry.candidate.providerId}:${selectedEntry.candidate.modelId}`;

  if (activePin && input.context?.sessionId && input.deps.cacheAffinity) {
    const pinnedEntry = ranked.find((entry) => entry.candidate.id === activePin.candidateKey);
    if (pinnedEntry && pinnedEntry.candidate.id !== selectedEntry.candidate.id) {
      const switchDecision = input.deps.cacheAffinity.shouldSwitchCandidate({
        sessionId: input.context.sessionId,
        pinnedCandidateHealthy: true,
        currentCandidateCostUsd: pinnedEntry.effectiveCostUsd,
        challengerCandidateCostUsd: selectedEntry.effectiveCostUsd,
        nowMs,
      });
      if (!switchDecision.shouldSwitch && profile === "auto/cheap") {
        selectedEntry = pinnedEntry;
        cacheStickyUsed = true;
        reason = switchDecision.reason;
      }
    }
  }

  if (input.context?.sessionId && input.deps.cacheAffinity) {
    input.deps.cacheAffinity.pin(
      input.context.sessionId,
      {
        candidateKey: selectedEntry.candidate.id,
        providerId: selectedEntry.candidate.providerId,
        modelId: selectedEntry.candidate.modelId,
        estimatedPrefixTokens: cachedPrefixTokens > 0 ? cachedPrefixTokens : estimatedInputTokens,
      },
      nowMs,
    );
  }

  if (airgapped) {
    reason = `${reason} (airgapped loopback enforced)`;
  }

  return {
    selected: selectedEntry.candidate,
    ranked,
    profile,
    reason,
    effectiveCostUsd: selectedEntry.effectiveCostUsd,
    cacheStickyUsed,
    airgapped,
  };
}
