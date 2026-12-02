import {
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  EnvironmentId,
  type LlmRouterGetMetricsResult,
  type LlmRouterSettingsSnapshot,
  WS_METHODS,
} from "@thesubject/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    scopes: new Set<string>(["orchestration:read", "settings:write", "providers:manage"]),
    targets: [] as Array<{
      readonly environmentId: EnvironmentId;
      readonly label: string;
      readonly displayUrl: string | null;
      readonly serverConfig: Record<string, unknown>;
    }>,
    actionRows: new Map<string, { readonly disabled?: boolean; readonly onPress: () => void }>(),
    switchRows: new Map<
      string,
      {
        readonly value: boolean | null;
        readonly disabled?: boolean;
        readonly onValueChange: (value: boolean) => void;
      }
    >(),
    chips: new Map<
      string,
      { readonly selected?: boolean; readonly disabled?: boolean; readonly onPress?: () => void }
    >(),
    inputs: new Map<
      string,
      { readonly value?: string; readonly onChangeText?: (text: string) => void }
    >(),
    getSnapshot: vi.fn(),
    getMetrics: vi.fn(),
    testConnection: vi.fn(),
    updateSettings: vi.fn(),
    clearCache: vi.fn(),
    resetCircuitBreaker: vi.fn(),
    createVirtualKey: vi.fn(),
    revokeVirtualKey: vi.fn(),
    copyText: vi.fn(),
  },
}));

const SCOPE_BY_TAG: Record<string, string> = {
  [WS_METHODS.llmRouterGetSnapshot]: AuthOrchestrationReadScope,
  [WS_METHODS.llmRouterGetMetrics]: AuthOrchestrationReadScope,
  [WS_METHODS.llmRouterTestConnection]: AuthOrchestrationReadScope,
  [WS_METHODS.llmRouterUpdateSettings]: AuthSettingsWriteScope,
  [WS_METHODS.llmRouterClearCache]: AuthSettingsWriteScope,
  [WS_METHODS.llmRouterResetCircuitBreaker]: AuthSettingsWriteScope,
  [WS_METHODS.llmRouterCreateVirtualKey]: AuthProvidersManageScope,
  [WS_METHODS.llmRouterRevokeVirtualKey]: AuthProvidersManageScope,
};

vi.mock("../../connection/runtime", () => ({
  connectionAtomRuntime: {},
}));

vi.mock("@thesubject/client-runtime/state/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@thesubject/client-runtime/state/runtime")>();
  return {
    ...actual,
    createEnvironmentRpcCommand: (
      _runtime: unknown,
      options: { readonly label: string; readonly tag: string },
    ) => ({
      label: options.label,
      tag: options.tag,
      permissionAtom: () => ({ tag: options.tag }),
    }),
  };
});

vi.mock("@effect/atom-react", () => ({
  useAtomValue: (atom: { readonly tag?: string }) => {
    const requiredScope = atom.tag ? SCOPE_BY_TAG[atom.tag] : undefined;
    return requiredScope ? mocks.scopes.has(requiredScope) : false;
  },
}));

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: (command: { readonly tag: string }) => {
    switch (command.tag) {
      case WS_METHODS.llmRouterGetSnapshot:
        return mocks.getSnapshot;
      case WS_METHODS.llmRouterGetMetrics:
        return mocks.getMetrics;
      case WS_METHODS.llmRouterTestConnection:
        return mocks.testConnection;
      case WS_METHODS.llmRouterUpdateSettings:
        return mocks.updateSettings;
      case WS_METHODS.llmRouterClearCache:
        return mocks.clearCache;
      case WS_METHODS.llmRouterResetCircuitBreaker:
        return mocks.resetCircuitBreaker;
      case WS_METHODS.llmRouterCreateVirtualKey:
        return mocks.createVirtualKey;
      case WS_METHODS.llmRouterRevokeVirtualKey:
        return mocks.revokeVirtualKey;
      default:
        return vi.fn();
    }
  },
}));

vi.mock("../../lib/copyTextWithHaptic", () => ({
  tryCopyTextWithHaptic: mocks.copyText,
}));

