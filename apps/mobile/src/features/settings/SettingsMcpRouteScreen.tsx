import {
  McpServerName,
  mcpServerTransportSummary,
  type EnvironmentId,
  type McpServerConfig,
  type McpServerTransport,
} from "@thesubject/contracts";
import { errorDisplayMessage } from "@thesubject/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@thesubject/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { useGT, useMessages } from "gt-react-native";
import * as Schema from "effect/Schema";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSettingsEnvironmentMenu } from "./components/SettingsEnvironmentFilterHeader";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import { useSettingsEnvironmentFilter, type SettingsTarget } from "./settings-environment-filter";

type TransportDraftKind = "stdio" | "http";

const isValidMcpServerName = Schema.is(McpServerName);

export function SettingsMcpRouteScreen() {
  const gt = useGT();
  const environmentMenu = useSettingsEnvironmentMenu();
  const { selectedTargets } = useSettingsEnvironmentFilter();
  const insets = useSafeAreaInsets();

  return (
    <SettingsScreen title={gt("MCP Servers")} menus={[environmentMenu]}>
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
              "Select a connected environment to inspect, configure, or sign in to MCP servers.",
            )}
          />
        ) : (
          selectedTargets.map((environment) => (
            <McpEnvironmentPanel key={environment.environmentId} environment={environment} />
          ))
        )}
      </ScreenScrollView>
    </SettingsScreen>
  );
}

