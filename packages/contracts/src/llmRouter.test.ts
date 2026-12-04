import { describe, expect, it } from "vite-plus/test";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import {
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
} from "./auth.ts";
import { clientRpcRequiredScopes } from "./clientRpcPermissions.ts";
import {
  LlmRouterAccountMetadata,
  LlmRouterAutoPolicy,
  LlmRouterCacheConfig,
  LlmRouterCombo,
  LlmRouterCompressionConfig,
  LlmRouterGuardrailConfig,
  LlmRouterMetricsSummary,
  LlmRouterOAuthCompleteResult,
  LlmRouterOAuthStartResult,
  LlmRouterOperationError,
  LlmRouterProtocol,
  LlmRouterProviderConfig,
  LlmRouterRequestLogEntry,
  LlmRouterSettingsSnapshot,
  LlmRouterTruthBanditStats,
  LlmRouterVirtualKeyCreateResult,
  LlmRouterVirtualKeyMetadata,
} from "./llmRouter.ts";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  DEFAULT_TEXT_GENERATION_MODEL_BY_PROVIDER,
  PROVIDER_DISPLAY_NAMES,
  SUBJECT_AGENT_DRIVER_KIND,
} from "./model.ts";
import { WS_METHODS, WsRpcGroup } from "./rpc.ts";

const decodeProtocolExit = Schema.decodeUnknownExit(LlmRouterProtocol);
const decodeProvider = Schema.decodeUnknownSync(LlmRouterProviderConfig);
const decodeAccount = Schema.decodeUnknownSync(LlmRouterAccountMetadata);
const decodeAccountExit = Schema.decodeUnknownExit(LlmRouterAccountMetadata);
const decodeCombo = Schema.decodeUnknownSync(LlmRouterCombo);
const decodeAutoPolicy = Schema.decodeUnknownSync(LlmRouterAutoPolicy);
const decodeAutoPolicyExit = Schema.decodeUnknownExit(LlmRouterAutoPolicy);
const decodeGuardrails = Schema.decodeUnknownSync(LlmRouterGuardrailConfig);
const decodeCache = Schema.decodeUnknownSync(LlmRouterCacheConfig);
const decodeCompression = Schema.decodeUnknownSync(LlmRouterCompressionConfig);
const decodeVirtualKeyMetadata = Schema.decodeUnknownSync(LlmRouterVirtualKeyMetadata);
const decodeVirtualKeyCreateResult = Schema.decodeUnknownSync(LlmRouterVirtualKeyCreateResult);
const decodeSettingsSnapshot = Schema.decodeUnknownSync(LlmRouterSettingsSnapshot);
const decodeRequestLogEntry = Schema.decodeUnknownSync(LlmRouterRequestLogEntry);
const decodeTruthBanditStats = Schema.decodeUnknownSync(LlmRouterTruthBanditStats);
const decodeMetricsSummary = Schema.decodeUnknownSync(LlmRouterMetricsSummary);
const decodeOAuthStartResult = Schema.decodeUnknownSync(LlmRouterOAuthStartResult);
const decodeOAuthCompleteResult = Schema.decodeUnknownSync(LlmRouterOAuthCompleteResult);