vi.mock("react-native", () => ({
  View: ({ children }: { readonly children?: ReactNode }) => createElement("div", null, children),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("./components/SettingsEnvironmentFilterHeader", () => ({
  useSettingsEnvironmentMenu: () => ({
    title: "Filter",
    icon: "line.3.horizontal.decrease",
    items: [],
  }),
}));

vi.mock("./settings-environment-filter", () => ({
  useSettingsEnvironmentFilter: () => ({ selectedTargets: mocks.targets }),
}));

vi.mock("./components/SettingsScreen", () => ({
  SettingsScreen: ({
    title,
    children,
  }: {
    readonly title: string;
    readonly children?: ReactNode;
  }) =>
    createElement("section", { "data-title": title }, createElement("h1", null, title), children),
}));

vi.mock("./components/SettingsSection", () => ({
  SettingsSection: ({
    title,
    footer,
    children,
  }: {
    readonly title?: string;
    readonly footer?: string;
    readonly children?: ReactNode;
  }) =>
    createElement(
      "section",
      { "data-section": title },
      title ? createElement("h2", null, title) : null,
      children,
      footer ? createElement("p", null, footer) : null,
    ),
}));

vi.mock("./components/SettingsSwitchRow", () => ({
  SettingsSwitchRow: ({
    label,
    value,
    disabled,
    onValueChange,
  }: {
    readonly label: string;
    readonly value: boolean | null;
    readonly disabled?: boolean;
    readonly onValueChange: (value: boolean) => void;
  }) => {
    mocks.switchRows.set(label, { value, disabled, onValueChange });
    return createElement(
      "button",
      {
        "data-switch": label,
        "aria-checked": String(Boolean(value)),
        disabled: Boolean(disabled),
      },
      label,
    );
  },
}));

vi.mock("../../components/ui/ScreenScrollView", () => ({
  ScreenScrollView: ({ children }: { readonly children?: ReactNode }) =>
    createElement("div", null, children),
}));

vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { readonly children?: ReactNode }) =>
    createElement("span", null, children),
  AppTextInput: ({
    accessibilityLabel,
    value,
    placeholder,
    onChangeText,
  }: {
    readonly accessibilityLabel?: string;
    readonly value?: string;
    readonly placeholder?: string;
    readonly onChangeText?: (text: string) => void;
  }) => {
    if (accessibilityLabel) {
      mocks.inputs.set(accessibilityLabel, { value, onChangeText });
    }
    return createElement("input", {
      "aria-label": accessibilityLabel,
      defaultValue: value,
      placeholder,
    });
  },
}));

vi.mock("../../components/ui/Chip", () => ({
  Chip: ({
    label,
    selected,
    disabled,
    onPress,
  }: {
    readonly label: string;
    readonly selected?: boolean;
    readonly disabled?: boolean;
    readonly onPress?: () => void;
  }) => {
    mocks.chips.set(label, { selected, disabled, onPress });
    return createElement(
      "button",
      { "data-selected": selected ? "true" : "false", disabled: Boolean(disabled) },
      label,
    );
  },
}));

vi.mock("../../components/ui/ListActionRow", () => ({
  ListActionRow: ({
    label,
    description,
    disabled,
    onPress,
  }: {
    readonly label: string;
    readonly description?: string;
    readonly disabled?: boolean;
    readonly onPress: () => void;
  }) => {
    mocks.actionRows.set(label, { disabled, onPress });
    return createElement(
      "button",
      { disabled: Boolean(disabled), "data-description": description },
      label,
    );
  },
}));

vi.mock("../../components/ui/EmptyState", () => ({
  EmptyState: ({ title, detail }: { readonly title: string; readonly detail: string }) =>
    createElement("div", { "data-empty-state": title }, title, " ", detail),
}));

vi.mock("../../components/ui/ErrorBanner", () => ({
  ErrorBanner: ({ message }: { readonly message: string }) =>
    createElement("div", { role: "alert" }, message),
}));

vi.mock("../../components/ui/Notice", () => ({
  Notice: ({ message }: { readonly message: string }) =>
    createElement("div", { "data-notice": "true" }, message),
}));

import {
  formatKvCacheHitPercent,
  formatLlmRouterErrorMessage,
  LlmRouterEnvironmentPanel,
  SettingsLlmRouterRouteScreen,
} from "./SettingsLlmRouterRouteScreen";

const TEST_ENV_ID = EnvironmentId.make("env-mobile-router-test");

