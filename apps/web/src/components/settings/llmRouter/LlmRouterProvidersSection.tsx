import type {
  EnvironmentId,
  LlmRouterAccountMetadata,
  LlmRouterAuthType,
  LlmRouterLocality,
  LlmRouterOAuthStartResult,
  LlmRouterProtocol,
  LlmRouterProviderConfig,
  LlmRouterSettingsSnapshot,
  LlmRouterTestConnectionResult,
} from "@thesubject/contracts";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { T, useGT, useMessages, Var } from "gt-react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { ensureLocalApi } from "~/localApi";
import { llmRouterEnvironment } from "~/state/llmRouter";
import { useAtomCommand } from "~/state/use-atom-command";
import { Alert, AlertDescription, AlertTitle } from "../../ui/alert";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import { toastManager } from "../../ui/toast";
import { SettingsRow, SettingsSection } from "../settingsLayout";
import {
  mergeModelLists,
  parseCommaSeparatedList,
  PROTOCOL_PRESET_BY_ID,
  PROTOCOL_PRESETS,
} from "../LlmRouterSettings.logic";

function authTypeLabel(authType: LlmRouterAuthType, gt: ReturnType<typeof useGT>) {
  switch (authType) {
    case "api-key":
      return gt("API key");
    case "oauth":
      return gt("OAuth");
    case "none":
      return gt("None (local)");
  }
}

function circuitBadgeVariant(state: LlmRouterAccountMetadata["circuitState"]) {
  switch (state) {
    case "closed":
      return "success";
    case "half-open":
      return "warning";
    case "open":
      return "error";
  }
}

interface ProviderDialogDraft {
  readonly id?: string;
  readonly name: string;
  readonly protocol: LlmRouterProtocol;
  readonly baseUrl: string;
  readonly locality: LlmRouterLocality;
  readonly customModelsText: string;
  readonly enabled: boolean;
  readonly baseUrlEdited: boolean;
}

interface AccountDialogDraft {
  readonly id?: string;
  readonly providerId: string;
  readonly label: string;
  readonly authType: LlmRouterAuthType;
  readonly apiKey: string;
  readonly clearCredential: boolean;
  readonly weight: string;
  readonly priority: string;
  readonly enabled: boolean;
}

