import { expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import Migration0126 from "../persistence/Migrations/126_LlmRouter.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

const layerTest = LlmRouterStore.layer.pipe(
  Layer.provideMerge(
    Layer.effectDiscard(Migration0126).pipe(
      Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
    ),
  ),
);

it.effect("Migration 126 creates all LLM router tables and indexes", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const tables = yield* sql<{ readonly name: string }>`
      SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'llm_router_%' ORDER BY name
    `;
    expect(tables.map((t) => t.name)).toEqual([
      "llm_router_accounts",
      "llm_router_combos",
      "llm_router_providers",
      "llm_router_request_logs",
      "llm_router_response_cache",
      "llm_router_settings",
      "llm_router_truth_bandit",
      "llm_router_virtual_keys",
    ]);

    const indexes = yield* sql<{ readonly name: string }>`
      SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'llm_router_%' ORDER BY name
    `;
    expect(indexes.map((i) => i.name)).toEqual([
      "llm_router_accounts_provider_idx",
      "llm_router_request_logs_created_at_idx",
      "llm_router_request_logs_virtual_key_created_idx",
      "llm_router_response_cache_expires_idx",
    ]);
  }).pipe(Effect.provide(layerTest)),
);

it.effect(
  "persists settings, providers, accounts, combos, virtual keys, logs, cache, and bandit",
  () =>
    Effect.gen(function* () {
      const store = yield* LlmRouterStore.LlmRouterStore;

      const defaults = yield* store.getSettings;
      expect(defaults.gatewayEnabled).toBe(false);
      expect(defaults.autoPolicy.routingMode).toBe("hybrid");

      const updatedSettings = yield* store.updateSettings({
        gatewayEnabled: true,
        gatewayPort: 4040,
      });
      expect(updatedSettings.gatewayEnabled).toBe(true);
      expect(updatedSettings.gatewayPort).toBe(4040);

      const provider = yield* store.upsertProvider({
        id: "prov-1",
        name: "Local Ollama",
        protocol: "ollama",
        baseUrl: "http://127.0.0.1:11434",
        locality: "local",
        enabled: true,
        defaultHeaders: { "x-custom": "1" },
        customModels: ["qwen2.5-coder:7b"],
        pricingOverrides: {},
      });
      expect(provider.name).toBe("Local Ollama");

      const account = yield* store.upsertAccount({
        id: "acct-1",
        providerId: "prov-1",
        label: "Default",
        authType: "none",
        secretKeyRef: "llm-router-account-abc",
        weight: 1,
        priority: 10,
        enabled: true,
      });
      expect(account.secretKeyRef).toBe("llm-router-account-abc");

      const combo = yield* store.upsertCombo({
        id: "combo-1",
        name: "Coding Fallback",
        strategy: "priority-fallback",
        compressionPreset: "balanced",
        fallbackOn: ["transient_rpm", "server_error"],
        steps: [{ providerId: "prov-1", modelId: "qwen2.5-coder:7b" }],
        enabled: true,
      });
      expect(combo.steps).toHaveLength(1);

      const vk = yield* store.createVirtualKey({
        id: "vk-1",
        name: "Agent Key",
        keyPrefix: "sk-subj-1234",
        keyHash: "deadbeef",
        allowedModels: ["auto/coding"],
        rpmLimit: 30,
        tpmLimit: 100_000,
        dailyBudgetUsd: 5,
        monthlyBudgetUsd: 50,
        expiresAt: null,
      });
      expect(vk.name).toBe("Agent Key");
      const lookedUp = yield* store.getVirtualKeyByHash("deadbeef");
      expect(lookedUp?.metadata.id).toBe("vk-1");

      yield* store.enqueueLog({
        id: "log-1",
        timestamp: "2026-12-01T10:00:00.000Z",
        requestModel: "auto/coding",
        resolvedModel: "qwen2.5-coder:7b",
        providerId: "prov-1",
        accountId: "acct-1",
        comboId: null,
        virtualKeyId: "vk-1",
        protocol: "ollama",
        status: "success",
        httpStatus: 200,
        errorCategory: null,
        latencyMs: 42,
        inputTokens: 100,
        outputTokens: 50,
        cachedTokens: 20,
        tokensSavedByCompression: 15,
        estimatedCostUsd: 0.25,
        cacheHit: false,
        fallbackAttempts: 0,
        secretsRedactedCount: 1,
        promptInjectionFlagged: false,
      });
      const flushed = yield* store.flushLogs;
      expect(flushed).toBe(1);

      const logs = yield* store.listLogs({ limit: 10 });
      expect(logs).toHaveLength(1);
      expect(logs[0]?.secretsRedactedCount).toBe(1);

      const metrics = yield* store.getMetricsSummary({
        windowStartIso: "2026-12-01T00:00:00.000Z",
        windowEndIso: "2026-12-02T00:00:00.000Z",
      });
      expect(metrics.totalRequests).toBe(1);
      expect(metrics.totalEstimatedCostUsd).toBeCloseTo(0.25);

      yield* store.putCachedResponse({
        cacheKey: "fp-1",
        requestModel: "qwen2.5-coder:7b",
        responseJson: '{"id":"r1"}',
        byteSize: 11,
        createdAt: "2026-12-01T10:00:00.000Z",
        expiresAt: "2026-12-01T10:05:00.000Z",
        maxEntries: 10,
        maxBytes: 1024,
      });
      const hit = yield* store.getCachedResponse("fp-1", "2026-12-01T10:01:00.000Z");
      expect(hit?.responseJson).toBe('{"id":"r1"}');
      expect(yield* store.clearCache).toBe(1);

      const banditRow = yield* store.upsertTruthBanditRow({
        repoKey: "repo-1",
        language: "typescript",
        taskKind: "coding",
        modelKey: "prov-1:qwen2.5-coder:7b",
        alpha: 3,
        beta: 2,
        ewmaScore: 0.6,
        ewmaLatencyMs: 120,
        ewmaRetries: 0,
        observations: 1,
        passes: 1,
        failures: 0,
        reverts: 0,
      });
      expect(banditRow.alpha).toBe(3);

      const pruned = yield* store.pruneLogs("2026-12-02T00:00:00.000Z");
      expect(pruned).toBe(1);
    }).pipe(Effect.provide(layerTest)),
);
