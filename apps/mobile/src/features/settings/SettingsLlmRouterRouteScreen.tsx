import { errorDisplayMessage } from "@thesubject/client-runtime/errors";
import {
  createEnvironmentRpcCommand,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@thesubject/client-runtime/state/runtime";
import {
  type EnvironmentId,
  type LlmRouterAccountMetadata,
  type LlmRouterCompressionPreset,
  type LlmRouterGetMetricsResult,
  type LlmRouterPromptInjectionMode,
  type LlmRouterProviderConfig,
  type LlmRouterSecretMaskingMode,
  type LlmRouterSettingsSnapshot,
  type LlmRouterTestConnectionResult,
  type LlmRouterVirtualKeyCreateResult,
  type LlmRouterVirtualKeyMetadata,
  WS_METHODS,
} from "@thesubject/contracts";
import { useAtomValue } from "@effect/atom-react";
import { msg, useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { connectionAtomRuntime } from "../../connection/runtime";
import { type MessageResolver } from "../../i18n/messages";
import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSettingsEnvironmentMenu } from "./components/SettingsEnvironmentFilterHeader";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import { useSettingsEnvironmentFilter, type SettingsTarget } from "./settings-environment-filter";

const DEFAULT_LOOPBACK_PORT = 20128;

const SECRET_MASKING_MODES: ReadonlyArray<LlmRouterSecretMaskingMode> = [
  "off",
  "audit",
  "redact",
  "block",
];
const PROMPT_INJECTION_MODES: ReadonlyArray<LlmRouterPromptInjectionMode> = [
  "off",
  "warn",
  "block",
];
const COMPRESSION_PRESETS: ReadonlyArray<LlmRouterCompressionPreset> = [
  "off",
  "lite",
  "balanced",
  "aggressive",
];

export const llmRouterCommands = {
  getSnapshot: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.getSnapshot",
    tag: WS_METHODS.llmRouterGetSnapshot,
  }),
  getMetrics: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.getMetrics",
    tag: WS_METHODS.llmRouterGetMetrics,
  }),
  testConnection: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.testConnection",
    tag: WS_METHODS.llmRouterTestConnection,
  }),
  updateSettings: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.updateSettings",
    tag: WS_METHODS.llmRouterUpdateSettings,
  }),
  clearCache: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.clearCache",
    tag: WS_METHODS.llmRouterClearCache,
  }),
  resetCircuitBreaker: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.resetCircuitBreaker",
    tag: WS_METHODS.llmRouterResetCircuitBreaker,
  }),
  createVirtualKey: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.createVirtualKey",
    tag: WS_METHODS.llmRouterCreateVirtualKey,
  }),
  revokeVirtualKey: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "llmRouter.revokeVirtualKey",
    tag: WS_METHODS.llmRouterRevokeVirtualKey,
  }),
} as const;

export function formatKvCacheHitPercent(metrics: LlmRouterGetMetricsResult["summary"]): string {
  if (metrics.totalRequests <= 0) return "0.0%";
  const pct = (metrics.cachedRequests / metrics.totalRequests) * 100;
  return `${pct.toFixed(1)}%`;
}

export function formatLlmRouterErrorMessage(
  result: AtomCommandResult<unknown, unknown>,
  resolve: MessageResolver,
): string | null {
  if (result._tag === "Success" || isAtomCommandInterrupted(result)) return null;
  const failure = squashAtomCommandFailure(result);
  if (failure instanceof Error) {
    return errorDisplayMessage(failure, resolve) ?? failure.message;
  }
  return resolve(msg("LLM Router request failed."));
}

function buildGatewayEndpointSummary(
  environment: SettingsTarget,
  snapshot: LlmRouterSettingsSnapshot | null,
): string {
  const hostBase = environment.displayUrl?.replace(/\/+$/, "");
  const primary = hostBase ? `${hostBase}/v1` : "/v1";
  if (snapshot?.gatewayEnabled) {
    const port = snapshot.gatewayPort ?? DEFAULT_LOOPBACK_PORT;
    return `${primary} · http://127.0.0.1:${port}/v1`;
  }
  return primary;
}