describe("llmRouter contracts", () => {
  it("decodes every supported protocol and rejects unknown protocols", () => {
    for (const protocol of [
      "openai-compatible",
      "anthropic",
      "gemini",
      "ollama",
      "lmstudio",
      "oauth-openai",
      "oauth-anthropic",
      "oauth-gemini",
      "oauth-copilot",
      "oauth-oidc",
    ]) {
      expect(Exit.isSuccess(decodeProtocolExit(protocol))).toBe(true);
    }
    expect(Exit.isFailure(decodeProtocolExit("unknown-protocol"))).toBe(true);
  });

  it("validates provider, secret-free account metadata, combo, policies, and virtual keys", () => {
    const provider = decodeProvider({
      id: "prov-anthropic",
      name: "Anthropic Direct",
      protocol: "anthropic",
      baseUrl: "https://api.anthropic.com",
      locality: "remote",
      enabled: true,
      defaultHeaders: { "anthropic-version": "2023-06-01" },
      customModels: ["claude-opus-4-6"],
      pricingOverrides: {
        "claude-opus-4-6": {
          inputPer1MTokensUsd: 15,
          outputPer1MTokensUsd: 75,
          cachedInputPer1MTokensUsd: 1.5,
          contextWindow: 200_000,
        },
      },
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(provider.protocol).toBe("anthropic");

    const account = decodeAccount({
      id: "acct-1",
      providerId: provider.id,
      label: "Primary",
      authType: "api-key",
      weight: 1,
      priority: 0,
      enabled: true,
      circuitState: "closed",
      cooldownUntil: null,
      consecutiveFailures: 0,
      lastErrorCategory: null,
      quotaResetAt: null,
      ewmaLatencyMs: 240,
      ewmaSuccessRate: 0.99,
      hasCredential: true,
    });
    expect(account.hasCredential).toBe(true);
    expect(
      Exit.isFailure(
        decodeAccountExit({
          ...account,
          ewmaSuccessRate: 1.5,
        }),
      ),
    ).toBe(true);

    const combo = decodeCombo({
      id: "combo-coding",
      name: "Coding Fallback",
      strategy: "priority-fallback",
      compressionPreset: "balanced",
      fallbackOn: ["transient_rpm", "server_error", "timeout"],
      steps: [
        {
          providerId: provider.id,
          accountId: account.id,
          modelId: "claude-opus-4-6",
          timeoutMs: 30_000,
          maxRetries: 2,
          weight: 1,
        },
      ],
      enabled: true,
    });
    expect(combo.steps).toHaveLength(1);

    const autoPolicy = decodeAutoPolicy({
      cacheAffinityWeight: 0.25,
      truthBanditWeight: 0.35,
      latencyWeight: 0.15,
      costWeight: 0.15,
      reliabilityWeight: 0.1,
      routingMode: "local-first",
      maxLatencyMs: 15_000,
    });
    expect(autoPolicy.routingMode).toBe("local-first");
    expect(autoPolicy.offloadFirst).toBeUndefined();
    expect(autoPolicy.roleTierOffsets).toBeUndefined();

    const tieredAutoPolicy = decodeAutoPolicy({
      cacheAffinityWeight: 0.25,
      truthBanditWeight: 0.35,
      latencyWeight: 0.15,
      costWeight: 0.15,
      reliabilityWeight: 0.1,
      routingMode: "hybrid",
      roleTierOffsets: {
        research: -1,
        implementation: 0,
        review: 1,
        audit: 2,
        design: 1,
        test: -1,
      },
      offloadFirst: true,
    });
    expect(tieredAutoPolicy.offloadFirst).toBe(true);
    expect(tieredAutoPolicy.roleTierOffsets?.audit).toBe(2);
    expect(
      Exit.isFailure(
        decodeAutoPolicyExit({
          ...tieredAutoPolicy,
          roleTierOffsets: { audit: 9 },
        }),
      ),
    ).toBe(true);

    const guardrails = decodeGuardrails({
      secretMaskingMode: "redact",
      reversibleRedaction: true,
      promptInjectionMode: "warn",
      customRedactionPatterns: ["INTERNAL_[A-Z0-9]{16}"],
    });
    const cache = decodeCache({
      enabled: true,
      ttlSeconds: 300,
      maxEntries: 512,
      maxBytes: 33_554_432,
      idempotencyTtlSeconds: 600,
    });
    const compression = decodeCompression({
      defaultPreset: "lite",
      toolOutputMaxChars: 8_000,
      deduplicateFileReads: true,
      rollingSummaryThresholdRatio: 0.75,
      summaryModelId: "auto/fast",
    });

    const vkMeta = decodeVirtualKeyMetadata({
      id: "vk-1",
      name: "CI Key",
      keyPrefix: "subj_vk_1234",
      allowedModels: ["auto/coding"],
      rpmLimit: 60,
      tpmLimit: 100_000,
      dailyBudgetUsd: 10,
      monthlyBudgetUsd: 100,
      spentTodayUsd: 0.25,
      spentMonthUsd: 2.5,
      enabled: true,
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    const vkCreate = decodeVirtualKeyCreateResult({
      ...vkMeta,
      rawKey: "subj_vk_1234_secret_once",
    });
    expect(vkCreate.rawKey).toBe("subj_vk_1234_secret_once");

    const snapshot = decodeSettingsSnapshot({
      providers: [provider],
      accounts: [account],
      combos: [combo],
      virtualKeys: [vkMeta],
      autoPolicy,
      guardrails,
      cache,
      compression,
      gatewayPort: 4318,
      gatewayEnabled: true,
    });
    expect(snapshot.gatewayPort).toBe(4318);
  });

  it("validates logs, bandit stats, metrics, OAuth results, and tagged error", () => {
    const log = decodeRequestLogEntry({
      id: "req-1",
      timestamp: "2026-12-02T00:00:00.000Z",
      requestModel: "auto/coding",
      resolvedModel: "claude-opus-4-6",
      providerId: "prov-anthropic",
      accountId: "acct-1",
      comboId: null,
      virtualKeyId: null,
      protocol: "anthropic",
      status: "success",
      httpStatus: 200,
      errorCategory: null,
      latencyMs: 412,
      inputTokens: 1200,
      outputTokens: 300,
      cachedTokens: 800,
      tokensSavedByCompression: 250,
      estimatedCostUsd: 0.021,
      cacheHit: false,
      fallbackAttempts: 0,
      secretsRedactedCount: 1,
      promptInjectionFlagged: false,
    });
    expect(log.secretsRedactedCount).toBe(1);

    const bandit = decodeTruthBanditStats({
      repoKey: "the-subject",
      language: "typescript",
      taskKind: "edit",
      providerModelKey: "prov-anthropic:claude-opus-4-6",
      alpha: 5,
      beta: 2,
      ewmaScore: 0.82,
      totalObservations: 7,
      successCount: 5,
      failureCount: 2,
      lastUpdatedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(bandit.totalObservations).toBe(7);
    expect(bandit.role).toBeUndefined();

    const roleBandit = decodeTruthBanditStats({
      ...bandit,
      role: "audit",
    });
    expect(roleBandit.role).toBe("audit");

    const metrics = decodeMetricsSummary({
      windowStart: "2026-12-02T00:00:00.000Z",
      windowEnd: "2026-12-02T01:00:00.000Z",
      totalRequests: 10,
      successfulRequests: 9,
      failedRequests: 1,
      cachedRequests: 3,
      blockedRequests: 0,
      totalInputTokens: 12_000,
      totalOutputTokens: 3_000,
      totalCachedTokens: 6_000,
      totalTokensSavedByCompression: 1_500,
      totalEstimatedCostUsd: 0.45,
      averageLatencyMs: 320,
      p95LatencyMs: 780,
      cacheEntries: 14,
      cacheBytes: 64_000,
      activeCircuitBreakersOpen: 0,
    });
    expect(metrics.successfulRequests).toBe(9);

    const oauthStart = decodeOAuthStartResult({
      flowId: "flow-1",
      providerId: "prov-oauth",
      accountId: "acct-oauth",
      authorizationUrl: "https://auth.example.com/authorize",
      userCode: null,
      expiresAt: "2026-12-02T00:10:00.000Z",
      phase: "waiting",
    });
    expect(oauthStart.phase).toBe("waiting");

    const oauthComplete = decodeOAuthCompleteResult({
      flowId: "flow-1",
      account: {
        id: "acct-oauth",
        providerId: "prov-oauth",
        label: "OAuth Account",
        authType: "oauth",
        weight: 1,
        priority: 0,
        enabled: true,
        circuitState: "closed",
        cooldownUntil: null,
        consecutiveFailures: 0,
        lastErrorCategory: null,
        quotaResetAt: null,
        ewmaLatencyMs: 0,
        ewmaSuccessRate: 1,
        hasCredential: true,
      },
      phase: "succeeded",
    });
    expect(oauthComplete.phase).toBe("succeeded");

    const err = new LlmRouterOperationError({
      reason: "provider_not_found",
      message: "Provider not found.",
      providerId: "prov-missing",
    });
    expect(err._tag).toBe("LlmRouterOperationError");
    expect(err.reason).toBe("provider_not_found");
  });

  it("registers the subjectAgent driver defaults and display name", () => {
    expect(SUBJECT_AGENT_DRIVER_KIND).toBe("subjectAgent");
    expect(DEFAULT_MODEL_BY_PROVIDER[SUBJECT_AGENT_DRIVER_KIND]).toBe("subject/coding");
    expect(DEFAULT_TEXT_GENERATION_MODEL_BY_PROVIDER[SUBJECT_AGENT_DRIVER_KIND]).toBe(
      "subject/fast",
    );
    expect(PROVIDER_DISPLAY_NAMES[SUBJECT_AGENT_DRIVER_KIND]).toBe("The Subject Agent");
  });

  it("registers all llmRouter RPC methods with expected authorization scopes", () => {
    const readMethods = [
      WS_METHODS.llmRouterGetSnapshot,
      WS_METHODS.llmRouterListModels,
      WS_METHODS.llmRouterListLogs,
      WS_METHODS.llmRouterGetMetrics,
      WS_METHODS.llmRouterTestConnection,
    ] as const;
    const settingsMethods = [
      WS_METHODS.llmRouterUpdateSettings,
      WS_METHODS.llmRouterUpsertCombo,
      WS_METHODS.llmRouterDeleteCombo,
      WS_METHODS.llmRouterClearCache,
      WS_METHODS.llmRouterResetCircuitBreaker,
    ] as const;
    const providersMethods = [
      WS_METHODS.llmRouterUpsertProvider,
      WS_METHODS.llmRouterDeleteProvider,
      WS_METHODS.llmRouterUpsertAccount,
      WS_METHODS.llmRouterDeleteAccount,
      WS_METHODS.llmRouterOAuthStart,
      WS_METHODS.llmRouterOAuthComplete,
      WS_METHODS.llmRouterOAuthCancel,
      WS_METHODS.llmRouterOAuthLogout,
      WS_METHODS.llmRouterCreateVirtualKey,
      WS_METHODS.llmRouterUpdateVirtualKey,
      WS_METHODS.llmRouterRevokeVirtualKey,
    ] as const;

    for (const method of readMethods) {
      expect(WsRpcGroup.requests.get(method)).toBeDefined();
      expect(clientRpcRequiredScopes(method, undefined)).toEqual([AuthOrchestrationReadScope]);
    }
    for (const method of settingsMethods) {
      expect(WsRpcGroup.requests.get(method)).toBeDefined();
      expect(clientRpcRequiredScopes(method, undefined)).toEqual([AuthSettingsWriteScope]);
    }
    for (const method of providersMethods) {
      expect(WsRpcGroup.requests.get(method)).toBeDefined();
      expect(clientRpcRequiredScopes(method, undefined)).toEqual([AuthProvidersManageScope]);
    }
  });
});
