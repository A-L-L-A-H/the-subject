import type { LocalAiRuntimeContract } from "@thesubject/intelligence";
import { describe, expect, it } from "vite-plus/test";
import { createPricingCatalog } from "./pricing.ts";
import {
  classifyProviderFailure,
  createAccountPoolSelector,
  createCircuitBreakerRegistry,
  parseRetryHeaders,
} from "./circuitBreaker.ts";
import { createSessionAffinityStore, evaluateCacheEconomicCost } from "./cacheEconomic.ts";
import { createTruthBandit } from "./truthBandit.ts";
import { inferModelFamily, scoreAndRoute, type RouterCandidate } from "./scorer.ts";

const FIXED_NOW = 1_700_000_000_000;

describe("pricing catalog", () => {
  it("matches bundled models, applies overrides, and calculates cached/reasoning cost", () => {
    const catalog = createPricingCatalog([
      {
        modelPattern: "custom-coder",
        provider: "openai",
        inputPer1MTokensUsd: 10,
        outputPer1MTokensUsd: 20,
        cachedInputPer1MTokensUsd: 1,
        contextWindow: 128_000,
        tier: "frontier",
      },
    ]);

    expect(catalog.getContextWindow("claude-sonnet-4-5", "anthropic")).toBe(200_000);
    expect(catalog.getContextWindow("custom-coder-v2", "openai")).toBe(128_000);

    const cost = catalog.estimateCostUsd(
      "claude-sonnet-4-5",
      {
        inputTokens: 1_000_000,
        cachedInputTokens: 800_000,
        cacheCreationTokens: 100_000,
        outputTokens: 100_000,
      },
      "anthropic",
    );
    // Non-cached input: 200k * 3/1M = 0.60; cached: 800k * 0.3/1M = 0.24; write: 100k * 3.75/1M = 0.375; output: 100k * 15/1M = 1.50
    expect(cost.totalCostUsd).toBeCloseTo(2.715, 5);
  });
});

describe("circuitBreaker & semantic quota taxonomy", () => {
  it("classifies failure taxonomy and parses Retry-After / ratelimit headers", () => {
    expect(parseRetryHeaders({ "Retry-After": "12" }, FIXED_NOW).retryAfterMs).toBe(12_000);
    expect(
      parseRetryHeaders({ "x-ratelimit-reset-requests": "1m30s" }, FIXED_NOW).retryAfterMs,
    ).toBe(90_000);

    const overflow = classifyProviderFailure({
      statusCode: 400,
      message: "maximum context length exceeded",
    });
    expect(overflow.category).toBe("context_overflow");
    expect(overflow.shouldTripCircuit).toBe(false);

    const rpm = classifyProviderFailure({
      statusCode: 429,
      message: "Rate limit exceeded: requests per min",
      headers: { "retry-after-ms": "2500" },
    });
    expect(rpm.category).toBe("transient_rpm");
    expect(rpm.retryAfterMs).toBe(2500);

    const daily = classifyProviderFailure({
      statusCode: 429,
      message: "Daily quota exceeded for today",
    });
    expect(daily.category).toBe("daily_quota");

    const billing = classifyProviderFailure({
      statusCode: 402,
      errorCode: "insufficient_quota",
    });
    expect(billing.category).toBe("billing_exhausted");

    const auth = classifyProviderFailure({
      statusCode: 401,
      message: "Invalid API key",
    });
    expect(auth.category).toBe("auth_error");
  });

  it("transitions closed -> open -> half-open -> closed and does not trip on context_overflow", () => {
    const registry = createCircuitBreakerRegistry({ failureThreshold: 2, baseCooldownMs: 10_000 });

    // context_overflow leaves circuit closed
    const afterOverflow = registry.recordFailure(
      "acct-1",
      { statusCode: 400, message: "context length exceeded" },
      FIXED_NOW,
    );
    expect(afterOverflow.state).toBe("closed");

    // 2 server errors trip circuit open
    registry.recordFailure("acct-1", { statusCode: 503, message: "unavailable" }, FIXED_NOW);
    const opened = registry.recordFailure(
      "acct-1",
      { statusCode: 503, message: "unavailable" },
      FIXED_NOW + 100,
    );
    expect(opened.state).toBe("open");
    expect(registry.canAttempt("acct-1", FIXED_NOW + 5_000)).toBe(false);

    // After cooldown expires, transitions to half-open and allows single probe
    expect(registry.canAttempt("acct-1", FIXED_NOW + 25_000)).toBe(true);
    expect(registry.getState("acct-1", FIXED_NOW + 25_000).state).toBe("half-open");
    expect(registry.markProbeStarted("acct-1", FIXED_NOW + 25_000)).toBe(true);
    expect(registry.canAttempt("acct-1", FIXED_NOW + 25_000)).toBe(false);

    const closed = registry.recordSuccess("acct-1", 120, FIXED_NOW + 25_100);
    expect(closed.state).toBe("closed");
    expect(closed.ewmaLatencyMs).toBe(120);
  });

  it("selects across multi-account pools with priority, round-robin, least-latency, and weighted strategies", () => {
    const registry = createCircuitBreakerRegistry();
    registry.recordFailure("b", { statusCode: 401, message: "unauthorized" }, FIXED_NOW);
    const selector = createAccountPoolSelector(registry);
    const accounts = [
      { id: "a", providerId: "openai", priority: 2, weight: 1, ewmaLatencyMs: 300 },
      { id: "b", providerId: "openai", priority: 1, weight: 10, ewmaLatencyMs: 50 },
      { id: "c", providerId: "openai", priority: 3, weight: 3, ewmaLatencyMs: 120 },
    ];

    expect(selector.select(accounts, { strategy: "priority-fallback", nowMs: FIXED_NOW })?.id).toBe(
      "a",
    );
    expect(selector.select(accounts, { strategy: "least-latency", nowMs: FIXED_NOW })?.id).toBe(
      "c",
    );
    expect(
      selector.select(accounts, { strategy: "round-robin", poolKey: "p1", nowMs: FIXED_NOW })?.id,
    ).toBe("a");
    expect(
      selector.select(accounts, { strategy: "round-robin", poolKey: "p1", nowMs: FIXED_NOW })?.id,
    ).toBe("c");
    expect(
      selector.select(accounts, { strategy: "weighted", randomValue: 0.9, nowMs: FIXED_NOW })?.id,
    ).toBe("c");
  });
});

