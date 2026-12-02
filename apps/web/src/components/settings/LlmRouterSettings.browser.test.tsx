import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  type LlmRouterGetMetricsResult,
  type LlmRouterListLogsResult,
  type LlmRouterListModelsResult,
  type LlmRouterSettingsSnapshot,
} from "@thesubject/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const environmentId = EnvironmentId.make("env-router-browser");

const state = vi.hoisted(() => ({
  canRead: null as unknown as Atom.Writable<boolean>,
  canManageProviders: null as unknown as Atom.Writable<boolean>,
  canWriteSettings: null as unknown as Atom.Writable<boolean>,
  snapshotQuery: null as unknown,
  modelsQuery: null as unknown,
  metricsQuery: null as unknown,
  logsQuery: null as unknown,
  snapshot: null as LlmRouterSettingsSnapshot | null,
  models: null as LlmRouterListModelsResult | null,
  metrics: null as LlmRouterGetMetricsResult | null,
  logs: null as LlmRouterListLogsResult | null,
  updateSettings: vi.fn(),
  upsertProvider: vi.fn(),
  deleteProvider: vi.fn(),
  upsertAccount: vi.fn(),
  deleteAccount: vi.fn(),
  testConnection: vi.fn(),
  resetCircuitBreaker: vi.fn(),
  upsertCombo: vi.fn(),
  deleteCombo: vi.fn(),
  clearCache: vi.fn(),
  createVirtualKey: vi.fn(),
  updateVirtualKey: vi.fn(),
  revokeVirtualKey: vi.fn(),
  oauthStart: vi.fn(),
  oauthComplete: vi.fn(),
  oauthCancel: vi.fn(),
  oauthLogout: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentHttpBaseUrl: () => "http://127.0.0.1:3773",
}));

vi.mock(import("../../state/llmRouter"), async () => {
  const { Atom: AtomModule } = await import("effect/reactivity");
  state.canRead = AtomModule.make(true);
  state.canManageProviders = AtomModule.make(true);
  state.canWriteSettings = AtomModule.make(true);
  const snapshotAtom = AtomModule.make(null);
  const modelsAtom = AtomModule.make(null);
  const metricsAtom = AtomModule.make(null);
  const logsAtom = AtomModule.make(null);
  state.snapshotQuery = snapshotAtom;
  state.modelsQuery = modelsAtom;
  state.metricsQuery = metricsAtom;
  state.logsQuery = logsAtom;

  return {
    llmRouterEnvironment: {
      snapshot: (() => snapshotAtom) as never,
      models: (() => modelsAtom) as never,
      metrics: (() => metricsAtom) as never,
      logs: (() => logsAtom) as never,
      permissions: {
        canReadAtom: () => state.canRead,
        canManageProvidersAtom: () => state.canManageProviders,
        canWriteSettingsAtom: () => state.canWriteSettings,
      },
      commands: {
        updateSettings: { label: "updateSettings" },
        upsertProvider: { label: "upsertProvider" },
        deleteProvider: { label: "deleteProvider" },
        upsertAccount: { label: "upsertAccount" },
        deleteAccount: { label: "deleteAccount" },
        testConnection: { label: "testConnection" },
        resetCircuitBreaker: { label: "resetCircuitBreaker" },
        upsertCombo: { label: "upsertCombo" },
        deleteCombo: { label: "deleteCombo" },
        clearCache: { label: "clearCache" },
        createVirtualKey: { label: "createVirtualKey" },
        updateVirtualKey: { label: "updateVirtualKey" },
        revokeVirtualKey: { label: "revokeVirtualKey" },
        oauthStart: { label: "oauthStart" },
        oauthComplete: { label: "oauthComplete" },
        oauthCancel: { label: "oauthCancel" },
        oauthLogout: { label: "oauthLogout" },
      },
    } as never,
  };
});

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: { label?: string }) =>
    ({
      updateSettings: state.updateSettings,
      upsertProvider: state.upsertProvider,
      deleteProvider: state.deleteProvider,
      upsertAccount: state.upsertAccount,
      deleteAccount: state.deleteAccount,
      testConnection: state.testConnection,
      resetCircuitBreaker: state.resetCircuitBreaker,
      upsertCombo: state.upsertCombo,
      deleteCombo: state.deleteCombo,
      clearCache: state.clearCache,
      createVirtualKey: state.createVirtualKey,
      updateVirtualKey: state.updateVirtualKey,
      revokeVirtualKey: state.revokeVirtualKey,
      oauthStart: state.oauthStart,
      oauthComplete: state.oauthComplete,
      oauthCancel: state.oauthCancel,
      oauthLogout: state.oauthLogout,
    })[command.label ?? ""] ?? vi.fn()) as never,
}));

vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((query: unknown) => {
    if (query === null) {
      return {
        data: null,
        dataUpdatedAt: 0,
        error: null,
        failure: null,
        isPending: false,
        isSuccess: false,
        refresh: vi.fn(),
      };
    }
    const data =
      query === state.snapshotQuery
        ? state.snapshot
        : query === state.modelsQuery
          ? state.models
          : query === state.metricsQuery
            ? state.metrics
            : query === state.logsQuery
              ? state.logs
              : null;
    return {
      data,
      dataUpdatedAt: 1,
      error: null,
      failure: null,
      isPending: false,
      isSuccess: data !== null,
      refresh: vi.fn(),
    };
  }) as never,
}));

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { LlmRouterSettings } from "./LlmRouterSettings";

function makeSnapshot(): LlmRouterSettingsSnapshot {
  return {
    providers: [
      {
        id: "prov-ollama",
        name: "Local Ollama",
        protocol: "ollama",
        baseUrl: "http://127.0.0.1:11434",
        locality: "local",
        enabled: true,
        defaultHeaders: {},
        customModels: ["llama3.3:70b"],
        pricingOverrides: {},
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    accounts: [
      {
        id: "acct-1",
        providerId: "prov-ollama",
        label: "Primary Local",
        authType: "none",
        weight: 1,
        priority: 100,
        enabled: true,
        circuitState: "open",
        cooldownUntil: "2026-12-02T12:00:00.000Z",
        consecutiveFailures: 3,
        lastErrorCategory: "transient_rpm",
        quotaResetAt: null,
        ewmaLatencyMs: 140,
        ewmaSuccessRate: 0.7,
        hasCredential: false,
      },
    ],
    combos: [
      {
        id: "combo-1",
        name: "coding-chain",
        strategy: "priority-fallback",
        compressionPreset: "balanced",
        fallbackOn: ["transient_rpm"],
        steps: [{ providerId: "prov-ollama", modelId: "llama3.3:70b" }],
        enabled: true,
      },
    ],
    virtualKeys: [
      {
        id: "vk-1",
        name: "Dev CLI",
        keyPrefix: "sk-subj-dev123",
        allowedModels: ["auto/coding"],
        rpmLimit: 60,
        tpmLimit: 100_000,
        dailyBudgetUsd: 5,
        monthlyBudgetUsd: 50,
        spentTodayUsd: 0.5,
        spentMonthUsd: 4.2,
        enabled: true,
        expiresAt: null,
        revokedAt: null,
        lastUsedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    autoPolicy: {
      cacheAffinityWeight: 0.35,
      truthBanditWeight: 0.25,
      latencyWeight: 0.15,
      costWeight: 0.15,
      reliabilityWeight: 0.1,
      routingMode: "hybrid",
    },
    guardrails: {
      secretMaskingMode: "redact",
      reversibleRedaction: true,
      promptInjectionMode: "warn",
      customRedactionPatterns: [],
    },
    cache: {
      enabled: true,
      ttlSeconds: 300,
      maxEntries: 500,
      maxBytes: 10_000_000,
      idempotencyTtlSeconds: 60,
    },
    compression: {
      defaultPreset: "balanced",
      toolOutputMaxChars: 8_000,
      deduplicateFileReads: true,
      rollingSummaryThresholdRatio: 0.75,
    },
    gatewayPort: 20128,
    gatewayEnabled: false,
  };
}

function setup({
  canRead = true,
  canManageProviders = true,
  canWriteSettings = true,
}: {
  canRead?: boolean;
  canManageProviders?: boolean;
  canWriteSettings?: boolean;
} = {}) {
  appAtomRegistry.set(state.canRead, canRead);
  appAtomRegistry.set(state.canManageProviders, canManageProviders);
  appAtomRegistry.set(state.canWriteSettings, canWriteSettings);
  state.snapshot = makeSnapshot();
  state.models = {
    models: [
      {
        id: "auto/coding",
        providerId: "auto",
        providerName: "Verity Auto-Router",
        protocol: "openai-compatible",
        locality: "remote",
        contextWindow: null,
        maxOutputTokens: null,
        isAutoAlias: true,
        isCombo: false,
      },
    ],
  };
  state.metrics = {
    summary: {
      windowStart: "2026-12-01T00:00:00.000Z",
      windowEnd: "2026-12-02T00:00:00.000Z",
      totalRequests: 20,
      successfulRequests: 15,
      failedRequests: 1,
      cachedRequests: 4,
      blockedRequests: 0,
      totalInputTokens: 4_000,
      totalOutputTokens: 1_200,
      totalCachedTokens: 800,
      totalTokensSavedByCompression: 600,
      totalEstimatedCostUsd: 0.42,
      averageLatencyMs: 180,
      p95LatencyMs: 410,
      cacheEntries: 12,
      cacheBytes: 4096,
      activeCircuitBreakersOpen: 1,
    },
    banditStats: [
      {
        repoKey: "the-subject",
        language: "typescript",
        taskKind: "coding",
        providerModelKey: "prov-ollama/llama3.3:70b",
        alpha: 8,
        beta: 2,
        ewmaScore: 0.85,
        totalObservations: 10,
        successCount: 8,
        failureCount: 2,
        lastUpdatedAt: "2026-12-02T00:00:00.000Z",
      },
    ],
  };
  state.logs = {
    logs: [
      {
        id: "log-1",
        timestamp: "2026-12-02T10:00:00.000Z",
        requestModel: "auto/coding",
        resolvedModel: "llama3.3:70b",
        providerId: "prov-ollama",
        accountId: "acct-1",
        comboId: null,
        virtualKeyId: "vk-1",
        protocol: "ollama",
        status: "success",
        httpStatus: 200,
        errorCategory: null,
        latencyMs: 150,
        inputTokens: 200,
        outputTokens: 60,
        cachedTokens: 0,
        tokensSavedByCompression: 45,
        estimatedCostUsd: 0,
        cacheHit: false,
        fallbackAttempts: 0,
        secretsRedactedCount: 0,
        promptInjectionFlagged: false,
      },
    ],
  };

  for (const fn of [
    state.updateSettings,
    state.upsertProvider,
    state.deleteProvider,
    state.upsertAccount,
    state.deleteAccount,
    state.testConnection,
    state.resetCircuitBreaker,
    state.upsertCombo,
    state.deleteCombo,
    state.clearCache,
    state.createVirtualKey,
    state.updateVirtualKey,
    state.revokeVirtualKey,
    state.oauthStart,
    state.oauthComplete,
    state.oauthCancel,
    state.oauthLogout,
  ]) {
    fn.mockReset().mockResolvedValue(AsyncResult.success({}));
  }
  state.clearCache.mockResolvedValue(AsyncResult.success({ clearedEntries: 12 }));
  state.testConnection.mockResolvedValue(
    AsyncResult.success({
      ok: true,
      latencyMs: 32,
      httpStatus: 200,
      errorCategory: null,
      message: null,
      discoveredModels: ["llama3.3:70b", "qwen2.5-coder:32b"],
    }),
  );
  state.createVirtualKey.mockResolvedValue(
    AsyncResult.success({
      id: "vk-new",
      name: "New Key",
      keyPrefix: "sk-subj-new123",
      allowedModels: null,
      rpmLimit: null,
      tpmLimit: null,
      dailyBudgetUsd: null,
      monthlyBudgetUsd: null,
      spentTodayUsd: 0,
      spentMonthUsd: 0,
      enabled: true,
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: "2026-12-02T10:00:00.000Z",
      rawKey: "sk-subj-new1234567890secret",
    }),
  );
}

function renderPanel() {
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <LlmRouterSettings environmentId={environmentId} environmentLabel="Test Host" />
    </RegistryContext.Provider>,
    { router: "/settings/llm-router" },
  );
}

describe("LlmRouterSettings", () => {
  it("renders read permission message when orchestration:read is absent", async () => {
    await page.viewport(1280, 900);
    setup({ canRead: false, canManageProviders: false, canWriteSettings: false });
    await using _screen = await renderPanel();

    await expect.element(page.getByText("Read permission required")).toBeVisible();
    expect(page.getByText("OpenAI-compatible base URL").query()).toBeNull();
  });

  it("renders all gateway sections and gates provider vs settings actions by permissionAtom", async () => {
    await page.viewport(1280, 900);
    setup({ canRead: true, canManageProviders: false, canWriteSettings: true });
    await using _screen = await renderPanel();

    await expect.element(page.getByText("http://127.0.0.1:3773/v1")).toBeVisible();
    await expect.element(page.getByText("Local Ollama")).toBeVisible();
    await expect.element(page.getByText("coding-chain")).toBeVisible();
    await expect.element(page.getByText("Dev CLI")).toBeVisible();
    await expect.element(page.getByText("20.0%")).toBeVisible();
    await expect.element(page.getByText("85.0%")).toBeVisible();

    // Provider-management controls are disabled without providers:manage.
    await expect.element(page.getByRole("button", { name: "Add provider" })).toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Create virtual key" })).toBeDisabled();
    // Settings-write controls remain enabled with settings:write.
    await expect.element(page.getByRole("button", { name: "Clear cache" })).not.toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Reset circuit" })).not.toBeDisabled();

    await userEvent.click(page.getByRole("button", { name: "Reset circuit" }));
    expect(state.resetCircuitBreaker).toHaveBeenCalledWith({
      environmentId,
      input: { accountId: "acct-1" },
    });
  });

  it("supports creating a virtual key with one-time secret reveal and testing connections", async () => {
    await page.viewport(1280, 900);
    setup({ canRead: true, canManageProviders: true, canWriteSettings: true });
    await using _screen = await renderPanel();

    await userEvent.click(page.getByRole("button", { name: "Test connection" }));
    expect(state.testConnection).toHaveBeenCalledWith({
      environmentId,
      input: { providerId: "prov-ollama" },
    });
    await expect.element(page.getByText("Connection OK (32ms)")).toBeVisible();
    await expect.element(page.getByText("2 models discovered")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Create virtual key" }));
    await userEvent.fill(page.getByRole("textbox", { name: "Virtual key name" }), "CI Key");
    await userEvent.click(page.getByRole("button", { name: "Create key" }));

    expect(state.createVirtualKey).toHaveBeenCalledWith({
      environmentId,
      input: {
        name: "CI Key",
        allowedModels: null,
        rpmLimit: null,
        tpmLimit: null,
        dailyBudgetUsd: null,
        monthlyBudgetUsd: null,
      },
    });
    await expect.element(page.getByText("sk-subj-new1234567890secret")).toBeVisible();
    await expect.element(page.getByText("Save this key now")).toBeVisible();
  });
});