export function LlmRouterProvidersSection({
  environmentId,
  snapshot,
  canManageProviders,
  canWriteSettings,
  settingProps,
}: {
  readonly environmentId: EnvironmentId;
  readonly snapshot: LlmRouterSettingsSnapshot;
  readonly canManageProviders: boolean;
  readonly canWriteSettings: boolean;
  readonly settingProps: { readonly id: string; readonly title: string };
}) {
  const gt = useGT();
  const m = useMessages();
  const upsertProvider = useAtomCommand(llmRouterEnvironment.commands.upsertProvider);
  const deleteProvider = useAtomCommand(llmRouterEnvironment.commands.deleteProvider);
  const upsertAccount = useAtomCommand(llmRouterEnvironment.commands.upsertAccount);
  const deleteAccount = useAtomCommand(llmRouterEnvironment.commands.deleteAccount);
  const testConnection = useAtomCommand(llmRouterEnvironment.commands.testConnection);
  const resetBreaker = useAtomCommand(llmRouterEnvironment.commands.resetCircuitBreaker);
  const oauthStart = useAtomCommand(llmRouterEnvironment.commands.oauthStart);
  const oauthComplete = useAtomCommand(llmRouterEnvironment.commands.oauthComplete);
  const oauthCancel = useAtomCommand(llmRouterEnvironment.commands.oauthCancel);
  const oauthLogout = useAtomCommand(llmRouterEnvironment.commands.oauthLogout);

  const [providerDialog, setProviderDialog] = useState<ProviderDialogDraft | null>(null);
  const [accountDialog, setAccountDialog] = useState<AccountDialogDraft | null>(null);
  const [oauthFlow, setOauthFlow] = useState<LlmRouterOAuthStartResult | null>(null);
  const [oauthCallbackDraft, setOauthCallbackDraft] = useState("");
  const [oauthCodeDraft, setOauthCodeDraft] = useState("");
  const [testResults, setTestResults] = useState<
    Readonly<Record<string, LlmRouterTestConnectionResult>>
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const openAddProvider = () => {
    const preset = PROTOCOL_PRESET_BY_ID["openai-compatible"];
    setProviderDialog({
      name: "",
      protocol: preset.protocol,
      baseUrl: preset.defaultBaseUrl,
      locality: preset.defaultLocality,
      customModelsText: "",
      enabled: true,
      baseUrlEdited: false,
    });
  };

  const openEditProvider = (provider: LlmRouterProviderConfig) => {
    setProviderDialog({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      locality: provider.locality,
      customModelsText: provider.customModels.join(", "),
      enabled: provider.enabled,
      baseUrlEdited: true,
    });
  };

  const saveProvider = async () => {
    if (!providerDialog || !canManageProviders || busyKey !== null) return;
    const name = providerDialog.name.trim();
    const baseUrl = providerDialog.baseUrl.trim();
    if (!name || !baseUrl) return;
    setBusyKey("save-provider");
    const result = await upsertProvider({
      environmentId,
      input: {
        ...(providerDialog.id ? { id: providerDialog.id } : {}),
        name,
        protocol: providerDialog.protocol,
        baseUrl,
        locality: providerDialog.locality,
        enabled: providerDialog.enabled,
        customModels: parseCommaSeparatedList(providerDialog.customModelsText),
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setProviderDialog(null);
    }
  };

  const handleToggleProviderEnabled = async (
    provider: LlmRouterProviderConfig,
    enabled: boolean,
  ) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`prov-toggle:${provider.id}`);
    await upsertProvider({
      environmentId,
      input: {
        id: provider.id,
        name: provider.name,
        protocol: provider.protocol,
        baseUrl: provider.baseUrl,
        locality: provider.locality,
        enabled,
        defaultHeaders: provider.defaultHeaders,
        customModels: [...provider.customModels],
        pricingOverrides: provider.pricingOverrides,
      },
    });
    setBusyKey(null);
  };

  const handleDeleteProvider = async (providerId: string) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`prov-del:${providerId}`);
    await deleteProvider({ environmentId, input: { providerId } });
    setBusyKey(null);
  };

  const handleTestConnection = async (providerId: string, accountId?: string) => {
    if (busyKey !== null) return;
    setBusyKey(`test:${providerId}`);
    const result = await testConnection({
      environmentId,
      input: {
        providerId,
        ...(accountId ? { accountId } : {}),
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setTestResults((prev) => ({ ...prev, [providerId]: result.value }));
    }
  };

  const handleAddDiscoveredModels = async (
    provider: LlmRouterProviderConfig,
    discovered: ReadonlyArray<string>,
  ) => {
    if (!canManageProviders || busyKey !== null || discovered.length === 0) return;
    setBusyKey(`merge-models:${provider.id}`);
    await upsertProvider({
      environmentId,
      input: {
        id: provider.id,
        name: provider.name,
        protocol: provider.protocol,
        baseUrl: provider.baseUrl,
        locality: provider.locality,
        enabled: provider.enabled,
        defaultHeaders: provider.defaultHeaders,
        customModels: mergeModelLists(provider.customModels, discovered),
        pricingOverrides: provider.pricingOverrides,
      },
    });
    setBusyKey(null);
  };

  const saveAccount = async () => {
    if (!accountDialog || !canManageProviders || busyKey !== null) return;
    const label = accountDialog.label.trim();
    if (!label) return;
    const parsedWeight = Number(accountDialog.weight);
    const parsedPriority = Number(accountDialog.priority);
    const weight = Number.isFinite(parsedWeight) && parsedWeight >= 0 ? parsedWeight : 1;
    const priority = Number.isInteger(parsedPriority) && parsedPriority >= 0 ? parsedPriority : 100;
    setBusyKey("save-account");
    const result = await upsertAccount({
      environmentId,
      input: {
        ...(accountDialog.id ? { id: accountDialog.id } : {}),
        providerId: accountDialog.providerId,
        label,
        authType: accountDialog.authType,
        weight,
        priority,
        enabled: accountDialog.enabled,
        ...(accountDialog.apiKey.trim() ? { apiKey: accountDialog.apiKey.trim() } : {}),
        ...(accountDialog.clearCredential ? { clearCredential: true } : {}),
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setAccountDialog(null);
    }
  };

  const handleResetBreaker = async (accountId: string) => {
    if (!canWriteSettings || busyKey !== null) return;
    setBusyKey(`reset:${accountId}`);
    await resetBreaker({ environmentId, input: { accountId } });
    setBusyKey(null);
  };

  const handleDeleteAccount = async (accountId: string) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`acct-del:${accountId}`);
    await deleteAccount({ environmentId, input: { accountId } });
    setBusyKey(null);
  };

  const handleStartOAuth = async (provider: LlmRouterProviderConfig, accountId?: string) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`oauth-start:${provider.id}`);
    const result = await oauthStart({
      environmentId,
      input: {
        providerId: provider.id,
        ...(accountId ? { accountId } : {}),
        label: gt("{name} OAuth", { name: provider.name }),
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setOauthFlow(result.value);
      setOauthCallbackDraft("");
      setOauthCodeDraft("");
      if (result.value.authorizationUrl) {
        void ensureLocalApi().shell.openExternal(result.value.authorizationUrl);
      }
    }
  };

  const handleCompleteOAuth = async () => {
    if (!oauthFlow || !canManageProviders || busyKey !== null) return;
    setBusyKey("oauth-complete");
    const result = await oauthComplete({
      environmentId,
      input: {
        flowId: oauthFlow.flowId,
        ...(oauthCallbackDraft.trim() ? { callbackUrl: oauthCallbackDraft.trim() } : {}),
        ...(oauthCodeDraft.trim() ? { code: oauthCodeDraft.trim() } : {}),
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setOauthFlow(null);
      toastManager.add({
        type: "success",
        title: gt("OAuth account connected"),
      });
    }
  };

  const handleCancelOAuth = async () => {
    if (!oauthFlow) return;
    const flowId = oauthFlow.flowId;
    setOauthFlow(null);
    await oauthCancel({ environmentId, input: { flowId } });
  };

  const handleLogoutOAuth = async (accountId: string) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`oauth-logout:${accountId}`);
    await oauthLogout({ environmentId, input: { accountId } });
    setBusyKey(null);
  };

  const selectedProtocolPreset = providerDialog
    ? PROTOCOL_PRESET_BY_ID[providerDialog.protocol]
    : undefined;

  return (
    <>
      <SettingsSection
        {...settingProps}
        headerAction={
          <Button
            size="xs"
            variant="outline"
            disabled={!canManageProviders}
            onClick={openAddProvider}
          >
            <PlusIcon className="size-3" />
            <T>Add provider</T>
          </Button>
        }
      >
        {snapshot.providers.length === 0 ? (
          <SettingsRow
            title={gt("No upstream providers configured")}
            description={gt(
              "Add OpenAI-compatible, Anthropic, Gemini, Ollama, LM Studio, or OAuth subscription providers.",
            )}
          />
        ) : (
          snapshot.providers.map((provider) => {
            const preset = PROTOCOL_PRESET_BY_ID[provider.protocol];
            const providerAccounts = snapshot.accounts.filter(
              (account) => account.providerId === provider.id,
            );
            const probe = testResults[provider.id];

            return (
              <SettingsRow
                key={provider.id}
                title={
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span>{provider.name}</span>
                    <Badge size="sm" variant="outline">
                      {m(preset.label)}
                    </Badge>
                    <Badge size="sm" variant={provider.locality === "local" ? "info" : "secondary"}>
                      {provider.locality === "local" ? gt("Local") : gt("Remote")}
                    </Badge>
                    {provider.name === "Magpie" ? (
                      <Badge size="sm" variant="success">
                        <T>Built-in</T>
                      </Badge>
                    ) : null}
                  </span>
                }
                description={
                  <span className="font-mono text-xs">
                    {provider.baseUrl}
                    {provider.customModels.length > 0
                      ? ` · ${provider.customModels.slice(0, 8).join(", ")}${provider.customModels.length > 8 ? ` (+${provider.customModels.length - 8} more)` : ""}`
                      : ""}
                  </span>
                }
                control={
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busyKey !== null}
                      onClick={() => void handleTestConnection(provider.id)}
                    >
                      <T>Test connection</T>
                    </Button>
                    {preset.isOAuth ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!canManageProviders || busyKey !== null}
                        onClick={() => void handleStartOAuth(provider)}
                      >
                        <T>Connect OAuth</T>
                      </Button>
                    ) : null}
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={!canManageProviders}
                      onClick={() =>
                        setAccountDialog({
                          providerId: provider.id,
                          label: gt("{name} key", { name: provider.name }),
                          authType: provider.locality === "local" ? "none" : "api-key",
                          apiKey: "",
                          clearCredential: false,
                          weight: "1",
                          priority: "100",
                          enabled: true,
                        })
                      }
                    >
                      <T>Add account</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={!canManageProviders}
                      onClick={() => openEditProvider(provider)}
                    >
                      <T>Edit</T>
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={gt("Delete {name}", { name: provider.name })}
                      disabled={!canManageProviders || busyKey !== null}
                      onClick={() => void handleDeleteProvider(provider.id)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                    <Switch
                      aria-label={gt("Enable {name}", { name: provider.name })}
                      checked={provider.enabled}
                      disabled={!canManageProviders || busyKey !== null}
                      onCheckedChange={(checked) =>
                        void handleToggleProviderEnabled(provider, checked)
                      }
                    />
                  </div>
                }
              >
                {probe ? (
                  <div className="mt-2">
                    <Alert variant={probe.ok ? "success" : "error"}>
                      <AlertTitle>
                        {probe.ok
                          ? gt("Connection OK ({ms}ms)", { ms: Math.round(probe.latencyMs) })
                          : gt("Connection failed ({ms}ms)", { ms: Math.round(probe.latencyMs) })}
                      </AlertTitle>
                      <AlertDescription>
                        {probe.ok ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span>
                              {gt("{count} models discovered", {
                                count: probe.discoveredModels.length,
                              })}
                            </span>
                            {probe.discoveredModels.length > 0 && canManageProviders ? (
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() =>
                                  void handleAddDiscoveredModels(provider, probe.discoveredModels)
                                }
                              >
                                <T>Add discovered models</T>
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <span>
                            {probe.message ?? gt("Probe failed.")}
                            {probe.httpStatus
                              ? ` (${gt("HTTP {status}", { status: probe.httpStatus })})`
                              : ""}
                          </span>
                        )}
                      </AlertDescription>
                    </Alert>
                  </div>
                ) : null}

                {providerAccounts.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    {providerAccounts.map((account) => (
                      <div
                        key={account.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">{account.label}</span>
                          <Badge size="sm" variant="secondary">
                            {authTypeLabel(account.authType, gt)}
                          </Badge>
                          <Badge size="sm" variant={circuitBadgeVariant(account.circuitState)}>
                            {gt("Circuit: {state}", { state: account.circuitState })}
                          </Badge>
                          <span className="font-mono text-muted-foreground">
                            {gt("w={weight} · p={priority}", {
                              weight: account.weight,
                              priority: account.priority,
                            })}
                          </span>
                          {account.consecutiveFailures > 0 ? (
                            <span className="text-destructive">
                              {gt("{count} failures", { count: account.consecutiveFailures })}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {account.circuitState !== "closed" || account.consecutiveFailures > 0 ? (
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={!canWriteSettings || busyKey !== null}
                              onClick={() => void handleResetBreaker(account.id)}
                            >
                              <T>Reset circuit</T>
                            </Button>
                          ) : null}
                          {account.authType === "oauth" && account.hasCredential ? (
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={!canManageProviders || busyKey !== null}
                              onClick={() => void handleLogoutOAuth(account.id)}
                            >
                              <T>Sign out</T>
                            </Button>
                          ) : null}
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={!canManageProviders}
                            onClick={() =>
                              setAccountDialog({
                                id: account.id,
                                providerId: provider.id,
                                label: account.label,
                                authType: account.authType,
                                apiKey: "",
                                clearCredential: false,
                                weight: String(account.weight),
                                priority: String(account.priority),
                                enabled: account.enabled,
                              })
                            }
                          >
                            <T>Edit</T>
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={gt("Delete account {label}", { label: account.label })}
                            disabled={!canManageProviders || busyKey !== null}
                            onClick={() => void handleDeleteAccount(account.id)}
                          >
                            <Trash2Icon className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </SettingsRow>
            );
          })
        )}
      </SettingsSection>

      {/* Provider create/edit modal */}
      <Dialog
        open={providerDialog !== null}
        onOpenChange={(open) => {
          if (!open) setProviderDialog(null);
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {providerDialog?.id ? <T>Edit provider</T> : <T>Add upstream provider</T>}
            </DialogTitle>
          </DialogHeader>
          {providerDialog ? (
            <DialogPanel>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label>{gt("Protocol")}</Label>
                  <Select
                    value={providerDialog.protocol}
                    onValueChange={(value) => {
                      if (!value) return;
                      const protocol = value as LlmRouterProtocol;
                      const preset = PROTOCOL_PRESET_BY_ID[protocol];
                      setProviderDialog({
                        ...providerDialog,
                        protocol,
                        locality: preset.defaultLocality,
                        baseUrl: providerDialog.baseUrlEdited
                          ? providerDialog.baseUrl
                          : preset.defaultBaseUrl,
                      });
                    }}
                  >
                    <SelectTrigger aria-label={gt("Provider protocol")}>
                      <SelectValue>
                        {m(PROTOCOL_PRESET_BY_ID[providerDialog.protocol].label)}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {PROTOCOL_PRESETS.map((preset) => (
                        <SelectItem key={preset.protocol} value={preset.protocol}>
                          {m(preset.label)}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
                {selectedProtocolPreset?.localDiscoverHint ? (
                  <Alert variant="info">
                    <AlertDescription>
                      {m(selectedProtocolPreset.localDiscoverHint)}
                    </AlertDescription>
                  </Alert>
                ) : null}
                <div className="space-y-1">
                  <Label>{gt("Name")}</Label>
                  <Input
                    aria-label={gt("Provider name")}
                    placeholder={gt("e.g. Local Ollama or Work Anthropic")}
                    value={providerDialog.name}
                    onChange={(event) =>
                      setProviderDialog({ ...providerDialog, name: event.currentTarget.value })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{gt("Base URL")}</Label>
                  <Input
                    font="mono"
                    aria-label={gt("Provider base URL")}
                    value={providerDialog.baseUrl}
                    onChange={(event) =>
                      setProviderDialog({
                        ...providerDialog,
                        baseUrl: event.currentTarget.value,
                        baseUrlEdited: true,
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{gt("Locality")}</Label>
                  <Select
                    value={providerDialog.locality}
                    onValueChange={(value) => {
                      if (value === "local" || value === "remote") {
                        setProviderDialog({ ...providerDialog, locality: value });
                      }
                    }}
                  >
                    <SelectTrigger aria-label={gt("Provider locality")}>
                      <SelectValue>
                        {providerDialog.locality === "local" ? gt("Local") : gt("Remote")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="local">{gt("Local")}</SelectItem>
                      <SelectItem value="remote">{gt("Remote")}</SelectItem>
                    </SelectPopup>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{gt("Models (comma-separated)")}</Label>
                  <Input
                    font="mono"
                    aria-label={gt("Provider models")}
                    placeholder="gpt-5.4, claude-sonnet-4-6"
                    value={providerDialog.customModelsText}
                    onChange={(event) =>
                      setProviderDialog({
                        ...providerDialog,
                        customModelsText: event.currentTarget.value,
                      })
                    }
                  />
                </div>
              </div>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </DialogClose>
            <Button
              disabled={
                !canManageProviders ||
                busyKey !== null ||
                !providerDialog?.name.trim() ||
                !providerDialog?.baseUrl.trim()
              }
              onClick={() => void saveProvider()}
            >
              <T>Save provider</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* Account create/edit modal */}
      <Dialog
        open={accountDialog !== null}
        onOpenChange={(open) => {
          if (!open) setAccountDialog(null);
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {accountDialog?.id ? <T>Edit account</T> : <T>Add provider account</T>}
            </DialogTitle>
          </DialogHeader>
          {accountDialog ? (
            <DialogPanel>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label>{gt("Account label")}</Label>
                  <Input
                    aria-label={gt("Account label")}
                    value={accountDialog.label}
                    onChange={(event) =>
                      setAccountDialog({ ...accountDialog, label: event.currentTarget.value })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{gt("Auth type")}</Label>
                  <Select
                    value={accountDialog.authType}
                    onValueChange={(value) => {
                      if (value === "api-key" || value === "oauth" || value === "none") {
                        setAccountDialog({ ...accountDialog, authType: value });
                      }
                    }}
                  >
                    <SelectTrigger aria-label={gt("Account auth type")}>
                      <SelectValue>{authTypeLabel(accountDialog.authType, gt)}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="api-key">{gt("API key")}</SelectItem>
                      <SelectItem value="oauth">{gt("OAuth")}</SelectItem>
                      <SelectItem value="none">{gt("None (local)")}</SelectItem>
                    </SelectPopup>
                  </Select>
                </div>
                {accountDialog.authType === "api-key" ? (
                  <div className="space-y-1">
                    <Label>{gt("API key (write-only)")}</Label>
                    <Input
                      type="password"
                      font="mono"
                      aria-label={gt("Account API key")}
                      placeholder={
                        accountDialog.id ? gt("Leave blank to keep existing secret") : "sk-..."
                      }
                      value={accountDialog.apiKey}
                      onChange={(event) =>
                        setAccountDialog({ ...accountDialog, apiKey: event.currentTarget.value })
                      }
                    />
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>{gt("Weight")}</Label>
                    <Input
                      font="mono"
                      aria-label={gt("Account weight")}
                      value={accountDialog.weight}
                      onChange={(event) =>
                        setAccountDialog({ ...accountDialog, weight: event.currentTarget.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{gt("Priority")}</Label>
                    <Input
                      font="mono"
                      aria-label={gt("Account priority")}
                      value={accountDialog.priority}
                      onChange={(event) =>
                        setAccountDialog({ ...accountDialog, priority: event.currentTarget.value })
                      }
                    />
                  </div>
                </div>
              </div>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </DialogClose>
            <Button
              disabled={!canManageProviders || busyKey !== null || !accountDialog?.label.trim()}
              onClick={() => void saveAccount()}
            >
              <T>Save account</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>

      {/* OAuth PKCE / Device Code completion modal */}
      <Dialog
        open={oauthFlow !== null}
        onOpenChange={(open) => {
          if (!open) void handleCancelOAuth();
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              <T>Complete OAuth sign-in</T>
            </DialogTitle>
          </DialogHeader>
          {oauthFlow ? (
            <DialogPanel>
              <div className="space-y-3">
                {oauthFlow.userCode ? (
                  <Alert variant="info">
                    <AlertTitle>
                      <T>Device verification code</T>
                    </AlertTitle>
                    <AlertDescription>
                      <div className="flex items-center gap-2">
                        <code className="font-mono text-base font-semibold">
                          {oauthFlow.userCode}
                        </code>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => void writeTextToClipboard(oauthFlow.userCode!, undefined)}
                        >
                          <T>Copy code</T>
                        </Button>
                      </div>
                    </AlertDescription>
                  </Alert>
                ) : null}
                {oauthFlow.authorizationUrl ? (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">
                      <T>Open the authorization URL to sign in, then complete below.</T>
                    </p>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        void ensureLocalApi().shell.openExternal(oauthFlow.authorizationUrl!)
                      }
                    >
                      <T>Open sign-in page</T>
                    </Button>
                  </div>
                ) : null}
                {!oauthFlow.userCode ? (
                  <>
                    <div className="space-y-1">
                      <Label>{gt("Callback URL (optional)")}</Label>
                      <Input
                        font="mono"
                        aria-label={gt("OAuth callback URL")}
                        placeholder="http://127.0.0.1:1455/auth/callback?code=..."
                        value={oauthCallbackDraft}
                        onChange={(event) => setOauthCallbackDraft(event.currentTarget.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>{gt("Authorization code (optional)")}</Label>
                      <Input
                        font="mono"
                        aria-label={gt("OAuth authorization code")}
                        value={oauthCodeDraft}
                        onChange={(event) => setOauthCodeDraft(event.currentTarget.value)}
                      />
                    </div>
                  </>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  <T>
                    Flow ID: <Var>{oauthFlow.flowId}</Var>
                  </T>
                </p>
              </div>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => void handleCancelOAuth()}>
              <T>Cancel</T>
            </Button>
            <Button
              disabled={!canManageProviders || busyKey !== null}
              onClick={() => void handleCompleteOAuth()}
            >
              <T>Complete sign-in</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
