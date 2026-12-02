import type {
  EnvironmentId,
  LlmRouterCombo,
  LlmRouterComboStep,
  LlmRouterComboStrategy,
  LlmRouterCompressionPreset,
  LlmRouterFallbackTrigger,
  LlmRouterGetMetricsResult,
  LlmRouterModelInfo,
  LlmRouterRoutingMode,
  LlmRouterSettingsSnapshot,
} from "@thesubject/contracts";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { T, useGT, useMessages } from "gt-react";

import { llmRouterEnvironment } from "~/state/llmRouter";
import { useAtomCommand } from "~/state/use-atom-command";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../ui/table";
import { SettingsRow, SettingsSection } from "../settingsLayout";
import {
  COMBO_STRATEGY_LABELS,
  COMPRESSION_PRESET_LABELS,
  FALLBACK_TRIGGER_OPTIONS,
  moveComboStep,
  ROUTING_MODE_LABELS,
  sortTruthBanditRows,
} from "../LlmRouterSettings.logic";

const STRATEGIES: ReadonlyArray<LlmRouterComboStrategy> = [
  "priority-fallback",
  "weighted",
  "round-robin",
  "least-latency",
];
const ROUTING_MODES: ReadonlyArray<LlmRouterRoutingMode> = [
  "local-first",
  "local-only",
  "hybrid",
  "remote-first",
  "remote-only",
  "airgapped",
];
const COMPRESSION_PRESETS: ReadonlyArray<LlmRouterCompressionPreset> = [
  "off",
  "lite",
  "balanced",
  "aggressive",
];

interface ComboStepDraft extends LlmRouterComboStep {
  readonly draftKey: string;
}

interface ComboDraft {
  readonly id?: string;
  readonly name: string;
  readonly strategy: LlmRouterComboStrategy;
  readonly compressionPreset: LlmRouterCompressionPreset;
  readonly fallbackOn: ReadonlyArray<LlmRouterFallbackTrigger>;
  readonly steps: ReadonlyArray<ComboStepDraft>;
  readonly enabled: boolean;
}

let nextStepDraftId = 0;
function makeStepDraft(step: LlmRouterComboStep): ComboStepDraft {
  nextStepDraftId += 1;
  return { ...step, draftKey: `step-${nextStepDraftId}` };
}