const SAMPLE_TARGET = {
  environmentId: TEST_ENV_ID,
  label: "Workstation",
  displayUrl: "http://127.0.0.1:3773",
  serverConfig: {},
};

const SAMPLE_SNAPSHOT: LlmRouterSettingsSnapshot = {
  providers: [
    {
      id: "prov-openai",
      name: "OpenAI Primary",
      protocol: "openai-compatible",
      baseUrl: "https://api.openai.com/v1",
      locality: "remote",
      enabled: true,
      defaultHeaders: {},
      customModels: ["gpt-5"],
      pricingOverrides: {},
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  accounts: [
    {
      id: "acc-1",
      providerId: "prov-openai",
      label: "Primary Key",
      authType: "api-key",
      weight: 1,
      priority: 0,
      enabled: true,
      circuitState: "open",
      cooldownUntil: "2026-12-01T01:00:00.000Z",
      consecutiveFailures: 3,
      lastErrorCategory: "transient_rpm",
      quotaResetAt: null,
      ewmaLatencyMs: 240,
      ewmaSuccessRate: 0.92,
      hasCredential: true,
    },
  ],
  combos: [],
  virtualKeys: [
    {
      id: "vk-1",
      name: "CI Runner",
      keyPrefix: "sk-subj-abc",
      allowedModels: null,
      rpmLimit: 60,
      tpmLimit: null,
      dailyBudgetUsd: 10,
      monthlyBudgetUsd: 100,
      spentTodayUsd: 0.425,
      spentMonthUsd: 4.5,
      enabled: true,
      expiresAt: null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  autoPolicy: {
    cacheAffinityWeight: 0.25,
    truthBanditWeight: 0.3,
    latencyWeight: 0.15,
    costWeight: 0.15,
    reliabilityWeight: 0.15,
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
    maxEntries: 512,
    maxBytes: 16 * 1024 * 1024,
    idempotencyTtlSeconds: 600,
  },
  compression: {
    defaultPreset: "balanced",
    toolOutputMaxChars: 3000,
    deduplicateFileReads: true,
    rollingSummaryThresholdRatio: 0.85,
  },
  gatewayPort: 20128,
  gatewayEnabled: true,
};

const SAMPLE_METRICS: LlmRouterGetMetricsResult = {
  summary: {
    windowStart: "2026-12-01T00:00:00.000Z",
    windowEnd: "2026-12-02T00:00:00.000Z",
    totalRequests: 40,
    successfulRequests: 30,
    failedRequests: 1,
    cachedRequests: 8,
    blockedRequests: 1,
    totalInputTokens: 50000,
    totalOutputTokens: 12000,
    totalCachedTokens: 18000,
    totalTokensSavedByCompression: 12400,
    totalEstimatedCostUsd: 1.2345,
    averageLatencyMs: 312.4,
    p95LatencyMs: 890.2,
    cacheEntries: 14,
    cacheBytes: 4096,
    activeCircuitBreakersOpen: 1,
  },
  banditStats: [],
};

function resetInteractionMaps() {
  mocks.actionRows.clear();
  mocks.switchRows.clear();
  mocks.chips.clear();
  mocks.inputs.clear();
}

function renderRouteScreen() {
  resetInteractionMaps();
  return renderToStaticMarkup(createElement(SettingsLlmRouterRouteScreen));
}

function renderPopulatedPanel() {
  resetInteractionMaps();
  return renderToStaticMarkup(
    createElement(LlmRouterEnvironmentPanel, {
      environment: SAMPLE_TARGET as never,
      initialSnapshot: SAMPLE_SNAPSHOT,
      initialMetrics: SAMPLE_METRICS,
    }),
  );
}

describe("SettingsLlmRouterRouteScreen", () => {
  beforeEach(() => {
    mocks.targets = [SAMPLE_TARGET];
    mocks.scopes = new Set([
      AuthOrchestrationReadScope,
      AuthSettingsWriteScope,
      AuthProvidersManageScope,
    ]);
    mocks.getSnapshot.mockReset();
    mocks.getMetrics.mockReset();
    mocks.testConnection.mockReset();
    mocks.updateSettings.mockReset();
    mocks.clearCache.mockReset();
    mocks.resetCircuitBreaker.mockReset();
    mocks.createVirtualKey.mockReset();
    mocks.revokeVirtualKey.mockReset();
    mocks.copyText.mockReset();
  });

  it("renders empty state when no environment is selected", () => {
    mocks.targets = [];
    const html = renderRouteScreen();

    expect(html).toContain("LLM Router");
    expect(html).toContain("No environment selected");
  });

  it("renders all router sections and enables authorized actions when connected with full scopes", () => {
    const html = renderRouteScreen();

    expect(html).toContain("Workstation · Gateway");
    expect(html).toContain("Metrics (24h)");
    expect(html).toContain("Upstream Providers &amp; Circuit Breakers");
    expect(html).toContain("Virtual API Keys");
    expect(html).toContain("Guardrails, Cache &amp; Compression");
    expect(html).toContain("http://127.0.0.1:3773/v1");

    expect(mocks.actionRows.get("Refresh Router")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Create Virtual Key")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Clear Response Cache")?.disabled).toBeFalsy();
    expect(mocks.switchRows.get("Dedicated loopback listener")?.disabled).toBeFalsy();
  });

  it("displays permission gating notices and disables protected controls when scopes are missing", () => {
    mocks.scopes = new Set();
    const html = renderPopulatedPanel();

    expect(html).toContain(
      "Viewing LLM Router status, metrics, and keys requires orchestration:read.",
    );
    expect(html).toContain(
      "Updating gateway settings, guardrails, cache, compression, and resetting circuit breakers requires settings:write.",
    );
    expect(html).toContain("Creating and revoking virtual API keys requires providers:manage.");

    expect(mocks.actionRows.get("Refresh Router")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Test OpenAI Primary")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Reset Breaker · Primary Key")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Create Virtual Key")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Revoke · CI Runner")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Clear Response Cache")?.disabled).toBe(true);
    expect(mocks.switchRows.get("Dedicated loopback listener")?.disabled).toBe(true);
  });

  it("renders populated gateway, circuit-breaker, virtual keys, guardrails, and metrics", () => {
    const html = renderPopulatedPanel();

    expect(html).toContain("Loopback active on 127.0.0.1:20128");
    expect(html).toContain("http://127.0.0.1:3773/v1 · http://127.0.0.1:20128/v1");
    expect(html).toContain("Requests: 40 (30 ok · 8 cached · 1 err · 1 blocked)");
    expect(html).toContain("KV Cache Hit: 20.0% · Saved: 12400 tokens · Spend: $1.2345");
    expect(html).toContain("OpenAI Primary");
    expect(html).toContain("Breaker: open");
    expect(html).toContain("CI Runner");
    expect(html).toContain("sk-subj-abc");

    expect(mocks.chips.get("redact")?.selected).toBe(true);
    expect(mocks.chips.get("warn")?.selected).toBe(true);
    expect(mocks.chips.get("balanced")?.selected).toBe(true);
  });

  it("invokes router RPC commands from action rows and switch toggles", async () => {
    mocks.getSnapshot.mockResolvedValue(AsyncResult.success(SAMPLE_SNAPSHOT));
    mocks.getMetrics.mockResolvedValue(AsyncResult.success(SAMPLE_METRICS));
    mocks.testConnection.mockResolvedValue(
      AsyncResult.success({
        ok: true,
        latencyMs: 42,
        httpStatus: 200,
        errorCategory: null,
        message: null,
        discoveredModels: ["gpt-5"],
      }),
    );
    mocks.resetCircuitBreaker.mockResolvedValue(
      AsyncResult.success({
        ...SAMPLE_SNAPSHOT.accounts[0]!,
        circuitState: "closed",
        consecutiveFailures: 0,
      }),
    );
    mocks.revokeVirtualKey.mockResolvedValue(
      AsyncResult.success({
        ...SAMPLE_SNAPSHOT.virtualKeys[0]!,
        revokedAt: "2026-12-02T00:00:00.000Z",
        enabled: false,
      }),
    );
    mocks.clearCache.mockResolvedValue(AsyncResult.success({ clearedEntries: 5 }));
    mocks.updateSettings.mockResolvedValue(
      AsyncResult.success({ ...SAMPLE_SNAPSHOT, gatewayEnabled: false }),
    );

    renderPopulatedPanel();

    mocks.actionRows.get("Refresh Router")?.onPress();
    expect(mocks.getSnapshot).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: {},
    });
    expect(mocks.getMetrics).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: { windowHours: 24 },
    });

    await Promise.resolve();
    await Promise.resolve();

    mocks.actionRows.get("Test OpenAI Primary")?.onPress();
    expect(mocks.testConnection).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: { providerId: "prov-openai" },
    });

    await Promise.resolve();
    await Promise.resolve();

    mocks.actionRows.get("Reset Breaker · Primary Key")?.onPress();
    expect(mocks.resetCircuitBreaker).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: { accountId: "acc-1" },
    });

    await Promise.resolve();
    await Promise.resolve();

    mocks.actionRows.get("Revoke · CI Runner")?.onPress();
    expect(mocks.revokeVirtualKey).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: { id: "vk-1" },
    });

    await Promise.resolve();
    await Promise.resolve();

    mocks.actionRows.get("Clear Response Cache")?.onPress();
    expect(mocks.clearCache).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: {},
    });

    await Promise.resolve();
    await Promise.resolve();

    mocks.switchRows.get("Dedicated loopback listener")?.onValueChange(false);
    expect(mocks.updateSettings).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: { gatewayEnabled: false, gatewayPort: 20128 },
    });
  });

  it("formats KV cache hit percentage and router command errors", () => {
    expect(
      formatKvCacheHitPercent({
        ...SAMPLE_METRICS.summary,
        totalRequests: 0,
        cachedRequests: 0,
      }),
    ).toBe("0.0%");
    expect(formatKvCacheHitPercent(SAMPLE_METRICS.summary)).toBe("20.0%");

    const identityResolver = ((message: string) => message) as never;
    expect(
      formatLlmRouterErrorMessage(
        AsyncResult.failure(Cause.fail(new Error("Gateway timeout"))),
        identityResolver,
      ),
    ).toBe("Gateway timeout");
    expect(
      formatLlmRouterErrorMessage(AsyncResult.success(SAMPLE_SNAPSHOT), identityResolver),
    ).toBeNull();
  });

  it("creates a virtual API key and reveals the one-time secret for copying", async () => {
    const createdResult = {
      ...SAMPLE_SNAPSHOT.virtualKeys[0]!,
      id: "vk-new",
      name: "Mobile Key",
      keyPrefix: "sk-subj-new",
      rawKey: "sk-subj-secret-raw-12345",
    };
    mocks.createVirtualKey.mockResolvedValue(AsyncResult.success(createdResult));
    mocks.copyText.mockResolvedValue(true);

    resetInteractionMaps();
    renderToStaticMarkup(
      createElement(LlmRouterEnvironmentPanel, {
        environment: SAMPLE_TARGET as never,
        initialSnapshot: SAMPLE_SNAPSHOT,
        initialMetrics: SAMPLE_METRICS,
      }),
    );
    mocks.actionRows.get("Create Virtual Key")?.onPress();
    expect(mocks.createVirtualKey).not.toHaveBeenCalled();

    resetInteractionMaps();
    renderToStaticMarkup(
      createElement(LlmRouterEnvironmentPanel, {
        environment: SAMPLE_TARGET as never,
        initialSnapshot: SAMPLE_SNAPSHOT,
        initialMetrics: SAMPLE_METRICS,
        initialNewKeyDraft: { name: "Mobile Key", rpm: "30", dailyBudget: "5.00" },
      }),
    );

    mocks.actionRows.get("Create Virtual Key")?.onPress();
    await Promise.resolve();
    expect(mocks.createVirtualKey).toHaveBeenCalledWith({
      environmentId: TEST_ENV_ID,
      input: { name: "Mobile Key", rpmLimit: 30, dailyBudgetUsd: 5 },
    });

    resetInteractionMaps();
    const revealedHtml = renderToStaticMarkup(
      createElement(LlmRouterEnvironmentPanel, {
        environment: SAMPLE_TARGET as never,
        initialSnapshot: SAMPLE_SNAPSHOT,
        initialMetrics: SAMPLE_METRICS,
        initialCreatedKey: createdResult,
      }),
    );
    expect(revealedHtml).toContain("sk-subj-secret-raw-12345");
    expect(revealedHtml).toContain("Copy Virtual Key");

    mocks.actionRows.get("Copy Virtual Key")?.onPress();
    await Promise.resolve();
    expect(mocks.copyText).toHaveBeenCalledWith("sk-subj-secret-raw-12345", {
      target: "virtual API key",
    });
  });
});