describe("cacheEconomic & truthBandit & scorer", () => {
  it("guards sticky session pins against minor price deltas after uncached prefix penalty", () => {
    const catalog = createPricingCatalog();
    const sonnet = catalog.lookup("claude-sonnet-4-5", "anthropic")!;
    const warm = evaluateCacheEconomicCost({
      cachedPrefixTokens: 100_000,
      uncachedInputTokens: 1_000,
      expectedOutputTokens: 500,
      pricing: sonnet,
      hasWarmCacheOnCandidate: true,
    });
    const cold = evaluateCacheEconomicCost({
      cachedPrefixTokens: 100_000,
      uncachedInputTokens: 1_000,
      expectedOutputTokens: 500,
      pricing: sonnet,
      hasWarmCacheOnCandidate: false,
    });
    expect(warm.effectiveCostUsd).toBeLessThan(cold.effectiveCostUsd);
    expect(warm.cacheSavingsUsd).toBeGreaterThan(0);

    const store = createSessionAffinityStore({ ttlMs: 300_000, switchThresholdRatio: 0.15 });
    store.pin(
      "sess-1",
      { candidateKey: "cand-a", providerId: "anthropic", modelId: "claude-sonnet-4-5" },
      FIXED_NOW,
    );
    expect(
      store.shouldSwitchCandidate({
        sessionId: "sess-1",
        pinnedCandidateHealthy: true,
        currentCandidateCostUsd: 0.1,
        challengerCandidateCostUsd: 0.09,
        nowMs: FIXED_NOW + 1000,
      }).shouldSwitch,
    ).toBe(false);
    expect(
      store.shouldSwitchCandidate({
        sessionId: "sess-1",
        pinnedCandidateHealthy: true,
        currentCandidateCostUsd: 0.1,
        challengerCandidateCostUsd: 0.05,
        nowMs: FIXED_NOW + 1000,
      }).shouldSwitch,
    ).toBe(true);
  });

  it("updates truth bandit Beta-Bernoulli & EWMA scores from deterministic signals", () => {
    const bandit = createTruthBandit();
    const goodKey = {
      repoKey: "the-subject",
      language: "typescript",
      taskKind: "coding",
      providerModelKey: "anthropic:claude-sonnet-4-5",
    };
    const badKey = {
      ...goodKey,
      providerModelKey: "openai:gpt-4o-mini",
    };

    bandit.recordOutcome(goodKey, "compile_pass", { nowMs: FIXED_NOW });
    bandit.recordOutcome(goodKey, "test_pass", { nowMs: FIXED_NOW + 10 });
    bandit.recordOutcome(badKey, "compile_fail", { nowMs: FIXED_NOW });
    bandit.recordOutcome(badKey, "revert", { nowMs: FIXED_NOW + 10 });

    const goodScore = bandit.sampleScore(goodKey, { mode: "mean" });
    const badScore = bandit.sampleScore(badKey, { mode: "mean" });
    expect(goodScore).toBeGreaterThan(badScore);

    const thompson = bandit.sampleScore(goodKey, { mode: "thompson", random: () => 0.42 });
    expect(thompson).toBeGreaterThan(0);
    expect(thompson).toBeLessThanOrEqual(1);

    const exported = bandit.exportState();
    const restored = createTruthBandit();
    restored.importState(exported);
    expect(restored.getStats(badKey).reverts).toBe(1);
  });

  it("composes @thesubject/intelligence airgap rules with truth bandit, circuit breakers, and pricing", () => {
    const pricing = createPricingCatalog();
    const circuitBreaker = createCircuitBreakerRegistry();
    const truthBandit = createTruthBandit();
    const cacheAffinity = createSessionAffinityStore();

    const localRuntime: LocalAiRuntimeContract = {
      id: "ollama-local",
      provider: "ollama",
      modelId: "qwen2.5-coder:7b",
      endpointUrl: "http://127.0.0.1:11434",
      supportsStreaming: true,
      contextWindow: 32_768,
    };
    const spoofedLanRuntime: LocalAiRuntimeContract = {
      id: "lan-spoof",
      provider: "ollama",
      modelId: "llama3.3:70b",
      endpointUrl: "http://192.168.1.50:11434",
      supportsStreaming: true,
      contextWindow: 131_072,
      locality: "local",
    };
    const remoteSonnet: LocalAiRuntimeContract = {
      id: "anthropic-sonnet",
      provider: "anthropic",
      modelId: "claude-sonnet-4-5",
      endpointUrl: "https://api.anthropic.com/v1",
      supportsStreaming: true,
      contextWindow: 200_000,
      locality: "remote",
    };
    const remoteFlash: LocalAiRuntimeContract = {
      id: "gemini-flash",
      provider: "gemini",
      modelId: "gemini-2.5-flash",
      endpointUrl: "https://generativelanguage.googleapis.com",
      supportsStreaming: true,
      contextWindow: 1_048_576,
      locality: "remote",
    };

    const candidates: RouterCandidate[] = [
      {
        id: "cand-local",
        providerId: "ollama",
        modelId: "qwen2.5-coder:7b",
        runtime: localRuntime,
        latencyMs: 90,
        capabilities: { coding: true, tools: true },
      },
      {
        id: "cand-spoof",
        providerId: "ollama",
        modelId: "llama3.3:70b",
        runtime: spoofedLanRuntime,
        latencyMs: 50,
        capabilities: { coding: true, tools: true },
      },
      {
        id: "cand-sonnet",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
        runtime: remoteSonnet,
        latencyMs: 420,
        capabilities: { coding: true, reasoning: true, tools: true },
      },
      {
        id: "cand-flash",
        providerId: "gemini",
        modelId: "gemini-2.5-flash",
        runtime: remoteFlash,
        latencyMs: 110,
        capabilities: { coding: true, tools: true, reasoning: false },
      },
    ];

    // Airgapped mode rejects both remote and spoofed-LAN runtimes, selecting loopback local only.
    const airgapDecision = scoreAndRoute({
      targetModel: "auto/coding",
      candidates,
      policy: { airgapped: true },
      context: { nowMs: FIXED_NOW },
      deps: { pricing, circuitBreaker, cacheAffinity, truthBandit },
    });
    expect(airgapDecision?.selected.id).toBe("cand-local");
    expect(airgapDecision?.airgapped).toBe(true);

    // Truth bandit rewards Sonnet on coding tasks -> auto/coding selects Sonnet.
    truthBandit.recordOutcome(
      {
        repoKey: "app",
        language: "ts",
        taskKind: "coding",
        providerModelKey: "anthropic:claude-sonnet-4-5",
      },
      "test_pass",
      { nowMs: FIXED_NOW },
    );
    truthBandit.recordOutcome(
      {
        repoKey: "app",
        language: "ts",
        taskKind: "coding",
        providerModelKey: "gemini:gemini-2.5-flash",
      },
      "compile_fail",
      { nowMs: FIXED_NOW },
    );

    const codingDecision = scoreAndRoute({
      targetModel: "auto/coding",
      candidates,
      policy: { routingMode: "remote-only" },
      context: {
        sessionId: "s-code",
        repoKey: "app",
        language: "ts",
        taskKind: "coding",
        nowMs: FIXED_NOW,
      },
      deps: { pricing, circuitBreaker, cacheAffinity, truthBandit },
    });
    expect(codingDecision?.selected.id).toBe("cand-sonnet");

    // auto/fast favors low latency Flash.
    const fastDecision = scoreAndRoute({
      targetModel: "auto/fast",
      candidates,
      policy: { routingMode: "remote-only" },
      context: { nowMs: FIXED_NOW },
      deps: { pricing, circuitBreaker },
    });
    expect(fastDecision?.selected.id).toBe("cand-flash");
  });

  it("tracks per-role truth bandit arms independently while preserving legacy un-roled keys", () => {
    const bandit = createTruthBandit();
    const baseKey = {
      repoKey: "the-subject",
      language: "typescript",
      taskKind: "coding",
      providerModelKey: "anthropic:claude-sonnet-4-5",
    };

    bandit.recordOutcome(baseKey, "compile_pass", { nowMs: FIXED_NOW });
    bandit.recordOutcome({ ...baseKey, role: "audit" }, "test_fail", { nowMs: FIXED_NOW + 10 });
    bandit.recordOutcome({ ...baseKey, role: "research" }, "test_pass", { nowMs: FIXED_NOW + 20 });

    expect(bandit.getStats(baseKey).passes).toBe(1);
    expect(bandit.getStats(baseKey).failures).toBe(0);
    expect(bandit.getStats({ ...baseKey, role: "   " }).passes).toBe(1);
    expect(bandit.getStats({ ...baseKey, role: "audit" }).failures).toBe(1);
    expect(bandit.getStats({ ...baseKey, role: "research" }).passes).toBe(1);

    expect(bandit.listStats({ role: "audit" })).toHaveLength(1);
    expect(bandit.listStats({ role: "research" })).toHaveLength(1);

    const restored = createTruthBandit();
    restored.importState(bandit.exportState());
    expect(restored.getStats(baseKey).passes).toBe(1);
    expect(restored.getStats({ ...baseKey, role: "audit" }).failures).toBe(1);
  });

  it("applies role-relative tier offsets, cross-family exclusion, and offload-first local preference", () => {
    const pricing = createPricingCatalog();
    const circuitBreaker = createCircuitBreakerRegistry();
    const truthBandit = createTruthBandit();

    const candidates: RouterCandidate[] = [
      {
        id: "cand-local",
        providerId: "ollama",
        modelId: "qwen2.5-coder:7b",
        runtime: {
          id: "ollama-local",
          provider: "ollama",
          modelId: "qwen2.5-coder:7b",
          endpointUrl: "http://127.0.0.1:11434",
          supportsStreaming: true,
          contextWindow: 32_768,
        },
        latencyMs: 120,
        capabilities: { coding: true, tools: true },
      },
      {
        id: "cand-fast",
        providerId: "gemini",
        modelId: "gemini-2.5-flash",
        runtime: {
          id: "gemini-flash",
          provider: "gemini",
          modelId: "gemini-2.5-flash",
          endpointUrl: "https://generativelanguage.googleapis.com",
          supportsStreaming: true,
          contextWindow: 1_048_576,
          locality: "remote",
        },
        latencyMs: 140,
        capabilities: { coding: true, tools: true, reasoning: true },
      },
      {
        id: "cand-balanced",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-5",
        runtime: {
          id: "anthropic-sonnet",
          provider: "anthropic",
          modelId: "claude-sonnet-4-5",
          endpointUrl: "https://api.anthropic.com/v1",
          supportsStreaming: true,
          contextWindow: 200_000,
          locality: "remote",
        },
        latencyMs: 280,
        capabilities: { coding: true, tools: true, reasoning: true },
      },
      {
        id: "cand-frontier-anthropic",
        providerId: "anthropic",
        modelId: "claude-opus-4-6",
        runtime: {
          id: "anthropic-opus",
          provider: "anthropic",
          modelId: "claude-opus-4-6",
          endpointUrl: "https://api.anthropic.com/v1",
          supportsStreaming: true,
          contextWindow: 200_000,
          locality: "remote",
        },
        latencyMs: 320,
        capabilities: { coding: true, tools: true, reasoning: true },
      },
      {
        id: "cand-frontier-openai",
        providerId: "openai",
        modelId: "gpt-5",
        runtime: {
          id: "openai-gpt5",
          provider: "openai",
          modelId: "gpt-5",
          endpointUrl: "https://api.openai.com/v1",
          supportsStreaming: true,
          contextWindow: 400_000,
          locality: "remote",
        },
        latencyMs: 300,
        capabilities: { coding: true, tools: true, reasoning: true },
      },
    ];

    expect(inferModelFamily("anthropic", "claude-opus-4-6")).toBe("anthropic");
    expect(inferModelFamily("openai", "gpt-5")).toBe("openai");
    expect(inferModelFamily("google", "gemini-2.5-flash")).toBe("gemini");

    // Cross-family audit: parentTier balanced + audit (+1 -> frontier) while excluding anthropic/claude
    const auditDecision = scoreAndRoute({
      targetModel: "auto/coding",
      candidates,
      policy: { routingMode: "remote-only" },
      context: {
        role: "audit",
        parentTier: "balanced",
        excludeFamilies: ["claude"],
        nowMs: FIXED_NOW,
      },
      deps: { pricing, circuitBreaker, truthBandit },
    });
    expect(auditDecision?.selected.id).toBe("cand-frontier-openai");
    expect(auditDecision?.ranked.some((entry) => entry.candidate.providerId === "anthropic")).toBe(
      false,
    );

    // Fail closed when all candidate families are excluded
    const excludedAll = scoreAndRoute({
      targetModel: "auto/coding",
      candidates: candidates.filter((c) => c.providerId === "anthropic"),
      context: { excludeFamilies: ["anthropic"], nowMs: FIXED_NOW },
      deps: { pricing, circuitBreaker },
    });
    expect(excludedAll).toBeNull();

    // Role-relative downshift: parentTier balanced + research (-1 -> fast) favors fast tier
    const researchDecision = scoreAndRoute({
      targetModel: "auto/coding",
      candidates,
      policy: { routingMode: "remote-only", roleTierOffsets: { research: -1 } },
      context: { role: "research", parentTier: "balanced", nowMs: FIXED_NOW },
      deps: { pricing, circuitBreaker, truthBandit },
    });
    expect(researchDecision?.selected.id).toBe("cand-fast");

    // Offload-first prefers healthy local candidate when available
    const offloadDecision = scoreAndRoute({
      targetModel: "auto/coding",
      candidates,
      policy: { routingMode: "hybrid", offloadFirst: true },
      context: { role: "implementation", nowMs: FIXED_NOW },
      deps: { pricing, circuitBreaker, truthBandit },
    });
    expect(offloadDecision?.selected.id).toBe("cand-local");
    expect(offloadDecision?.reason).toContain("offload-first local");

    // When local circuit is open, offload-first falls back cleanly to remote
    circuitBreaker.recordFailure("cand-local", { statusCode: 503, message: "down" }, FIXED_NOW);
    circuitBreaker.recordFailure("cand-local", { statusCode: 503, message: "down" }, FIXED_NOW + 1);
    circuitBreaker.recordFailure("cand-local", { statusCode: 503, message: "down" }, FIXED_NOW + 2);
    const offloadFallback = scoreAndRoute({
      targetModel: "auto/coding",
      candidates,
      policy: { routingMode: "hybrid", offloadFirst: true },
      context: { role: "implementation", nowMs: FIXED_NOW + 10 },
      deps: { pricing, circuitBreaker, truthBandit },
    });
    expect(offloadFallback?.selected.id).not.toBe("cand-local");
  });
});