export function LlmRouterCombosSection({
  environmentId,
  snapshot,
  models,
  metrics,
  canWriteSettings,
  settingProps,
}: {
  readonly environmentId: EnvironmentId;
  readonly snapshot: LlmRouterSettingsSnapshot;
  readonly models: ReadonlyArray<LlmRouterModelInfo>;
  readonly metrics: LlmRouterGetMetricsResult | null;
  readonly canWriteSettings: boolean;
  readonly settingProps: { readonly id: string; readonly title: string };
}) {
  const gt = useGT();
  const m = useMessages();
  const upsertCombo = useAtomCommand(llmRouterEnvironment.commands.upsertCombo);
  const deleteCombo = useAtomCommand(llmRouterEnvironment.commands.deleteCombo);
  const updateSettings = useAtomCommand(llmRouterEnvironment.commands.updateSettings);

  const [comboDialog, setComboDialog] = useState<ComboDraft | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const defaultProviderId = snapshot.providers[0]?.id ?? "";
  const availableModels = models.filter((entry) => !entry.isAutoAlias && !entry.isCombo);
  const banditRows = sortTruthBanditRows(metrics?.banditStats ?? []);

  const openCreateCombo = () => {
    setComboDialog({
      name: "",
      strategy: "priority-fallback",
      compressionPreset: "balanced",
      fallbackOn: ["transient_rpm", "server_error", "timeout"],
      steps: defaultProviderId
        ? [
            makeStepDraft({
              providerId: defaultProviderId,
              modelId: availableModels[0]?.id ?? "gpt-5.4",
            }),
          ]
        : [],
      enabled: true,
    });
  };

  const openEditCombo = (combo: LlmRouterCombo) => {
    setComboDialog({
      id: combo.id,
      name: combo.name,
      strategy: combo.strategy,
      compressionPreset: combo.compressionPreset,
      fallbackOn: [...combo.fallbackOn],
      steps: combo.steps.map((step) => makeStepDraft(step)),
      enabled: combo.enabled,
    });
  };

  const saveCombo = async () => {
    if (!comboDialog || !canWriteSettings || busyKey !== null) return;
    const name = comboDialog.name.trim();
    if (!name || comboDialog.steps.length === 0) return;
    setBusyKey("save-combo");
    const result = await upsertCombo({
      environmentId,
      input: {
        ...(comboDialog.id ? { id: comboDialog.id } : {}),
        name,
        strategy: comboDialog.strategy,
        compressionPreset: comboDialog.compressionPreset,
        fallbackOn: [...comboDialog.fallbackOn],
        steps: comboDialog.steps.map(({ draftKey: _draftKey, ...step }) => step),
        enabled: comboDialog.enabled,
      },
    });
    setBusyKey(null);
    if (result._tag === "Success") {
      setComboDialog(null);
    }
  };

  const toggleComboEnabled = async (combo: LlmRouterCombo, enabled: boolean) => {
    if (!canWriteSettings || busyKey !== null) return;
    setBusyKey(`combo-toggle:${combo.id}`);
    await upsertCombo({
      environmentId,
      input: {
        id: combo.id,
        name: combo.name,
        strategy: combo.strategy,
        compressionPreset: combo.compressionPreset,
        fallbackOn: [...combo.fallbackOn],
        steps: [...combo.steps],
        enabled,
      },
    });
    setBusyKey(null);
  };

  const handleDeleteCombo = async (comboId: string) => {
    if (!canWriteSettings || busyKey !== null) return;
    setBusyKey(`combo-del:${comboId}`);
    await deleteCombo({ environmentId, input: { comboId } });
    setBusyKey(null);
  };

  const saveAutoPolicy = async (patch: Partial<LlmRouterSettingsSnapshot["autoPolicy"]>) => {
    if (!canWriteSettings || busyKey !== null) return;
    setBusyKey("save-policy");
    await updateSettings({
      environmentId,
      input: {
        autoPolicy: {
          ...snapshot.autoPolicy,
          ...patch,
        },
      },
    });
    setBusyKey(null);
  };

  const kvAffinityEnabled = snapshot.autoPolicy.cacheAffinityWeight > 0;

  return (
    <>
      <SettingsSection
        {...settingProps}
        headerAction={
          <Button
            size="xs"
            variant="outline"
            disabled={!canWriteSettings}
            onClick={openCreateCombo}
          >
            <PlusIcon className="size-3" />
            <T>Add combo</T>
          </Button>
        }
      >
        <SettingsRow
          title={gt("Airgap & locality mode")}
          description={gt("Control how auto/* routes select between local and remote providers.")}
          control={
            <div className="w-52">
              <Select
                value={snapshot.autoPolicy.routingMode}
                disabled={!canWriteSettings || busyKey !== null}
                onValueChange={(value) => {
                  if (value) {
                    void saveAutoPolicy({ routingMode: value as LlmRouterRoutingMode });
                  }
                }}
              >
                <SelectTrigger size="sm" aria-label={gt("Auto-router locality mode")}>
                  <SelectValue>
                    {m(ROUTING_MODE_LABELS[snapshot.autoPolicy.routingMode])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {ROUTING_MODES.map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {m(ROUTING_MODE_LABELS[mode])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          title={gt("KV-cache affinity routing")}
          description={gt(
            "Pin multi-turn sessions to warm prefix-cache routes (weight: {weight}).",
            { weight: snapshot.autoPolicy.cacheAffinityWeight },
          )}
          control={
            <Switch
              aria-label={gt("Enable KV-cache affinity")}
              checked={kvAffinityEnabled}
              disabled={!canWriteSettings || busyKey !== null}
              onCheckedChange={(checked) =>
                void saveAutoPolicy({ cacheAffinityWeight: checked ? 0.35 : 0 })
              }
            />
          }
        />

        {snapshot.combos.length === 0 ? (
          <SettingsRow
            title={gt("No custom combos")}
            description={gt(
              "Create ordered fallback chains or weighted pools usable via their combo ID.",
            )}
          />
        ) : (
          snapshot.combos.map((combo) => (
            <SettingsRow
              key={combo.id}
              title={
                <span className="flex flex-wrap items-center gap-1.5">
                  <span>{combo.name}</span>
                  <Badge size="sm" variant="outline">
                    {m(COMBO_STRATEGY_LABELS[combo.strategy])}
                  </Badge>
                  <Badge size="sm" variant="secondary">
                    {gt("{count} steps", { count: combo.steps.length })}
                  </Badge>
                </span>
              }
              description={
                <span className="font-mono text-xs">
                  {combo.steps.map((s) => `${s.providerId}/${s.modelId}`).join(" → ")}
                </span>
              }
              control={
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={!canWriteSettings}
                    onClick={() => openEditCombo(combo)}
                  >
                    <T>Edit</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={gt("Delete combo {name}", { name: combo.name })}
                    disabled={!canWriteSettings || busyKey !== null}
                    onClick={() => void handleDeleteCombo(combo.id)}
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                  <Switch
                    aria-label={gt("Enable combo {name}", { name: combo.name })}
                    checked={combo.enabled}
                    disabled={!canWriteSettings || busyKey !== null}
                    onCheckedChange={(checked) => void toggleComboEnabled(combo, checked)}
                  />
                </div>
              }
            />
          ))
        )}

        <SettingsRow
          title={gt("Execution-truth bandit leaderboard")}
          description={gt(
            "Thompson-sampling outcomes learned from test, build, and revert verification signals.",
          )}
        >
          {banditRows.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">
              <T>No execution-truth observations recorded yet.</T>
            </p>
          ) : (
            <div className="mt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{gt("Model")}</TableHead>
                    <TableHead>{gt("Task / Language")}</TableHead>
                    <TableHead>{gt("EWMA")}</TableHead>
                    <TableHead>{gt("Alpha / Beta")}</TableHead>
                    <TableHead>{gt("Pass / Total")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {banditRows.map((row) => (
                    <TableRow
                      key={`${row.repoKey}:${row.language}:${row.taskKind}:${row.providerModelKey}`}
                    >
                      <TableCell>
                        <span className="font-mono">{row.providerModelKey}</span>
                      </TableCell>
                      <TableCell>
                        <span className="text-muted-foreground">
                          {row.taskKind} · {row.language}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono tabular-nums">
                          {(row.ewmaScore * 100).toFixed(1)}%
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono tabular-nums">
                          {row.alpha.toFixed(1)} / {row.beta.toFixed(1)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono tabular-nums">
                          {row.successCount} / {row.totalObservations}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </SettingsRow>
      </SettingsSection>

      {/* Combo builder modal */}
      <Dialog
        open={comboDialog !== null}
        onOpenChange={(open) => {
          if (!open) setComboDialog(null);
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              {comboDialog?.id ? <T>Edit routing combo</T> : <T>Create routing combo</T>}
            </DialogTitle>
          </DialogHeader>
          {comboDialog ? (
            <DialogPanel>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label>{gt("Combo name")}</Label>
                  <Input
                    aria-label={gt("Combo name")}
                    placeholder={gt("e.g. coding-primary")}
                    value={comboDialog.name}
                    onChange={(event) =>
                      setComboDialog({ ...comboDialog, name: event.currentTarget.value })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>{gt("Strategy")}</Label>
                    <Select
                      value={comboDialog.strategy}
                      onValueChange={(value) => {
                        if (value) {
                          setComboDialog({
                            ...comboDialog,
                            strategy: value as LlmRouterComboStrategy,
                          });
                        }
                      }}
                    >
                      <SelectTrigger aria-label={gt("Combo strategy")}>
                        <SelectValue>{m(COMBO_STRATEGY_LABELS[comboDialog.strategy])}</SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {STRATEGIES.map((strategy) => (
                          <SelectItem key={strategy} value={strategy}>
                            {m(COMBO_STRATEGY_LABELS[strategy])}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>{gt("Compression")}</Label>
                    <Select
                      value={comboDialog.compressionPreset}
                      onValueChange={(value) => {
                        if (value) {
                          setComboDialog({
                            ...comboDialog,
                            compressionPreset: value as LlmRouterCompressionPreset,
                          });
                        }
                      }}
                    >
                      <SelectTrigger aria-label={gt("Combo compression preset")}>
                        <SelectValue>
                          {m(COMPRESSION_PRESET_LABELS[comboDialog.compressionPreset])}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {COMPRESSION_PRESETS.map((preset) => (
                          <SelectItem key={preset} value={preset}>
                            {m(COMPRESSION_PRESET_LABELS[preset])}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>{gt("Ordered steps")}</Label>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={snapshot.providers.length === 0}
                      onClick={() =>
                        setComboDialog({
                          ...comboDialog,
                          steps: [
                            ...comboDialog.steps,
                            makeStepDraft({
                              providerId: defaultProviderId,
                              modelId: availableModels[0]?.id ?? "gpt-5.4",
                            }),
                          ],
                        })
                      }
                    >
                      <PlusIcon className="size-3" />
                      <T>Add step</T>
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {comboDialog.steps.map((step, index) => (
                      <div
                        key={step.draftKey}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 p-2"
                      >
                        <span className="font-mono text-xs text-muted-foreground">
                          #{index + 1}
                        </span>
                        <div className="min-w-36 flex-1">
                          <Select
                            value={step.providerId}
                            onValueChange={(value) => {
                              if (!value) return;
                              const nextSteps = comboDialog.steps.map((item, i) =>
                                i === index ? { ...item, providerId: value } : item,
                              );
                              setComboDialog({ ...comboDialog, steps: nextSteps });
                            }}
                          >
                            <SelectTrigger size="sm" aria-label={gt("Step provider")}>
                              <SelectValue>{step.providerId}</SelectValue>
                            </SelectTrigger>
                            <SelectPopup>
                              {snapshot.providers.map((provider) => (
                                <SelectItem key={provider.id} value={provider.id}>
                                  {provider.name}
                                </SelectItem>
                              ))}
                            </SelectPopup>
                          </Select>
                        </div>
                        <div className="min-w-36 flex-1">
                          <Input
                            size="sm"
                            font="mono"
                            aria-label={gt("Step model ID")}
                            value={step.modelId}
                            onChange={(event) => {
                              const modelId = event.currentTarget.value;
                              const nextSteps = comboDialog.steps.map((item, i) =>
                                i === index ? { ...item, modelId } : item,
                              );
                              setComboDialog({ ...comboDialog, steps: nextSteps });
                            }}
                          />
                        </div>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt("Move step up")}
                          disabled={index === 0}
                          onClick={() =>
                            setComboDialog({
                              ...comboDialog,
                              steps: moveComboStep(comboDialog.steps, index, -1),
                            })
                          }
                        >
                          <ArrowUpIcon className="size-3" />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt("Move step down")}
                          disabled={index === comboDialog.steps.length - 1}
                          onClick={() =>
                            setComboDialog({
                              ...comboDialog,
                              steps: moveComboStep(comboDialog.steps, index, 1),
                            })
                          }
                        >
                          <ArrowDownIcon className="size-3" />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt("Remove step")}
                          disabled={comboDialog.steps.length <= 1}
                          onClick={() =>
                            setComboDialog({
                              ...comboDialog,
                              steps: comboDialog.steps.filter((_, i) => i !== index),
                            })
                          }
                        >
                          <Trash2Icon className="size-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>{gt("Fallback triggers")}</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {FALLBACK_TRIGGER_OPTIONS.map((option) => {
                      const checked = comboDialog.fallbackOn.includes(option.value);
                      return (
                        <label key={option.value} className="flex items-center gap-2 text-xs">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(nextChecked) => {
                              const nextTriggers = nextChecked
                                ? [...comboDialog.fallbackOn, option.value]
                                : comboDialog.fallbackOn.filter((t) => t !== option.value);
                              setComboDialog({ ...comboDialog, fallbackOn: nextTriggers });
                            }}
                          />
                          <span>{m(option.label)}</span>
                        </label>
                      );
                    })}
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
              disabled={
                !canWriteSettings ||
                busyKey !== null ||
                !comboDialog?.name.trim() ||
                (comboDialog?.steps.length ?? 0) === 0
              }
              onClick={() => void saveCombo()}
            >
              <T>Save combo</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
