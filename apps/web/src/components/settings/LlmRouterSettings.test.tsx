import { RegistryContext } from "@effect/atom-react";
import {
  EnvironmentId,
  type LlmRouterGetMetricsResult,
  type LlmRouterListLogsResult,
  type LlmRouterListModelsResult,
  type LlmRouterSettingsSnapshot,
} from "@thesubject/contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import { GTProvider, initializeGT } from "gt-react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

const environmentId = EnvironmentId.make("env-router-ssr");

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
  useAtomCommand: () => vi.fn(),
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

vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsPageContainer: (({ children }: { readonly children: ReactNode }) => (
    <div>{children}</div>
  )) as never,
  SettingsSection: (({
    id,
    title,
    headerAction,
    children,
  }: {
    readonly id?: string;
    readonly title: string;
    readonly headerAction?: ReactNode;
    readonly children: ReactNode;
  }) => (
    <section id={id}>
      <h2>{title}</h2>
      {headerAction}
      {children}
    </section>
  )) as never,
  SettingsRow: (({
    title,
    description,
    control,
    children,
  }: {
    readonly title: ReactNode;
    readonly description?: ReactNode;
    readonly control?: ReactNode;
    readonly children?: ReactNode;
  }) => (
    <div>
      <h3>{title}</h3>
      {description}
      {control}
      {children}
    </div>
  )) as never,
}));

import { LlmRouterSettings } from "./LlmRouterSettings";

function seedFixture({
  canRead = true,
  canManageProviders = true,
  canWriteSettings = true,
  gatewayEnabled = false,
}: {
  canRead?: boolean;
  canManageProviders?: boolean;
  canWriteSettings?: boolean;
  gatewayEnabled?: boolean;
} = {}) {
  initializeGT({
    defaultLocale: "en",
    locales: ["en"],
    loadTranslations: async () => ({}),
  });
  const registry = AtomRegistry.make();
  registry.set(state.canRead, canRead);
  registry.set(state.canManageProviders, canManageProviders);
  registry.set(state.canWriteSettings, canWriteSettings);

  state.snapshot = {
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
    gatewayEnabled,
  };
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

  return registry;
}

function renderHtml(registry: AtomRegistry.AtomRegistry) {
  return renderToStaticMarkup(
    <GTProvider locale="en" translations={{}}>
      <RegistryContext.Provider value={registry}>
        <LlmRouterSettings environmentId={environmentId} environmentLabel="Test Host" />
      </RegistryContext.Provider>
    </GTProvider>,
  );
}

describe("LlmRouterSettings SSR rendering & permissions", () => {
  it("renders permission warning when orchestration:read is denied", () => {
    const registry = seedFixture({
      canRead: false,
      canManageProviders: false,
      canWriteSettings: false,
    });
    const html = renderHtml(registry);
    expect(html).toContain("Read permission required");
    expect(html).not.toContain("OpenAI-compatible base URL");
    registry.dispose();
  });

  it("renders all 6 gateway sections, circuit breaker state, virtual keys, bandit stats, and logs", () => {
    const registry = seedFixture({ gatewayEnabled: true });
    const html = renderHtml(registry);

    expect(html).toContain("http://127.0.0.1:20128/v1");
    expect(html).toContain("http://127.0.0.1:20128");
    expect(html).toContain("Local Ollama");
    expect(html).toContain("Primary Local");
    expect(html).toContain("Reset circuit");
    expect(html).toContain("coding-chain");
    expect(html).toContain("Dev CLI");
    expect(html).toContain("sk-subj-dev123");
    expect(html).toContain("prov-ollama/llama3.3:70b");
    expect(html).toContain("85.0%");
    expect(html).toContain("20.0%");
    expect(html).toContain("$0.42");
    expect(html).toContain("auto/coding");
    registry.dispose();
  });

  it("shows partial write access banners when providers:manage or settings:write is absent", () => {
    const noProvidersRegistry = seedFixture({
      canRead: true,
      canManageProviders: false,
      canWriteSettings: true,
    });
    expect(renderHtml(noProvidersRegistry)).toContain(
      "Modifying providers, accounts, OAuth connections, and virtual keys requires provider management permission.",
    );
    noProvidersRegistry.dispose();

    const noSettingsRegistry = seedFixture({
      canRead: true,
      canManageProviders: true,
      canWriteSettings: false,
    });
    expect(renderHtml(noSettingsRegistry)).toContain(
      "Modifying gateway settings, combos, cache, and guardrails requires settings write permission.",
    );
    noSettingsRegistry.dispose();
  });
});
