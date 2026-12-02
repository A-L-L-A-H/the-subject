import type {
  EnvironmentId,
  LlmRouterCompressionPreset,
  LlmRouterPromptInjectionMode,
  LlmRouterSecretMaskingMode,
  LlmRouterSettingsSnapshot,
} from "@thesubject/contracts";
import { useState } from "react";
import { T, useGT, useMessages } from "gt-react";

import { useAtomCommand } from "~/state/use-atom-command";
import { llmRouterEnvironment } from "~/state/llmRouter";
import { Button } from "../../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import { toastManager } from "../../ui/toast";
import { SettingsRow, SettingsSection } from "../settingsLayout";
import {
  COMPRESSION_PRESET_LABELS,
  PROMPT_INJECTION_MODE_LABELS,
  SECRET_MASKING_MODE_LABELS,
} from "../LlmRouterSettings.logic";

const COMPRESSION_PRESETS: ReadonlyArray<LlmRouterCompressionPreset> = [
  "off",
  "lite",
  "balanced",
  "aggressive",
];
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

export function LlmRouterIntelligenceSection({
  environmentId,
  snapshot,
  canWriteSettings,
  settingProps,
}: {
  readonly environmentId: EnvironmentId;
  readonly snapshot: LlmRouterSettingsSnapshot;
  readonly canWriteSettings: boolean;
  readonly settingProps: { readonly id: string; readonly title: string };
}) {
  const gt = useGT();
  const m = useMessages();
  const updateSettings = useAtomCommand(llmRouterEnvironment.commands.updateSettings);
  const clearCache = useAtomCommand(llmRouterEnvironment.commands.clearCache);
  const [saving, setSaving] = useState(false);

  const saveCompression = async (patch: Partial<LlmRouterSettingsSnapshot["compression"]>) => {
    if (!canWriteSettings || saving) return;
    setSaving(true);
    await updateSettings({
      environmentId,
      input: {
        compression: {
          ...snapshot.compression,
          ...patch,
        },
      },
    });
    setSaving(false);
  };

  const saveCache = async (enabled: boolean) => {
    if (!canWriteSettings || saving) return;
    setSaving(true);
    await updateSettings({
      environmentId,
      input: {
        cache: {
          ...snapshot.cache,
          enabled,
        },
      },
    });
    setSaving(false);
  };

  const handleClearCache = async () => {
    if (!canWriteSettings || saving) return;
    setSaving(true);
    const result = await clearCache({ environmentId, input: {} });
    setSaving(false);
    if (result._tag === "Success") {
      toastManager.add({
        type: "success",
        title: gt("Cleared {count} cached responses", {
          count: result.value.clearedEntries,
        }),
      });
    }
  };

  const saveGuardrails = async (patch: Partial<LlmRouterSettingsSnapshot["guardrails"]>) => {
    if (!canWriteSettings || saving) return;
    setSaving(true);
    await updateSettings({
      environmentId,
      input: {
        guardrails: {
          ...snapshot.guardrails,
          ...patch,
        },
      },
    });
    setSaving(false);
  };

  return (
    <SettingsSection {...settingProps}>
      <SettingsRow
        title={gt("Context compression preset")}
        description={gt(
          "Trim repetitive tool outputs and stale context before forwarding requests upstream.",
        )}
        control={
          <div className="w-44">
            <Select
              value={snapshot.compression.defaultPreset}
              disabled={!canWriteSettings || saving}
              onValueChange={(value) => {
                if (value) {
                  void saveCompression({ defaultPreset: value as LlmRouterCompressionPreset });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt("Context compression preset")}>
                <SelectValue>
                  {m(COMPRESSION_PRESET_LABELS[snapshot.compression.defaultPreset])}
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
        }
      />
      <SettingsRow
        title={gt("Deduplicate repeated file reads")}
        description={gt("Collapse duplicate unchanged file read results across turns.")}
        control={
          <Switch
            aria-label={gt("Deduplicate repeated file reads")}
            checked={snapshot.compression.deduplicateFileReads}
            disabled={!canWriteSettings || saving}
            onCheckedChange={(checked) => void saveCompression({ deduplicateFileReads: checked })}
          />
        }
      />
      <SettingsRow
        title={gt("Deterministic cache (temp = 0)")}
        description={gt(
          "Cache identical deterministic completions (TTL {ttl}s, max {entries} entries).",
          {
            ttl: snapshot.cache.ttlSeconds,
            entries: snapshot.cache.maxEntries,
          },
        )}
        control={
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={!canWriteSettings || saving}
              onClick={() => void handleClearCache()}
            >
              <T>Clear cache</T>
            </Button>
            <Switch
              aria-label={gt("Enable deterministic cache")}
              checked={snapshot.cache.enabled}
              disabled={!canWriteSettings || saving}
              onCheckedChange={(checked) => void saveCache(checked)}
            />
          </div>
        }
      />
      <SettingsRow
        title={gt("Secret vault-masking")}
        description={gt(
          "Detect API keys and credentials in outbound prompts; reversible mode restores masked tokens in responses.",
        )}
        control={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <Select
                value={snapshot.guardrails.secretMaskingMode}
                disabled={!canWriteSettings || saving}
                onValueChange={(value) => {
                  if (value) {
                    void saveGuardrails({
                      secretMaskingMode: value as LlmRouterSecretMaskingMode,
                    });
                  }
                }}
              >
                <SelectTrigger size="sm" aria-label={gt("Secret vault-masking mode")}>
                  <SelectValue>
                    {m(SECRET_MASKING_MODE_LABELS[snapshot.guardrails.secretMaskingMode])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {SECRET_MASKING_MODES.map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {m(SECRET_MASKING_MODE_LABELS[mode])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            <Switch
              aria-label={gt("Reversible secret redaction")}
              checked={snapshot.guardrails.reversibleRedaction}
              disabled={!canWriteSettings || saving}
              onCheckedChange={(checked) => void saveGuardrails({ reversibleRedaction: checked })}
            />
          </div>
        }
      />
      <SettingsRow
        title={gt("Prompt-injection screener")}
        description={gt("Screen inbound tool and user messages for prompt-injection patterns.")}
        control={
          <div className="w-44">
            <Select
              value={snapshot.guardrails.promptInjectionMode}
              disabled={!canWriteSettings || saving}
              onValueChange={(value) => {
                if (value) {
                  void saveGuardrails({
                    promptInjectionMode: value as LlmRouterPromptInjectionMode,
                  });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt("Prompt-injection screener mode")}>
                <SelectValue>
                  {m(PROMPT_INJECTION_MODE_LABELS[snapshot.guardrails.promptInjectionMode])}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {PROMPT_INJECTION_MODES.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {m(PROMPT_INJECTION_MODE_LABELS[mode])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        }
      />
    </SettingsSection>
  );
}
