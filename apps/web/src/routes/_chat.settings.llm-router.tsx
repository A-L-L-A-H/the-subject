import { createFileRoute } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { LlmRouterSettings } from "../components/settings/LlmRouterSettings";
import { useSettingsScope } from "../components/settings/SettingsScopeContext";

function SettingsLlmRouterRoute() {
  const { environment, scope } = useSettingsScope();
  const gt = useGT();
  if (!environment) {
    return (
      <p className="p-8 text-sm text-muted-foreground">
        {scope.kind === "environment"
          ? gt("Reconnect {label} to configure the LLM Router.", { label: scope.label })
          : gt("Connect an environment to configure the LLM Router.")}
      </p>
    );
  }
  return (
    <LlmRouterSettings
      environmentId={environment.environmentId}
      environmentLabel={environment.label}
    />
  );
}

export const Route = createFileRoute("/_chat/settings/llm-router")({
  component: SettingsLlmRouterRoute,
});
