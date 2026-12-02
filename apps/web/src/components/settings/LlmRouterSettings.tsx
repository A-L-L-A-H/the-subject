import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  LlmRouterGetMetricsResult,
  LlmRouterListModelsResult,
  LlmRouterSettingsSnapshot,
} from "@thesubject/contracts";
import { T, useGT, useMessages, Var } from "gt-react";

import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { llmRouterEnvironment } from "~/state/llmRouter";
import { useEnvironmentQuery } from "~/state/query";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { LlmRouterCombosSection } from "./llmRouter/LlmRouterCombosSection";
import { LlmRouterGatewayOverview } from "./llmRouter/LlmRouterGatewayOverview";
import { LlmRouterIntelligenceSection } from "./llmRouter/LlmRouterIntelligenceSection";
import { LlmRouterObservabilitySection } from "./llmRouter/LlmRouterObservabilitySection";
import { LlmRouterProvidersSection } from "./llmRouter/LlmRouterProvidersSection";
import { LlmRouterVirtualKeysSection } from "./llmRouter/LlmRouterVirtualKeysSection";
import { SettingsPageContainer } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function LlmRouterSettings({
  environmentId,
  environmentLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const environmentHttpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);

  const canRead = useAtomValue(llmRouterEnvironment.permissions.canReadAtom(environmentId));
  const canManageProviders = useAtomValue(
    llmRouterEnvironment.permissions.canManageProvidersAtom(environmentId),
  );
  const canWriteSettings = useAtomValue(
    llmRouterEnvironment.permissions.canWriteSettingsAtom(environmentId),
  );

  const snapshotQuery = useEnvironmentQuery<LlmRouterSettingsSnapshot, unknown>(
    canRead ? llmRouterEnvironment.snapshot({ environmentId, input: {} }) : null,
    m,
  );
  const modelsQuery = useEnvironmentQuery<LlmRouterListModelsResult, unknown>(
    canRead
      ? llmRouterEnvironment.models({ environmentId, input: { includeDisabled: true } })
      : null,
    m,
  );
  const metricsQuery = useEnvironmentQuery<LlmRouterGetMetricsResult, unknown>(
    canRead ? llmRouterEnvironment.metrics({ environmentId, input: { windowHours: 24 } }) : null,
    m,
  );

  if (!canRead) {
    return (
      <SettingsPageContainer>
        <Alert variant="warning">
          <AlertTitle>
            <T>Read permission required</T>
          </AlertTitle>
          <AlertDescription>
            <T>
              This connection to <Var>{environmentLabel}</Var> requires orchestration read access to
              inspect LLM Router settings and metrics.
            </T>
          </AlertDescription>
        </Alert>
      </SettingsPageContainer>
    );
  }

  if (snapshotQuery.error) {
    return (
      <SettingsPageContainer>
        <Alert variant="error">
          <AlertTitle>
            <T>Could not load LLM Router settings</T>
          </AlertTitle>
          <AlertDescription>{snapshotQuery.error}</AlertDescription>
        </Alert>
      </SettingsPageContainer>
    );
  }

  const snapshot = snapshotQuery.data;
  if (!snapshot) {
    return (
      <SettingsPageContainer>
        <p className="px-4 py-3 text-sm text-muted-foreground">
          {gt("Loading LLM Router configuration for {environment}…", {
            environment: environmentLabel,
          })}
        </p>
      </SettingsPageContainer>
    );
  }

  const models = modelsQuery.data?.models ?? [];
  const metrics = metricsQuery.data;

  return (
    <SettingsPageContainer>
      {!canManageProviders || !canWriteSettings ? (
        <Alert variant="info">
          <AlertTitle>
            <T>Partial write access</T>
          </AlertTitle>
          <AlertDescription>
            {!canManageProviders && !canWriteSettings
              ? gt(
                  "This connection is read-only. Providers, virtual keys, and routing policies cannot be modified.",
                )
              : !canManageProviders
                ? gt(
                    "Modifying providers, accounts, OAuth connections, and virtual keys requires provider management permission.",
                  )
                : gt(
                    "Modifying gateway settings, combos, cache, and guardrails requires settings write permission.",
                  )}
          </AlertDescription>
        </Alert>
      ) : null}

      <LlmRouterGatewayOverview
        environmentId={environmentId}
        environmentHttpBaseUrl={environmentHttpBaseUrl}
        snapshot={snapshot}
        canWriteSettings={canWriteSettings}
        settingProps={setting("llm-router-gateway")}
      />

      <LlmRouterProvidersSection
        environmentId={environmentId}
        snapshot={snapshot}
        canManageProviders={canManageProviders}
        canWriteSettings={canWriteSettings}
        settingProps={setting("llm-router-providers")}
      />

      <LlmRouterCombosSection
        environmentId={environmentId}
        snapshot={snapshot}
        models={models}
        metrics={metrics}
        canWriteSettings={canWriteSettings}
        settingProps={setting("llm-router-combos")}
      />

      <LlmRouterVirtualKeysSection
        environmentId={environmentId}
        snapshot={snapshot}
        canManageProviders={canManageProviders}
        settingProps={setting("llm-router-virtual-keys")}
      />

      <LlmRouterIntelligenceSection
        environmentId={environmentId}
        snapshot={snapshot}
        canWriteSettings={canWriteSettings}
        settingProps={setting("llm-router-intelligence")}
      />

      <LlmRouterObservabilitySection
        environmentId={environmentId}
        metrics={metrics}
        canRead={canRead}
        onRefreshMetrics={metricsQuery.refresh}
        settingProps={setting("llm-router-observability")}
      />
    </SettingsPageContainer>
  );
}
