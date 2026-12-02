import type {
  EnvironmentId,
  LlmRouterSettingsSnapshot,
  LlmRouterVirtualKeyCreateResult,
  LlmRouterVirtualKeyMetadata,
} from "@thesubject/contracts";
import { CopyIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { T, useGT, Var } from "gt-react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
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
import { Switch } from "../../ui/switch";
import { toastManager } from "../../ui/toast";
import { SettingsRow, SettingsSection } from "../settingsLayout";
import { formatUsd, parseCommaSeparatedList } from "../LlmRouterSettings.logic";

interface VirtualKeyCreateDraft {
  readonly name: string;
  readonly allowedModelsText: string;
  readonly rpmLimit: string;
  readonly tpmLimit: string;
  readonly dailyBudgetUsd: string;
  readonly monthlyBudgetUsd: string;
}

function keyStatus(key: LlmRouterVirtualKeyMetadata) {
  if (key.revokedAt !== null) return "revoked" as const;
  if (!key.enabled) return "disabled" as const;
  return "active" as const;
}

function parseOptionalPositiveInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseOptionalNonNegativeNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function LlmRouterVirtualKeysSection({
  environmentId,
  snapshot,
  canManageProviders,
  settingProps,
}: {
  readonly environmentId: EnvironmentId;
  readonly snapshot: LlmRouterSettingsSnapshot;
  readonly canManageProviders: boolean;
  readonly settingProps: { readonly id: string; readonly title: string };
}) {
  const gt = useGT();
  const createVirtualKey = useAtomCommand(llmRouterEnvironment.commands.createVirtualKey);
  const updateVirtualKey = useAtomCommand(llmRouterEnvironment.commands.updateVirtualKey);
  const revokeVirtualKey = useAtomCommand(llmRouterEnvironment.commands.revokeVirtualKey);

  const [createDraft, setCreateDraft] = useState<VirtualKeyCreateDraft | null>(null);
  const [createdKeyResult, setCreatedKeyResult] = useState<LlmRouterVirtualKeyCreateResult | null>(
    null,
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const openCreate = () => {
    setCreatedKeyResult(null);
    setCreateDraft({
      name: "",
      allowedModelsText: "",
      rpmLimit: "",
      tpmLimit: "",
      dailyBudgetUsd: "",
      monthlyBudgetUsd: "",
    });
  };

  const handleCreate = async () => {
    if (!createDraft || !canManageProviders || busyKey !== null) return;
    const name = createDraft.name.trim();
    if (!name) return;
    const allowedModels = parseCommaSeparatedList(createDraft.allowedModelsText);
    setBusyKey("create-vk");
    const result = await createVirtualKey({
      environmentId,
      input: {
        name,
        allowedModels: allowedModels.length > 0 ? allowedModels : null,
        rpmLimit: parseOptionalPositiveInt(createDraft.rpmLimit),
        tpmLimit: parseOptionalPositiveInt(createDraft.tpmLimit),
        dailyBudgetUsd: parseOptionalNonNegativeNumber(createDraft.dailyBudgetUsd),
        monthlyBudgetUsd: parseOptionalNonNegativeNumber(createDraft.monthlyBudgetUsd),
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setCreatedKeyResult(result.value);
    }
  };

  const handleToggleEnabled = async (key: LlmRouterVirtualKeyMetadata, enabled: boolean) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`vk-toggle:${key.id}`);
    await updateVirtualKey({
      environmentId,
      input: { id: key.id, enabled },
    });
    setBusyKey(null);
  };

  const handleRevoke = async (id: string) => {
    if (!canManageProviders || busyKey !== null) return;
    setBusyKey(`vk-revoke:${id}`);
    await revokeVirtualKey({ environmentId, input: { id } });
    setBusyKey(null);
  };

  const copyRawKey = async (rawKey: string) => {
    const copied = await writeTextToClipboard(rawKey, undefined);
    if (copied) {
      toastManager.add({ type: "success", title: gt("Virtual key copied") });
    }
  };

  return (
    <>
      <SettingsSection
        {...settingProps}
        headerAction={
          <Button size="xs" variant="outline" disabled={!canManageProviders} onClick={openCreate}>
            <PlusIcon className="size-3" />
            <T>Create virtual key</T>
          </Button>
        }
      >
        {snapshot.virtualKeys.length === 0 ? (
          <SettingsRow
            title={gt("No virtual API keys")}
            description={gt(
              "Issue scoped sk-subj-... keys with model allowlists, RPM/TPM caps, and USD budgets.",
            )}
          />
        ) : (
          snapshot.virtualKeys.map((vk) => {
            const status = keyStatus(vk);
            return (
              <SettingsRow
                key={vk.id}
                title={
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span>{vk.name}</span>
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                      {vk.keyPrefix}…
                    </code>
                    <Badge
                      size="sm"
                      variant={
                        status === "active"
                          ? "success"
                          : status === "revoked"
                            ? "error"
                            : "secondary"
                      }
                    >
                      {status === "active"
                        ? gt("Active")
                        : status === "revoked"
                          ? gt("Revoked")
                          : gt("Disabled")}
                    </Badge>
                  </span>
                }
                description={
                  <span className="font-mono text-xs">
                    {vk.allowedModels && vk.allowedModels.length > 0
                      ? gt("Models: {models}", { models: vk.allowedModels.join(", ") })
                      : gt("Models: All")}
                    {" · "}
                    {gt("Today: {spent}", { spent: formatUsd(vk.spentTodayUsd) })}
                    {vk.dailyBudgetUsd !== null ? ` / ${formatUsd(vk.dailyBudgetUsd)}` : ""}
                    {" · "}
                    {gt("Month: {spent}", { spent: formatUsd(vk.spentMonthUsd) })}
                    {vk.monthlyBudgetUsd !== null ? ` / ${formatUsd(vk.monthlyBudgetUsd)}` : ""}
                    {vk.rpmLimit !== null ? ` · ${gt("{limit} RPM", { limit: vk.rpmLimit })}` : ""}
                    {vk.tpmLimit !== null ? ` · ${gt("{limit} TPM", { limit: vk.tpmLimit })}` : ""}
                  </span>
                }
                control={
                  <div className="flex items-center gap-2">
                    {status !== "revoked" ? (
                      <>
                        <Switch
                          aria-label={gt("Enable virtual key {name}", { name: vk.name })}
                          checked={vk.enabled}
                          disabled={!canManageProviders || busyKey !== null}
                          onCheckedChange={(checked) => void handleToggleEnabled(vk, checked)}
                        />
                        <Button
                          size="xs"
                          variant="destructive-outline"
                          disabled={!canManageProviders || busyKey !== null}
                          onClick={() => void handleRevoke(vk.id)}
                        >
                          <T>Revoke</T>
                        </Button>
                      </>
                    ) : null}
                  </div>
                }
              />
            );
          })
        )}
      </SettingsSection>

      <Dialog
        open={createDraft !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCreateDraft(null);
            setCreatedKeyResult(null);
          }
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {createdKeyResult ? <T>Virtual API key created</T> : <T>Create virtual API key</T>}
            </DialogTitle>
          </DialogHeader>
          {createdKeyResult ? (
            <DialogPanel>
              <div className="space-y-3">
                <Alert variant="warning">
                  <AlertTitle>
                    <T>Save this key now</T>
                  </AlertTitle>
                  <AlertDescription>
                    <T>
                      The raw key <Var>{createdKeyResult.keyPrefix}</Var>… is shown only once and
                      cannot be recovered after you close this dialog.
                    </T>
                  </AlertDescription>
                </Alert>
                <div className="flex items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded-lg border border-border bg-muted/50 px-3 py-2 font-mono text-xs select-all">
                    {createdKeyResult.rawKey}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void copyRawKey(createdKeyResult.rawKey)}
                  >
                    <CopyIcon className="size-3.5" />
                    <T>Copy</T>
                  </Button>
                </div>
              </div>
            </DialogPanel>
          ) : createDraft ? (
            <DialogPanel>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label>{gt("Key name")}</Label>
                  <Input
                    aria-label={gt("Virtual key name")}
                    placeholder={gt("e.g. Claude Code local")}
                    value={createDraft.name}
                    onChange={(event) =>
                      setCreateDraft({ ...createDraft, name: event.currentTarget.value })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{gt("Allowed models (optional, comma-separated)")}</Label>
                  <Input
                    font="mono"
                    aria-label={gt("Virtual key allowed models")}
                    placeholder="auto/coding, auto/fast"
                    value={createDraft.allowedModelsText}
                    onChange={(event) =>
                      setCreateDraft({
                        ...createDraft,
                        allowedModelsText: event.currentTarget.value,
                      })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>{gt("RPM limit")}</Label>
                    <Input
                      font="mono"
                      aria-label={gt("RPM limit")}
                      placeholder={gt("Unlimited")}
                      value={createDraft.rpmLimit}
                      onChange={(event) =>
                        setCreateDraft({ ...createDraft, rpmLimit: event.currentTarget.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{gt("TPM limit")}</Label>
                    <Input
                      font="mono"
                      aria-label={gt("TPM limit")}
                      placeholder={gt("Unlimited")}
                      value={createDraft.tpmLimit}
                      onChange={(event) =>
                        setCreateDraft({ ...createDraft, tpmLimit: event.currentTarget.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{gt("Daily USD budget")}</Label>
                    <Input
                      font="mono"
                      aria-label={gt("Daily USD budget")}
                      placeholder={gt("Unlimited")}
                      value={createDraft.dailyBudgetUsd}
                      onChange={(event) =>
                        setCreateDraft({
                          ...createDraft,
                          dailyBudgetUsd: event.currentTarget.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{gt("Monthly USD budget")}</Label>
                    <Input
                      font="mono"
                      aria-label={gt("Monthly USD budget")}
                      placeholder={gt("Unlimited")}
                      value={createDraft.monthlyBudgetUsd}
                      onChange={(event) =>
                        setCreateDraft({
                          ...createDraft,
                          monthlyBudgetUsd: event.currentTarget.value,
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </DialogPanel>
          ) : null}
          <DialogFooter>
            {createdKeyResult ? (
              <DialogClose render={<Button />}>
                <T>Done</T>
              </DialogClose>
            ) : (
              <>
                <DialogClose render={<Button variant="outline" />}>
                  <T>Cancel</T>
                </DialogClose>
                <Button
                  disabled={!canManageProviders || busyKey !== null || !createDraft?.name.trim()}
                  onClick={() => void handleCreate()}
                >
                  <T>Create key</T>
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
