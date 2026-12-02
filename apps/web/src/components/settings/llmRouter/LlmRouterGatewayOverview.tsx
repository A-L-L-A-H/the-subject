import type { EnvironmentId, LlmRouterSettingsSnapshot } from "@thesubject/contracts";
import { CopyIcon } from "lucide-react";
import { useState } from "react";
import { T, useGT } from "gt-react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { useAtomCommand } from "~/state/use-atom-command";
import { llmRouterEnvironment } from "~/state/llmRouter";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Switch } from "../../ui/switch";
import { toastManager } from "../../ui/toast";
import { Toggle, ToggleGroup } from "../../ui/toggle-group";
import { SettingsRow, SettingsSection } from "../settingsLayout";
import {
  buildCliSnippet,
  buildGatewayEndpoints,
  DEFAULT_LOOPBACK_GATEWAY_PORT,
  resolveGatewayOrigin,
  type GatewayCliTool,
} from "../LlmRouterSettings.logic";

export function LlmRouterGatewayOverview({
  environmentId,
  environmentHttpBaseUrl,
  snapshot,
  canWriteSettings,
  settingProps,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentHttpBaseUrl: string | null;
  readonly snapshot: LlmRouterSettingsSnapshot;
  readonly canWriteSettings: boolean;
  readonly settingProps: { readonly id: string; readonly title: string };
}) {
  const gt = useGT();
  const updateSettings = useAtomCommand(llmRouterEnvironment.commands.updateSettings);
  const [portDraft, setPortDraft] = useState(
    String(snapshot.gatewayPort ?? DEFAULT_LOOPBACK_GATEWAY_PORT),
  );
  const [cliTool, setCliTool] = useState<GatewayCliTool>("codex");
  const [saving, setSaving] = useState(false);

  const fallbackOrigin = typeof window === "undefined" ? null : window.location.origin;
  const origin = resolveGatewayOrigin({
    environmentHttpBaseUrl,
    gatewayEnabled: snapshot.gatewayEnabled,
    gatewayPort: snapshot.gatewayPort,
    fallbackOrigin,
  });
  const endpoints = buildGatewayEndpoints(origin);
  const snippet = buildCliSnippet(cliTool, origin);

  const copyValue = async (label: string, text: string) => {
    const copied = await writeTextToClipboard(text, undefined);
    if (copied) {
      toastManager.add({
        type: "success",
        title: gt("{label} copied", { label }),
      });
    } else {
      toastManager.add({
        type: "error",
        title: gt("Failed to copy {label}", { label }),
      });
    }
  };

  const applyLoopback = async (enabled: boolean, portText: string) => {
    if (!canWriteSettings || saving) return;
    const parsedPort = Number(portText.trim());
    const validPort =
      Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
        ? parsedPort
        : DEFAULT_LOOPBACK_GATEWAY_PORT;
    setSaving(true);
    await updateSettings({
      environmentId,
      input: {
        gatewayEnabled: enabled,
        gatewayPort: validPort,
      },
    });
    setSaving(false);
  };

  return (
    <SettingsSection
      {...settingProps}
      headerAction={
        <Badge variant={snapshot.gatewayEnabled ? "success" : "secondary"}>
          {snapshot.gatewayEnabled && snapshot.gatewayPort !== null
            ? gt("Loopback 127.0.0.1:{port}", { port: snapshot.gatewayPort })
            : gt("Server HTTP /v1")}
        </Badge>
      }
    >
      <SettingsRow
        title={gt("OpenAI-compatible base URL")}
        description={gt(
          "Works with Codex, OpenCode, Cursor, and OpenAI SDKs (/v1/chat/completions, /v1/responses, /v1/embeddings).",
        )}
        control={
          <div className="flex min-w-0 items-center gap-2">
            <code className="max-w-xs truncate rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">
              {endpoints.openAiBaseUrl}
            </code>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void copyValue(gt("OpenAI base URL"), endpoints.openAiBaseUrl)}
            >
              <CopyIcon className="size-3" />
              <T>Copy</T>
            </Button>
          </div>
        }
      />
      <SettingsRow
        title={gt("Anthropic-compatible base URL")}
        description={gt("Works with Claude Code and Anthropic SDKs (routes /v1/messages).")}
        control={
          <div className="flex min-w-0 items-center gap-2">
            <code className="max-w-xs truncate rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">
              {endpoints.anthropicBaseUrl}
            </code>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void copyValue(gt("Anthropic base URL"), endpoints.anthropicBaseUrl)}
            >
              <CopyIcon className="size-3" />
              <T>Copy</T>
            </Button>
          </div>
        }
      />
      <SettingsRow
        title={gt("Dedicated loopback port (127.0.0.1)")}
        description={gt(
          "Expose a dedicated local gateway listener on 127.0.0.1 (default port 20128) in addition to the main server.",
        )}
        control={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-24">
              <Input
                size="sm"
                font="mono"
                aria-label={gt("Loopback gateway port")}
                value={portDraft}
                disabled={!canWriteSettings || saving}
                onChange={(event) => setPortDraft(event.currentTarget.value)}
              />
            </div>
            <Button
              size="xs"
              variant="outline"
              disabled={!canWriteSettings || saving}
              onClick={() => void applyLoopback(snapshot.gatewayEnabled, portDraft)}
            >
              <T>Save port</T>
            </Button>
            <Switch
              aria-label={gt("Enable dedicated loopback port")}
              checked={snapshot.gatewayEnabled}
              disabled={!canWriteSettings || saving}
              onCheckedChange={(checked) => void applyLoopback(checked, portDraft)}
            />
          </div>
        }
      />
      <SettingsRow
        title={gt("Quick CLI setup")}
        description={gt("Copy environment variables and commands for external coding CLIs.")}
      >
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              value={[cliTool]}
              onValueChange={(values) => {
                const next = values[0] as GatewayCliTool | undefined;
                if (next) setCliTool(next);
              }}
            >
              <Toggle value="codex">Codex</Toggle>
              <Toggle value="claude-code">Claude Code</Toggle>
              <Toggle value="opencode">OpenCode</Toggle>
              <Toggle value="curl">curl</Toggle>
            </ToggleGroup>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void copyValue(gt("CLI snippet"), snippet)}
            >
              <CopyIcon className="size-3" />
              <T>Copy snippet</T>
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-border/60 bg-muted/40 p-3 font-mono text-xs text-foreground">
            <code>{snippet}</code>
          </pre>
        </div>
      </SettingsRow>
    </SettingsSection>
  );
}