export function SettingsLlmRouterRouteScreen() {
  const gt = useGT();
  const environmentMenu = useSettingsEnvironmentMenu();
  const { selectedTargets } = useSettingsEnvironmentFilter();
  const insets = useSafeAreaInsets();

  return (
    <SettingsScreen title={gt("LLM Router")} menus={[environmentMenu]}>
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {selectedTargets.length === 0 ? (
          <EmptyState
            title={gt("No environment selected")}
            detail={gt(
              "Select a connected environment to inspect LLM Router metrics, circuit breakers, virtual keys, and guardrails.",
            )}
          />
        ) : (
          selectedTargets.map((environment) => (
            <LlmRouterEnvironmentPanel key={environment.environmentId} environment={environment} />
          ))
        )}
      </ScreenScrollView>
    </SettingsScreen>
  );
}

export function LlmRouterEnvironmentPanel({
  environment,
  initialSnapshot = null,
  initialMetrics = null,
  initialNewKeyDraft,
  initialCreatedKey = null,
}: {
  readonly environment: SettingsTarget;
  readonly initialSnapshot?: LlmRouterSettingsSnapshot | null;
  readonly initialMetrics?: LlmRouterGetMetricsResult | null;
  readonly initialNewKeyDraft?: {
    readonly name?: string;
    readonly rpm?: string;
    readonly dailyBudget?: string;
  };
  readonly initialCreatedKey?: LlmRouterVirtualKeyCreateResult | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const environmentId: EnvironmentId = environment.environmentId;

  const canReadRouter = useAtomValue(llmRouterCommands.getSnapshot.permissionAtom(environmentId));
  const canWriteSettings = useAtomValue(
    llmRouterCommands.updateSettings.permissionAtom(environmentId),
  );
  const canManageProviders = useAtomValue(
    llmRouterCommands.createVirtualKey.permissionAtom(environmentId),
  );

  const commandOptions = { reportFailure: false, reportDefect: false } as const;
  const runGetSnapshot = useAtomCommand(llmRouterCommands.getSnapshot, commandOptions);
  const runGetMetrics = useAtomCommand(llmRouterCommands.getMetrics, commandOptions);
  const runTestConnection = useAtomCommand(llmRouterCommands.testConnection, commandOptions);
  const runUpdateSettings = useAtomCommand(llmRouterCommands.updateSettings, commandOptions);
  const runClearCache = useAtomCommand(llmRouterCommands.clearCache, commandOptions);
  const runResetCircuitBreaker = useAtomCommand(
    llmRouterCommands.resetCircuitBreaker,
    commandOptions,
  );
  const runCreateVirtualKey = useAtomCommand(llmRouterCommands.createVirtualKey, commandOptions);
  const runRevokeVirtualKey = useAtomCommand(llmRouterCommands.revokeVirtualKey, commandOptions);

  const [snapshot, setSnapshot] = useState<LlmRouterSettingsSnapshot | null>(initialSnapshot);
  const [metrics, setMetrics] = useState<LlmRouterGetMetricsResult | null>(initialMetrics);
  const [loopbackPortInput, setLoopbackPortInput] = useState(
    String(initialSnapshot?.gatewayPort ?? DEFAULT_LOOPBACK_PORT),
  );
  const [newKeyName, setNewKeyName] = useState(initialNewKeyDraft?.name ?? "");
  const [newKeyRpm, setNewKeyRpm] = useState(initialNewKeyDraft?.rpm ?? "");
  const [newKeyDailyBudget, setNewKeyDailyBudget] = useState(initialNewKeyDraft?.dailyBudget ?? "");
  const [createdKey, setCreatedKey] = useState<LlmRouterVirtualKeyCreateResult | null>(
    initialCreatedKey,
  );
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Readonly<Record<string, LlmRouterTestConnectionResult>>
  >({});

  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const refreshData = async () => {
    if (!canReadRouter || pendingRef.current) return;
    pendingRef.current = true;
    setPendingAction("refresh");
    setErrorMessage(null);
    const [snapshotRes, metricsRes] = await Promise.all([
      runGetSnapshot({ environmentId, input: {} }),
      runGetMetrics({ environmentId, input: { windowHours: 24 } }),
    ]);
    pendingRef.current = false;
    setPendingAction(null);

    if (snapshotRes._tag === "Success") {
      setSnapshot(snapshotRes.value);
      setLoopbackPortInput(String(snapshotRes.value.gatewayPort ?? DEFAULT_LOOPBACK_PORT));
    } else {
      const msgText = formatLlmRouterErrorMessage(snapshotRes, resolve);
      if (msgText) setErrorMessage(msgText);
    }

    if (metricsRes._tag === "Success") {
      setMetrics(metricsRes.value);
    } else if (snapshotRes._tag === "Success") {
      const msgText = formatLlmRouterErrorMessage(metricsRes, resolve);
      if (msgText) setErrorMessage(msgText);
    }
  };

  const hasInitialSnapshot = initialSnapshot !== null;
  const loadOnReady = useEffectEvent(
    async (targetEnvId: EnvironmentId, allowRead: boolean, skipInitial: boolean) => {
      if (skipInitial || !allowRead || pendingRef.current) return;
      pendingRef.current = true;
      const [snapshotRes, metricsRes] = await Promise.all([
        runGetSnapshot({ environmentId: targetEnvId, input: {} }),
        runGetMetrics({ environmentId: targetEnvId, input: { windowHours: 24 } }),
      ]);
      pendingRef.current = false;

      if (snapshotRes._tag === "Success") {
        setSnapshot(snapshotRes.value);
        setLoopbackPortInput(String(snapshotRes.value.gatewayPort ?? DEFAULT_LOOPBACK_PORT));
      } else {
        const msgText = formatLlmRouterErrorMessage(snapshotRes, resolve);
        if (msgText) setErrorMessage(msgText);
      }

      if (metricsRes._tag === "Success") {
        setMetrics(metricsRes.value);
      } else if (snapshotRes._tag === "Success") {
        const msgText = formatLlmRouterErrorMessage(metricsRes, resolve);
        if (msgText) setErrorMessage(msgText);
      }
    },
  );

  // oxlint-disable-next-line thesubject/no-unreasoned-state-sync -- fetches initial LLM Router snapshot and metrics from the connected environment when mounted or read scope changes
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadOnReady(environmentId, canReadRouter, hasInitialSnapshot);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, canReadRouter, hasInitialSnapshot]);

  const executeMutation = async <A, E>(
    actionKey: string,
    call: () => Promise<AtomCommandResult<A, E>>,
    onSuccess: (value: A) => void,
  ) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPendingAction(actionKey);
    setErrorMessage(null);
    setNoticeMessage(null);
    const result = await call();
    pendingRef.current = false;
    setPendingAction(null);
    if (result._tag === "Success") {
      onSuccess(result.value);
    } else {
      const msgText = formatLlmRouterErrorMessage(result, resolve);
      if (msgText) setErrorMessage(msgText);
    }
  };

  const handleToggleLoopback = (enabled: boolean) => {
    if (!canWriteSettings) return;
    const parsedPort = Number(loopbackPortInput.trim() || DEFAULT_LOOPBACK_PORT);
    if (enabled && (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535)) {
      setErrorMessage(gt("Loopback port must be an integer between 1 and 65535."));
      return;
    }
    void executeMutation(
      "loopback",
      () =>
        runUpdateSettings({
          environmentId,
          input: {
            gatewayEnabled: enabled,
            gatewayPort: enabled ? parsedPort : (snapshot?.gatewayPort ?? null),
          },
        }),
      (updated) => {
        setSnapshot(updated);
        setLoopbackPortInput(String(updated.gatewayPort ?? DEFAULT_LOOPBACK_PORT));
        setNoticeMessage(
          updated.gatewayEnabled
            ? gt("Loopback gateway enabled on 127.0.0.1:{port}.", {
                port: updated.gatewayPort ?? DEFAULT_LOOPBACK_PORT,
              })
            : gt("Loopback gateway disabled."),
        );
      },
    );
  };

  const handleTestProvider = (provider: LlmRouterProviderConfig) => {
    if (!canReadRouter) return;
    void executeMutation(
      `test:${provider.id}`,
      () =>
        runTestConnection({
          environmentId,
          input: { providerId: provider.id },
        }),
      (result) => {
        setTestResults((prev) => ({ ...prev, [provider.id]: result }));
      },
    );
  };

  const handleResetBreaker = (account: LlmRouterAccountMetadata) => {
    if (!canWriteSettings) return;
    void executeMutation(
      `reset:${account.id}`,
      () =>
        runResetCircuitBreaker({
          environmentId,
          input: { accountId: account.id },
        }),
      (updatedAccount) => {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                accounts: prev.accounts.map((entry) =>
                  entry.id === updatedAccount.id ? updatedAccount : entry,
                ),
              }
            : prev,
        );
        setNoticeMessage(gt("Reset circuit breaker for {label}.", { label: updatedAccount.label }));
      },
    );
  };

  const handleCreateVirtualKey = () => {
    if (!canManageProviders) return;
    const name = newKeyName.trim();
    if (!name) {
      setErrorMessage(gt("Enter a name before creating a virtual API key."));
      return;
    }
    const rpmRaw = newKeyRpm.trim();
    const rpmLimit = rpmRaw ? Number(rpmRaw) : undefined;
    if (rpmLimit !== undefined && (!Number.isInteger(rpmLimit) || rpmLimit < 1)) {
      setErrorMessage(gt("RPM limit must be a positive whole number."));
      return;
    }
    const budgetRaw = newKeyDailyBudget.trim();
    const dailyBudgetUsd = budgetRaw ? Number(budgetRaw) : undefined;
    if (dailyBudgetUsd !== undefined && (!Number.isFinite(dailyBudgetUsd) || dailyBudgetUsd < 0)) {
      setErrorMessage(gt("Daily USD budget must be 0 or greater."));
      return;
    }

    void executeMutation(
      "create-key",
      () =>
        runCreateVirtualKey({
          environmentId,
          input: {
            name,
            ...(rpmLimit !== undefined ? { rpmLimit } : {}),
            ...(dailyBudgetUsd !== undefined ? { dailyBudgetUsd } : {}),
          },
        }),
      (created) => {
        setCreatedKey(created);
        setCopiedKeyId(null);
        setNewKeyName("");
        setNewKeyRpm("");
        setNewKeyDailyBudget("");
        const { rawKey: _rawKey, ...metadata } = created;
        setSnapshot((prev) =>
          prev ? { ...prev, virtualKeys: [metadata, ...prev.virtualKeys] } : prev,
        );
      },
    );
  };

  const handleRevokeVirtualKey = (key: LlmRouterVirtualKeyMetadata) => {
    if (!canManageProviders || key.revokedAt !== null) return;
    void executeMutation(
      `revoke:${key.id}`,
      () =>
        runRevokeVirtualKey({
          environmentId,
          input: { id: key.id },
        }),
      (revoked) => {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                virtualKeys: prev.virtualKeys.map((entry) =>
                  entry.id === revoked.id ? revoked : entry,
                ),
              }
            : prev,
        );
        setNoticeMessage(gt("Revoked virtual key {name}.", { name: revoked.name }));
      },
    );
  };

  const handleClearCache = () => {
    if (!canWriteSettings) return;
    void executeMutation(
      "clear-cache",
      () => runClearCache({ environmentId, input: {} }),
      (result) => {
        setNoticeMessage(
          gt("Cleared {count} cached response entries.", { count: result.clearedEntries }),
        );
      },
    );
  };

  const updateRouterPolicy = (
    actionKey: string,
    patch: Parameters<typeof runUpdateSettings>[0]["input"],
  ) => {
    if (!canWriteSettings) return;
    void executeMutation(
      actionKey,
      () => runUpdateSettings({ environmentId, input: patch }),
      (updated) => {
        setSnapshot(updated);
      },
    );
  };

  const endpointSummary = buildGatewayEndpointSummary(environment, snapshot);
  const accountsByProvider = new Map<string, LlmRouterAccountMetadata[]>();
  for (const account of snapshot?.accounts ?? []) {
    const bucket = accountsByProvider.get(account.providerId);
    if (bucket) bucket.push(account);
    else accountsByProvider.set(account.providerId, [account]);
  }

  return (
    <View className="gap-6">
      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      {noticeMessage ? (
        <Notice
          icon="checkmark.circle"
          message={noticeMessage}
          onDismiss={() => setNoticeMessage(null)}
        />
      ) : null}

      <SettingsSection
        title={gt("{environment} · Gateway", { environment: environment.label })}
        footer={gt(
          "Serve OpenAI (/v1/chat/completions, /v1/responses, /v1/embeddings) and Anthropic (/v1/messages) APIs using virtual keys.",
        )}
      >
        <View className="gap-3 p-4">
          {!canReadRouter ? (
            <Notice
              icon="info.circle"
              message={gt(
                "Viewing LLM Router status, metrics, and keys requires orchestration:read.",
              )}
            />
          ) : null}
          {!canWriteSettings ? (
            <Notice
              icon="info.circle"
              message={gt(
                "Updating gateway settings, guardrails, cache, compression, and resetting circuit breakers requires settings:write.",
              )}
            />
          ) : null}
          <View className="gap-1">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Gateway Status")}
            </Text>
            <Text textRole="body" className="font-thesubject-medium text-foreground">
              {snapshot === null
                ? gt("Not loaded")
                : snapshot.gatewayEnabled
                  ? gt("Loopback active on 127.0.0.1:{port}", {
                      port: snapshot.gatewayPort ?? DEFAULT_LOOPBACK_PORT,
                    })
                  : gt("Mounted on server /v1 (loopback listener off)")}
            </Text>
            <Text selectable textRole="footnote" className="font-mono text-foreground-muted">
              {endpointSummary}
            </Text>
          </View>
          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Dedicated loopback port")}
            </Text>
            <AppTextInput
              accessibilityLabel={gt("Dedicated loopback port")}
              value={loopbackPortInput}
              onChangeText={setLoopbackPortInput}
              keyboardType="number-pad"
              editable={canWriteSettings && pendingAction === null}
              placeholder={String(DEFAULT_LOOPBACK_PORT)}
              className="min-h-11 rounded-xl px-3 py-2 text-base"
            />
          </View>
        </View>
        <View className="border-t border-border-subtle">
          <SettingsSwitchRow
            icon="server.rack"
            label={gt("Dedicated loopback listener")}
            subtitle={gt("Bind an optional 127.0.0.1 gateway port for local tools")}
            value={snapshot?.gatewayEnabled ?? false}
            disabled={!canWriteSettings || pendingAction !== null}
            onValueChange={handleToggleLoopback}
          />
        </View>
        <View className="border-t border-border-subtle">
          <ListActionRow
            icon="arrow.clockwise"
            label={pendingAction === "refresh" ? gt("Refreshing router…") : gt("Refresh Router")}
            description={gt("Load gateway state, providers, virtual keys, and 24h metrics")}
            disabled={!canReadRouter || pendingAction !== null}
            loading={pendingAction === "refresh"}
            onPress={() => void refreshData()}
          />
        </View>
      </SettingsSection>

      <SettingsSection title={gt("Metrics (24h)")}>
        {metrics ? (
          <View className="gap-2 p-4">
            <Text textRole="footnote" className="font-mono text-foreground">
              {gt(
                "Requests: {total} ({ok} ok · {cached} cached · {failed} err · {blocked} blocked)",
                {
                  total: metrics.summary.totalRequests,
                  ok: metrics.summary.successfulRequests,
                  cached: metrics.summary.cachedRequests,
                  failed: metrics.summary.failedRequests,
                  blocked: metrics.summary.blockedRequests,
                },
              )}
            </Text>
            <Text textRole="footnote" className="font-mono text-foreground-muted">
              {gt("KV Cache Hit: {hit} · Saved: {saved} tokens · Spend: ${usd}", {
                hit: formatKvCacheHitPercent(metrics.summary),
                saved: metrics.summary.totalTokensSavedByCompression,
                usd: metrics.summary.totalEstimatedCostUsd.toFixed(4),
              })}
            </Text>
            <Text textRole="caption" className="font-mono text-foreground-muted">
              {gt("Avg: {avg} ms · P95: {p95} ms · Open Breakers: {open}", {
                avg: Math.round(metrics.summary.averageLatencyMs),
                p95: Math.round(metrics.summary.p95LatencyMs),
                open: metrics.summary.activeCircuitBreakersOpen,
              })}
            </Text>
          </View>
        ) : (
          <View className="p-4">
            <EmptyState
              title={gt("Metrics ready")}
              detail={gt(
                "Refresh the router to inspect request counts, KV cache hit rate, compression savings, and USD spend.",
              )}
            />
          </View>
        )}
      </SettingsSection>

      <SettingsSection title={gt("Upstream Providers & Circuit Breakers")}>
        {!snapshot || snapshot.providers.length === 0 ? (
          <View className="p-4">
            <EmptyState
              title={gt("No upstream providers")}
              detail={gt(
                "Configure OpenAI-compatible, Anthropic, Gemini, Ollama, or OAuth backends in desktop or web Settings.",
              )}
            />
          </View>
        ) : (
          snapshot.providers.map((provider, providerIndex) => {
            const accounts = accountsByProvider.get(provider.id) ?? [];
            const testResult = testResults[provider.id];
            return (
              <View
                key={provider.id}
                className={providerIndex > 0 ? "border-t border-border-subtle" : undefined}
              >
                <View className="gap-1.5 px-4 pt-3 pb-2">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text textRole="body" className="font-thesubject-semibold text-foreground">
                      {provider.name}
                    </Text>
                    <View className="flex-row items-center gap-2">
                      {provider.name === "Magpie" ? (
                        <Chip label={gt("Built-in")} size="small" />
                      ) : null}
                      <Text textRole="caption" className="font-mono text-foreground-muted">
                        {provider.protocol} · {provider.locality}
                      </Text>
                    </View>
                  </View>
                  <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                    {provider.baseUrl}
                  </Text>
                  {testResult ? (
                    <Notice
                      tone={testResult.ok ? "default" : "danger"}
                      icon={testResult.ok ? "checkmark.circle" : "exclamationmark.triangle"}
                      message={
                        testResult.ok
                          ? gt("Connected in {ms} ms · {count} models discovered.", {
                              ms: Math.round(testResult.latencyMs),
                              count: testResult.discoveredModels.length,
                            })
                          : (testResult.message ?? gt("Connection test failed."))
                      }
                    />
                  ) : null}
                </View>
                <ListActionRow
                  icon="checkmark.circle"
                  label={
                    pendingAction === `test:${provider.id}`
                      ? gt("Testing {name}…", { name: provider.name })
                      : gt("Test {name}", { name: provider.name })
                  }
                  description={gt("Probe upstream connectivity and model discovery")}
                  disabled={!canReadRouter || pendingAction !== null}
                  loading={pendingAction === `test:${provider.id}`}
                  onPress={() => handleTestProvider(provider)}
                />
                {accounts.map((account) => (
                  <View key={account.id} className="border-t border-border-subtle">
                    <View className="gap-1 px-4 pt-3 pb-1">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text
                          textRole="footnote"
                          className="font-thesubject-medium text-foreground"
                        >
                          {account.label}
                        </Text>
                        <Text textRole="caption" className="font-mono text-foreground-muted">
                          {gt("Breaker: {state}", { state: account.circuitState })}
                        </Text>
                      </View>
                      <Text textRole="caption" className="text-foreground-muted">
                        {gt("Auth: {auth} · Failures: {failures} · Success: {rate}%", {
                          auth: account.hasCredential ? account.authType : gt("missing"),
                          failures: account.consecutiveFailures,
                          rate: Math.round(account.ewmaSuccessRate * 100),
                        })}
                        {account.lastErrorCategory ? ` · ${account.lastErrorCategory}` : ""}
                      </Text>
                    </View>
                    <ListActionRow
                      icon="arrow.uturn.backward"
                      label={
                        pendingAction === `reset:${account.id}`
                          ? gt("Resetting {label}…", { label: account.label })
                          : gt("Reset Breaker · {label}", { label: account.label })
                      }
                      description={gt(
                        "Close circuit breaker and clear cooldown state (settings:write)",
                      )}
                      disabled={!canWriteSettings || pendingAction !== null}
                      loading={pendingAction === `reset:${account.id}`}
                      onPress={() => handleResetBreaker(account)}
                    />
                  </View>
                ))}
              </View>
            );
          })
        )}
      </SettingsSection>

      <SettingsSection
        title={gt("Virtual API Keys")}
        footer={gt(
          "Raw virtual keys are shown once at creation time and stored hashed on the host.",
        )}
      >
        <View className="gap-3 p-4">
          {!canManageProviders ? (
            <Notice
              icon="info.circle"
              message={gt("Creating and revoking virtual API keys requires providers:manage.")}
            />
          ) : null}
          {createdKey ? (
            <Notice
              icon="checkmark.circle"
              message={gt("One-time key for {name}: {rawKey}", {
                name: createdKey.name,
                rawKey: createdKey.rawKey,
              })}
              onDismiss={() => setCreatedKey(null)}
            />
          ) : null}
          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("New key name")}
            </Text>
            <AppTextInput
              accessibilityLabel={gt("New virtual key name")}
              value={newKeyName}
              onChangeText={setNewKeyName}
              placeholder={gt("e.g. Mobile or Claude Code")}
              editable={canManageProviders && pendingAction === null}
              className="min-h-11 rounded-xl px-3 py-2 text-base"
            />
          </View>
          <View className="flex-row gap-3">
            <View className="min-w-0 flex-1 gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("RPM limit (optional)")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("RPM limit")}
                value={newKeyRpm}
                onChangeText={setNewKeyRpm}
                keyboardType="number-pad"
                editable={canManageProviders && pendingAction === null}
                placeholder="60"
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            <View className="min-w-0 flex-1 gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Daily USD budget (optional)")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Daily USD budget")}
                value={newKeyDailyBudget}
                onChangeText={setNewKeyDailyBudget}
                keyboardType="decimal-pad"
                editable={canManageProviders && pendingAction === null}
                placeholder="10.00"
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
          </View>
        </View>
        {createdKey ? (
          <View className="border-t border-border-subtle">
            <ListActionRow
              icon={copiedKeyId === createdKey.id ? "checkmark" : "doc.on.doc"}
              label={
                copiedKeyId === createdKey.id ? gt("Copied Virtual Key") : gt("Copy Virtual Key")
              }
              description={gt("Copy the one-time sk-subj- secret before dismissing")}
              onPress={() => {
                void tryCopyTextWithHaptic(createdKey.rawKey, { target: "virtual API key" }).then(
                  (copied) => {
                    if (copied) setCopiedKeyId(createdKey.id);
                  },
                );
              }}
            />
          </View>
        ) : null}
        <View className="border-t border-border-subtle">
          <ListActionRow
            icon="plus"
            label={
              pendingAction === "create-key"
                ? gt("Creating Virtual Key…")
                : gt("Create Virtual Key")
            }
            description={gt("Mint a scoped virtual API key with optional RPM and USD limits")}
            disabled={!canManageProviders || pendingAction !== null}
            loading={pendingAction === "create-key"}
            onPress={handleCreateVirtualKey}
          />
        </View>
        {!snapshot || snapshot.virtualKeys.length === 0 ? (
          <View className="border-t border-border-subtle p-4">
            <EmptyState
              title={gt("No virtual API keys")}
              detail={gt(
                "Create a virtual key to authenticate external CLIs or scripts against /v1.",
              )}
            />
          </View>
        ) : (
          snapshot.virtualKeys.map((vk) => {
            const revoked = vk.revokedAt !== null;
            return (
              <View key={vk.id} className="border-t border-border-subtle">
                <View className="gap-1 px-4 pt-3 pb-1">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text textRole="footnote" className="font-thesubject-semibold text-foreground">
                      {vk.name}
                    </Text>
                    <Text textRole="caption" className="font-mono text-foreground-muted">
                      {vk.keyPrefix}… ·{" "}
                      {revoked ? gt("Revoked") : vk.enabled ? gt("Active") : gt("Disabled")}
                    </Text>
                  </View>
                  <Text textRole="caption" className="font-mono text-foreground-muted">
                    {gt("Today: ${today} · Month: ${month}", {
                      today: vk.spentTodayUsd.toFixed(4),
                      month: vk.spentMonthUsd.toFixed(4),
                    })}
                    {vk.rpmLimit !== null ? gt(" · {rpm} RPM", { rpm: vk.rpmLimit }) : ""}
                    {vk.dailyBudgetUsd !== null
                      ? gt(" · ${budget}/d", { budget: vk.dailyBudgetUsd.toFixed(2) })
                      : ""}
                  </Text>
                </View>
                <ListActionRow
                  icon="trash"
                  tone="danger"
                  label={
                    revoked
                      ? gt("Revoked · {name}", { name: vk.name })
                      : pendingAction === `revoke:${vk.id}`
                        ? gt("Revoking {name}…", { name: vk.name })
                        : gt("Revoke · {name}", { name: vk.name })
                  }
                  description={gt("Permanently invalidate this virtual key (providers:manage)")}
                  disabled={!canManageProviders || revoked || pendingAction !== null}
                  loading={pendingAction === `revoke:${vk.id}`}
                  onPress={() => handleRevokeVirtualKey(vk)}
                />
              </View>
            );
          })
        )}
      </SettingsSection>

      <SettingsSection title={gt("Guardrails, Cache & Compression")}>
        <View className="gap-4 p-4">
          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Secret Vault-Masking Mode")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {SECRET_MASKING_MODES.map((mode) => (
                <Chip
                  key={mode}
                  size="small"
                  label={mode}
                  selected={snapshot?.guardrails.secretMaskingMode === mode}
                  disabled={!canWriteSettings || !snapshot || pendingAction !== null}
                  onPress={() => {
                    if (!snapshot) return;
                    updateRouterPolicy(`mask:${mode}`, {
                      guardrails: { ...snapshot.guardrails, secretMaskingMode: mode },
                    });
                  }}
                />
              ))}
            </View>
          </View>

          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Prompt-Injection Screener")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {PROMPT_INJECTION_MODES.map((mode) => (
                <Chip
                  key={mode}
                  size="small"
                  label={mode}
                  selected={snapshot?.guardrails.promptInjectionMode === mode}
                  disabled={!canWriteSettings || !snapshot || pendingAction !== null}
                  onPress={() => {
                    if (!snapshot) return;
                    updateRouterPolicy(`injection:${mode}`, {
                      guardrails: { ...snapshot.guardrails, promptInjectionMode: mode },
                    });
                  }}
                />
              ))}
            </View>
          </View>

          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Context Compression Preset")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {COMPRESSION_PRESETS.map((preset) => (
                <Chip
                  key={preset}
                  size="small"
                  label={preset}
                  selected={snapshot?.compression.defaultPreset === preset}
                  disabled={!canWriteSettings || !snapshot || pendingAction !== null}
                  onPress={() => {
                    if (!snapshot) return;
                    updateRouterPolicy(`compress:${preset}`, {
                      compression: { ...snapshot.compression, defaultPreset: preset },
                    });
                  }}
                />
              ))}
            </View>
          </View>
        </View>
        <View className="border-t border-border-subtle">
          <SettingsSwitchRow
            icon="exclamationmark.shield"
            label={gt("Reversible secret redaction")}
            subtitle={gt("Restore masked secrets in downstream tool arguments")}
            value={snapshot?.guardrails.reversibleRedaction ?? false}
            disabled={!canWriteSettings || !snapshot || pendingAction !== null}
            onValueChange={(value) => {
              if (!snapshot) return;
              updateRouterPolicy("reversible-redaction", {
                guardrails: { ...snapshot.guardrails, reversibleRedaction: value },
              });
            }}
          />
        </View>
        <View className="border-t border-border-subtle">
          <SettingsSwitchRow
            icon="internaldrive"
            label={gt("Deterministic response cache")}
            subtitle={gt("Cache temperature=0 and seed-pinned non-streaming responses")}
            value={snapshot?.cache.enabled ?? false}
            disabled={!canWriteSettings || !snapshot || pendingAction !== null}
            onValueChange={(value) => {
              if (!snapshot) return;
              updateRouterPolicy("cache-enabled", {
                cache: { ...snapshot.cache, enabled: value },
              });
            }}
          />
        </View>
        <View className="border-t border-border-subtle">
          <SettingsSwitchRow
            icon="bolt.circle"
            label={gt("Deduplicate repeated file reads")}
            subtitle={gt("Replace superseded file contents in conversation history")}
            value={snapshot?.compression.deduplicateFileReads ?? false}
            disabled={!canWriteSettings || !snapshot || pendingAction !== null}
            onValueChange={(value) => {
              if (!snapshot) return;
              updateRouterPolicy("dedup-reads", {
                compression: { ...snapshot.compression, deduplicateFileReads: value },
              });
            }}
          />
        </View>
        <View className="border-t border-border-subtle">
          <ListActionRow
            icon="trash"
            label={
              pendingAction === "clear-cache" ? gt("Clearing Cache…") : gt("Clear Response Cache")
            }
            description={gt("Evict all cached deterministic completions (settings:write)")}
            disabled={!canWriteSettings || pendingAction !== null}
            loading={pendingAction === "clear-cache"}
            onPress={handleClearCache}
          />
        </View>
      </SettingsSection>
    </View>
  );
}
