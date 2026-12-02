import { describe, expect, it } from "vite-plus/test";
import type {
  LlmRouterComboStep,
  LlmRouterMetricsSummary,
  LlmRouterRequestLogEntry,
  LlmRouterTruthBanditStats,
} from "@thesubject/contracts";

import {
  buildCliSnippet,
  buildGatewayEndpoints,
  computeCacheHitRate,
  computeP50LatencyMs,
  formatUsd,
  mergeModelLists,
  moveComboStep,
  paginateItems,
  parseCommaSeparatedList,
  resolveGatewayOrigin,
  sortTruthBanditRows,
} from "./LlmRouterSettings.logic";

describe("LlmRouterSettings.logic", () => {
  it("resolves gateway origin and OpenAI/Anthropic endpoints", () => {
    expect(
      resolveGatewayOrigin({
        environmentHttpBaseUrl: "http://127.0.0.1:3773/",
        gatewayEnabled: false,
        gatewayPort: 20128,
      }),
    ).toBe("http://127.0.0.1:3773");

    expect(
      resolveGatewayOrigin({
        environmentHttpBaseUrl: "http://127.0.0.1:3773/",
        gatewayEnabled: true,
        gatewayPort: 20128,
      }),
    ).toBe("http://127.0.0.1:20128");

    expect(buildGatewayEndpoints("http://127.0.0.1:20128/")).toEqual({
      openAiBaseUrl: "http://127.0.0.1:20128/v1",
      anthropicBaseUrl: "http://127.0.0.1:20128",
      anthropicMessagesUrl: "http://127.0.0.1:20128/v1/messages",
    });
  });

  it("builds CLI setup snippets for Codex, Claude Code, OpenCode, and curl", () => {
    const origin = "http://127.0.0.1:20128";
    expect(buildCliSnippet("codex", origin, "sk-subj-123")).toBe(
      "OPENAI_BASE_URL=http://127.0.0.1:20128/v1 OPENAI_API_KEY=sk-subj-123 codex",
    );
    expect(buildCliSnippet("claude-code", origin, "sk-subj-123")).toBe(
      "ANTHROPIC_BASE_URL=http://127.0.0.1:20128 ANTHROPIC_AUTH_TOKEN=sk-subj-123 claude",
    );
    expect(buildCliSnippet("opencode", origin, "sk-subj-123")).toBe(
      "OPENAI_BASE_URL=http://127.0.0.1:20128/v1 OPENAI_API_KEY=sk-subj-123 opencode",
    );
    expect(buildCliSnippet("curl", origin, "sk-subj-123")).toContain(
      "http://127.0.0.1:20128/v1/chat/completions",
    );
  });

  it("parses, merges, reorders combo steps, and paginates deterministically", () => {
    expect(parseCommaSeparatedList(" a, b , a , , c ")).toEqual(["a", "b", "c"]);
    expect(mergeModelLists(["m1"], ["m2", "m1"])).toEqual(["m1", "m2"]);

    const steps: ReadonlyArray<LlmRouterComboStep> = [
      { providerId: "p1", modelId: "m1" },
      { providerId: "p2", modelId: "m2" },
      { providerId: "p3", modelId: "m3" },
    ];
    expect(moveComboStep(steps, 0, 1).map((s) => s.providerId)).toEqual(["p2", "p1", "p3"]);
    expect(moveComboStep(steps, 2, -1).map((s) => s.providerId)).toEqual(["p1", "p3", "p2"]);

    expect(paginateItems([1, 2, 3, 4, 5], 1, 2)).toEqual({
      items: [3, 4],
      page: 1,
      totalPages: 3,
      totalItems: 5,
    });
    expect(paginateItems([1, 2, 3], 99, 2)).toEqual({
      items: [3],
      page: 1,
      totalPages: 2,
      totalItems: 3,
    });
  });

  it("computes P50 latency, cache hit rate, USD formatting, and bandit sorting", () => {
    const baseLog = {
      id: "1",
      timestamp: "2026-12-02T00:00:00.000Z",
      requestModel: "auto/coding",
      resolvedModel: "gpt-5.4",
      providerId: "p1",
      accountId: "a1",
      comboId: null,
      virtualKeyId: null,
      protocol: "openai-compatible" as const,
      status: "success" as const,
      httpStatus: 200,
      errorCategory: null,
      inputTokens: 100,
      outputTokens: 50,
      cachedTokens: 0,
      tokensSavedByCompression: 10,
      estimatedCostUsd: 0.01,
      cacheHit: false,
      fallbackAttempts: 0,
      secretsRedactedCount: 0,
      promptInjectionFlagged: false,
    };
    const logs: ReadonlyArray<LlmRouterRequestLogEntry> = [
      { ...baseLog, id: "1", latencyMs: 300 },
      { ...baseLog, id: "2", latencyMs: 100 },
      { ...baseLog, id: "3", latencyMs: 200 },
    ];
    expect(computeP50LatencyMs(logs)).toBe(200);
    expect(computeP50LatencyMs([])).toBeNull();

    const summary: LlmRouterMetricsSummary = {
      windowStart: "2026-12-01T00:00:00.000Z",
      windowEnd: "2026-12-02T00:00:00.000Z",
      totalRequests: 10,
      successfulRequests: 7,
      failedRequests: 0,
      cachedRequests: 3,
      blockedRequests: 0,
      totalInputTokens: 1000,
      totalOutputTokens: 500,
      totalCachedTokens: 300,
      totalTokensSavedByCompression: 150,
      totalEstimatedCostUsd: 0.12,
      averageLatencyMs: 180,
      p95LatencyMs: 420,
      cacheEntries: 5,
      cacheBytes: 2048,
      activeCircuitBreakersOpen: 0,
    };
    expect(computeCacheHitRate(summary)).toBe(30);
    expect(formatUsd(0.0025)).toBe("$0.0025");
    expect(formatUsd(1.5)).toBe("$1.50");

    const rows: ReadonlyArray<LlmRouterTruthBanditStats> = [
      {
        repoKey: "repo",
        language: "ts",
        taskKind: "coding",
        providerModelKey: "p1/m1",
        alpha: 2,
        beta: 2,
        ewmaScore: 0.5,
        totalObservations: 4,
        successCount: 2,
        failureCount: 2,
        lastUpdatedAt: "2026-12-02T00:00:00.000Z",
      },
      {
        repoKey: "repo",
        language: "ts",
        taskKind: "coding",
        providerModelKey: "p2/m2",
        alpha: 9,
        beta: 1,
        ewmaScore: 0.9,
        totalObservations: 10,
        successCount: 9,
        failureCount: 1,
        lastUpdatedAt: "2026-12-02T00:00:00.000Z",
      },
    ];
    expect(sortTruthBanditRows(rows).map((r) => r.providerModelKey)).toEqual(["p2/m2", "p1/m1"]);
  });
});