function McpEnvironmentPanel({ environment }: { readonly environment: SettingsTarget }) {
  const gt = useGT();
  const resolve = useMessages();
  const environmentId: EnvironmentId = environment.environmentId;

  const canWriteSettings = useAtomValue(
    serverEnvironment.updateSettings.permissionAtom(environmentId),
  );
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "mcp server settings update",
    reportFailure: false,
    reportDefect: false,
  });

  const [nameInput, setNameInput] = useState("");
  const [transportKind, setTransportKind] = useState<TransportDraftKind>("stdio");
  const [commandInput, setCommandInput] = useState("");
  const [argsInput, setArgsInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [headerNameInput, setHeaderNameInput] = useState("");
  const [headerValueInput, setHeaderValueInput] = useState("");
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const configuredServers = environment.serverConfig.settings.mcpServers ?? {};
  const entries = Object.entries(configuredServers).sort(([a], [b]) => a.localeCompare(b));
  const oauthEntries = entries.filter(
    ([, config]) => config.enabled && config.transport.type === "http",
  );

  const savePatch = async (
    actionKey: string,
    patch: Readonly<Record<string, McpServerConfig | null>>,
    successNotice: string,
    onSuccess?: () => void,
  ) => {
    if (!canWriteSettings || pendingRef.current) return;
    pendingRef.current = true;
    setPendingAction(actionKey);
    setErrorMessage(null);
    setNoticeMessage(null);
    const result = await updateSettings({
      environmentId,
      input: { patch: { mcpServers: patch } },
    });
    pendingRef.current = false;
    setPendingAction(null);
    if (result._tag === "Success") {
      setNoticeMessage(successNotice);
      onSuccess?.();
    } else if (!isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setErrorMessage(
        failure instanceof Error
          ? (errorDisplayMessage(failure, resolve) ?? failure.message)
          : gt("Could not update MCP servers."),
      );
    }
  };

  const handleToggleServer = (name: string, config: McpServerConfig, enabled: boolean) => {
    void savePatch(
      `toggle:${name}`,
      { [name]: { ...config, enabled } },
      enabled
        ? gt("Enabled MCP server {name}.", { name })
        : gt("Disabled MCP server {name}.", { name }),
    );
  };

  const handleRemoveServer = (name: string) => {
    if (!canWriteSettings || pendingRef.current) return;
    Dialog.alert(
      gt("Remove MCP server"),
      gt("Remove {name} from {environment}?", { name, environment: environment.label }),
      [
        { text: gt("Cancel"), style: "cancel" },
        {
          text: gt("Remove"),
          style: "destructive",
          onPress: () => {
            void savePatch(
              `remove:${name}`,
              { [name]: null },
              gt("Removed MCP server {name}.", { name }),
            );
          },
        },
      ],
    );
  };

  const handleAddHeader = (name: string, config: McpServerConfig) => {
    if (config.transport.type !== "http") return;
    const headerName = headerNameInput.trim();
    const value = headerValueInput.trim();
    if (!headerName || !value) {
      setErrorMessage(gt("Enter both a header name and value."));
      return;
    }
    const headers = [...config.transport.headers, { name: headerName, value, sensitive: true }];
    void savePatch(
      `header:${name}`,
      { [name]: { ...config, transport: { ...config.transport, headers } } },
      gt("Saved header for {name}.", { name }),
      () => {
        setHeaderNameInput("");
        setHeaderValueInput("");
      },
    );
  };

  const handleAddServer = () => {
    if (!canWriteSettings || pendingRef.current) return;
    const trimmedName = nameInput.trim();
    if (!isValidMcpServerName(trimmedName)) {
      setErrorMessage(
        gt(
          "Server name must start with a lowercase letter, use only a-z, 0-9, -, or _, and not be reserved.",
        ),
      );
      return;
    }

    let transport: McpServerTransport;
    if (transportKind === "stdio") {
      const command = commandInput.trim();
      if (!command) {
        setErrorMessage(gt("Enter a command for stdio MCP servers."));
        return;
      }
      const args = argsInput
        .trim()
        .split(/\s+/)
        .filter((part) => part.length > 0);
      transport = { type: "stdio", command, args, env: [] };
    } else {
      const url = urlInput.trim();
      if (!url) {
        setErrorMessage(gt("Enter an HTTP endpoint URL for remote MCP servers."));
        return;
      }
      transport = { type: "http", url, headers: [] };
    }

    void savePatch(
      "add-server",
      { [trimmedName]: { enabled: true, transport } },
      gt("Added MCP server {name}.", { name: trimmedName }),
      () => {
        setNameInput("");
        setCommandInput("");
        setArgsInput("");
        setUrlInput("");
      },
    );
  };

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
        title={gt("{environment} · Configured Servers", { environment: environment.label })}
        footer={gt(
          "Configured MCP servers are injected into provider sessions alongside the built-in subject-code server. OAuth starts from a thread when a server asks for sign-in.",
        )}
      >
        {!canWriteSettings ? (
          <View className="p-4">
            <Notice
              icon="info.circle"
              message={gt("Adding, toggling, or removing MCP servers requires settings:write.")}
            />
          </View>
        ) : null}

        {entries.length === 0 ? (
          <View className="p-4">
            <EmptyState
              title={gt("No MCP servers configured")}
              detail={gt(
                "Add a stdio command or HTTP endpoint below to expose MCP tools to agents.",
              )}
            />
          </View>
        ) : (
          entries.map(([name, config], index) => {
            const summary = mcpServerTransportSummary(config.transport);
            const variableCount =
              config.transport.type === "stdio"
                ? config.transport.env.length
                : config.transport.headers.length;
            return (
              <View key={name} className={index > 0 ? "border-t border-border-subtle" : undefined}>
                <SettingsSwitchRow
                  icon="cable.connector"
                  label={name}
                  subtitle={
                    variableCount > 0
                      ? gt("{type} · {summary} · {count} vars", {
                          type: config.transport.type,
                          summary,
                          count: variableCount,
                        })
                      : gt("{type} · {summary}", {
                          type: config.transport.type,
                          summary,
                        })
                  }
                  value={config.enabled}
                  disabled={!canWriteSettings || pendingAction !== null}
                  onValueChange={(enabled) => handleToggleServer(name, config, enabled)}
                />
                {config.transport.type === "http" ? (
                  <View className="gap-2 border-t border-border-subtle p-4">
                    <Text textRole="footnote" className="text-foreground-muted">
                      {config.enabled
                        ? gt("OAuth status: available from thread sign-in")
                        : gt("OAuth status: server disabled")}
                    </Text>
                    <Text className="text-sm text-foreground-muted">
                      {gt("Endpoint: {url}", { url: config.transport.url })}
                    </Text>
                    {canWriteSettings ? (
                      <View className="gap-2">
                        <AppTextInput
                          accessibilityLabel={gt("MCP OAuth header name")}
                          value={headerNameInput}
                          onChangeText={setHeaderNameInput}
                          autoCapitalize="none"
                          autoCorrect={false}
                          placeholder={gt("Header name, e.g. Authorization")}
                          editable={pendingAction === null}
                          className="min-h-11 rounded-xl px-3 py-2 text-base"
                        />
                        <AppTextInput
                          accessibilityLabel={gt("MCP OAuth header value")}
                          value={headerValueInput}
                          onChangeText={setHeaderValueInput}
                          autoCapitalize="none"
                          autoCorrect={false}
                          secureTextEntry
                          placeholder={gt("Header value or token")}
                          editable={pendingAction === null}
                          className="min-h-11 rounded-xl px-3 py-2 text-base"
                        />
                        <ListActionRow
                          icon={{ ios: "lock.fill", android: "lock" }}
                          label={
                            pendingAction === `header:${name}`
                              ? gt("Saving header…")
                              : gt("Save OAuth header")
                          }
                          disabled={pendingAction !== null}
                          loading={pendingAction === `header:${name}`}
                          onPress={() => handleAddHeader(name, config)}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
                <View className="border-t border-border-subtle">
                  <ListActionRow
                    icon="trash"
                    tone="danger"
                    label={
                      pendingAction === `remove:${name}`
                        ? gt("Removing {name}…", { name })
                        : gt("Remove {name}", { name })
                    }
                    disabled={!canWriteSettings || pendingAction !== null}
                    loading={pendingAction === `remove:${name}`}
                    onPress={() => handleRemoveServer(name)}
                  />
                </View>
              </View>
            );
          })
        )}
      </SettingsSection>

      <SettingsSection
        title={gt("OAuth Status")}
        footer={gt("OAuth sign-in is started from a thread when an MCP server requests it.")}
      >
        {oauthEntries.length === 0 ? (
          <View className="p-4">
            <EmptyState
              title={gt("No OAuth-ready servers")}
              detail={gt("Enable an HTTP MCP server to see its OAuth status here.")}
            />
          </View>
        ) : (
          oauthEntries.map(([name, config]) => (
            <View
              key={`oauth:${name}`}
              className="gap-1 border-b border-border-subtle p-4 last:border-b-0"
            >
              <Text className="text-base font-medium text-foreground">{name}</Text>
              <Text textRole="footnote" className="text-foreground-muted">
                {config.transport.type === "http" && config.transport.headers.length > 0
                  ? gt("Token header saved")
                  : gt("No token header saved")}
              </Text>
            </View>
          ))
        )}
      </SettingsSection>

      <SettingsSection
        title={gt("Add MCP Server")}
        footer={gt(
          "Environment variables and secret headers can also be managed from desktop or web.",
        )}
      >
        <View className="gap-3 p-4">
          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Server name")}
            </Text>
            <AppTextInput
              accessibilityLabel={gt("MCP server name")}
              value={nameInput}
              onChangeText={setNameInput}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={gt("e.g. github or linear")}
              editable={canWriteSettings && pendingAction === null}
              className="min-h-11 rounded-xl px-3 py-2 text-base"
            />
          </View>

          <View className="gap-1.5">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Transport")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <Chip
                label={gt("stdio")}
                icon="terminal"
                selected={transportKind === "stdio"}
                disabled={!canWriteSettings || pendingAction !== null}
                onPress={() => setTransportKind("stdio")}
              />
              <Chip
                label={gt("HTTP")}
                icon="globe"
                selected={transportKind === "http"}
                disabled={!canWriteSettings || pendingAction !== null}
                onPress={() => setTransportKind("http")}
              />
            </View>
          </View>

          {transportKind === "stdio" ? (
            <>
              <View className="gap-1.5">
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt("Command")}
                </Text>
                <AppTextInput
                  accessibilityLabel={gt("MCP stdio command")}
                  value={commandInput}
                  onChangeText={setCommandInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={gt("e.g. npx")}
                  editable={canWriteSettings && pendingAction === null}
                  className="min-h-11 rounded-xl px-3 py-2 text-base"
                />
              </View>
              <View className="gap-1.5">
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt("Arguments (optional, space-separated)")}
                </Text>
                <AppTextInput
                  accessibilityLabel={gt("MCP stdio arguments")}
                  value={argsInput}
                  onChangeText={setArgsInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={gt("e.g. -y @modelcontextprotocol/server-github")}
                  editable={canWriteSettings && pendingAction === null}
                  className="min-h-11 rounded-xl px-3 py-2 text-base"
                />
              </View>
            </>
          ) : (
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Endpoint URL")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("MCP HTTP endpoint URL")}
                value={urlInput}
                onChangeText={setUrlInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                placeholder="https://mcp.example.com/mcp"
                editable={canWriteSettings && pendingAction === null}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
          )}
        </View>
        <View className="border-t border-border-subtle">
          <ListActionRow
            icon="plus"
            label={pendingAction === "add-server" ? gt("Adding MCP server…") : gt("Add MCP Server")}
            description={gt("Save server configuration to {environment}", {
              environment: environment.label,
            })}
            disabled={!canWriteSettings || pendingAction !== null}
            loading={pendingAction === "add-server"}
            onPress={handleAddServer}
          />
        </View>
      </SettingsSection>
    </View>
  );
}
