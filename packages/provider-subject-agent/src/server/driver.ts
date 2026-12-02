import {
  ProviderDriverKind,
  type LlmRouterModelInfo,
  type ServerProvider,
  type ServerProviderModel,
} from "@thesubject/contracts";
import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@thesubject/provider-core/server/driver";
import { ProviderDriverError } from "@thesubject/provider-core/server/errors";
import { makeManagedServerProvider } from "@thesubject/provider-core/server/managedProvider";
import {
  COMPACT_SLASH_COMMAND,
  buildServerProvider,
  providerModelsFromSettings,
  type ServerProviderDraft,
  type ServerProviderPresentation,
} from "@thesubject/provider-core/server/snapshotProbe";
import {
  haveProviderSnapshotSettingsChanged,
  makeProviderSnapshotSettingsSource,
  type ProviderSnapshotSettings,
} from "@thesubject/provider-core/server/snapshotSettings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { SubjectAgentSettings } from "../settings.ts";
import {
  SUBJECT_AGENT_PROVIDER,
  SubjectAgentAdapterV2Driver,
  type SubjectAgentAdapterV2DriverEnv,
} from "./adapter.ts";
import { SubjectAgentRouterPort } from "./routerPort.ts";
import { makeSubjectAgentTextGeneration } from "./textGeneration.ts";

const decodeSubjectAgentSettings = Schema.decodeSync(SubjectAgentSettings);

export const SUBJECT_AGENT_SETUP_PATH = "/settings/llm-router";

const SUBJECT_AGENT_PRESENTATION: ServerProviderPresentation = {
  displayName: "The Subject Agent",
  showInteractionModeToggle: true,
  reportsContextWindow: true,
  supportedRuntimeModes: ["approval-required", "auto-accept-edits", "auto", "full-access"],
  supportsConversationRollback: true,
};

const BUILTIN_AUTO_MODELS: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "auto/coding",
    name: "Auto (Coding)",
    subProvider: "The Subject Router",
    isCustom: false,
    isDefault: true,
    capabilities: null,
  },
  {
    slug: "auto/reasoning",
    name: "Auto (Reasoning)",
    subProvider: "The Subject Router",
    isCustom: false,
    capabilities: null,
  },
  {
    slug: "auto/fast",
    name: "Auto (Fast)",
    subProvider: "The Subject Router",
    isCustom: false,
    capabilities: null,
  },
];

function mapRouterModelsToServerModels(
  discovered: ReadonlyArray<LlmRouterModelInfo>,
  settings: SubjectAgentSettings,
): ReadonlyArray<ServerProviderModel> {
  const seen = new Set<string>(BUILTIN_AUTO_MODELS.map((m) => m.slug));
  const extra: Array<ServerProviderModel> = [];
  for (const model of discovered) {
    if (seen.has(model.id)) continue;
    seen.add(model.id);
    extra.push({
      slug: model.id,
      name: model.id,
      subProvider: model.providerName,
      isCustom: false,
      capabilities: null,
    });
  }
  return providerModelsFromSettings(
    [...BUILTIN_AUTO_MODELS, ...extra],
    settings.customModels,
    null,
  );
}

export type SubjectAgentProbeStatus = "ready" | "needs_setup" | "disabled";

export interface SubjectAgentStatusResult {
  readonly probeStatus: SubjectAgentProbeStatus;
  readonly setupPath: string;
  readonly draft: ServerProviderDraft;
}

export const probeSubjectAgentStatus = Effect.fn("SubjectAgent.probeStatus")(function* (
  settings: SubjectAgentSettings,
): Effect.fn.Return<SubjectAgentStatusResult, never, SubjectAgentRouterPort> {
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  if (!settings.enabled) {
    return {
      probeStatus: "disabled",
      setupPath: SUBJECT_AGENT_SETUP_PATH,
      draft: buildServerProvider({
        driver: SUBJECT_AGENT_PROVIDER,
        presentation: SUBJECT_AGENT_PRESENTATION,
        enabled: false,
        checkedAt,
        models: mapRouterModelsToServerModels([], settings),
        slashCommands: [COMPACT_SLASH_COMMAND],
        probe: {
          installed: true,
          version: "1.0.0",
          status: "warning",
          auth: { status: "unknown", type: "llm-router" },
          message: "The Subject Agent is disabled in settings.",
        },
      }),
    };
  }

  const router = yield* SubjectAgentRouterPort;
  const listed = yield* router.listModels({ includeDisabled: false }).pipe(Effect.result);
  const discovered = listed._tag === "Success" ? listed.success : [];
  const hasUsableBackend = discovered.some((model) => !model.isAutoAlias);
  const models = mapRouterModelsToServerModels(discovered, settings);

  if (!hasUsableBackend) {
    const setupMessage =
      listed._tag === "Failure"
        ? `LLM Router unavailable (${listed.failure.message}). Configure providers in ${SUBJECT_AGENT_SETUP_PATH}.`
        : `No LLM Router providers are configured. Open ${SUBJECT_AGENT_SETUP_PATH} to add a provider or API key.`;
    return {
      probeStatus: "needs_setup",
      setupPath: SUBJECT_AGENT_SETUP_PATH,
      draft: {
        ...buildServerProvider({
          driver: SUBJECT_AGENT_PROVIDER,
          presentation: SUBJECT_AGENT_PRESENTATION,
          enabled: true,
          checkedAt,
          models,
          slashCommands: [COMPACT_SLASH_COMMAND],
          probe: {
            installed: true,
            version: "1.0.0",
            status: "warning",
            auth: { status: "unauthenticated", type: "llm-router" },
            message: setupMessage,
          },
        }),
        setup: {
          canAuthenticate: false,
          canInstall: false,
          documentationUrl: SUBJECT_AGENT_SETUP_PATH,
        },
        unavailableReason: `needs_setup: Configure a provider in ${SUBJECT_AGENT_SETUP_PATH}`,
      },
    };
  }

  return {
    probeStatus: "ready",
    setupPath: SUBJECT_AGENT_SETUP_PATH,
    draft: {
      ...buildServerProvider({
        driver: SUBJECT_AGENT_PROVIDER,
        presentation: SUBJECT_AGENT_PRESENTATION,
        enabled: true,
        checkedAt,
        models,
        slashCommands: [COMPACT_SLASH_COMMAND],
        probe: {
          installed: true,
          version: "1.0.0",
          status: "ready",
          auth: { status: "authenticated", type: "llm-router" },
        },
      }),
      setup: {
        canAuthenticate: false,
        canInstall: false,
        documentationUrl: SUBJECT_AGENT_SETUP_PATH,
      },
    },
  };
});

export type SubjectAgentDriverEnv = SubjectAgentAdapterV2DriverEnv;

const withInstanceIdentity =
  (input: {
    readonly instanceId: ProviderInstance["instanceId"];
    readonly displayName: string | undefined;
    readonly accentColor: string | undefined;
    readonly continuationGroupKey: string;
  }) =>
  (snapshot: ServerProviderDraft): ServerProvider => ({
    ...snapshot,
    instanceId: input.instanceId,
    driver: SUBJECT_AGENT_PROVIDER,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    ...(input.accentColor ? { accentColor: input.accentColor } : {}),
    continuation: { groupKey: input.continuationGroupKey },
  });

export const SubjectAgentDriver: ProviderDriver<SubjectAgentSettings, SubjectAgentDriverEnv> = {
  driverKind: ProviderDriverKind.make("subjectAgent"),
  metadata: {
    displayName: "The Subject Agent",
    supportsMultipleInstances: true,
    hasDefaultInstance: true,
  },
  configSchema: SubjectAgentSettings,
  defaultConfig: (): SubjectAgentSettings => decodeSubjectAgentSettings({}),
  create: Effect.fn("SubjectAgentDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    environment,
    enabled,
    config,
  }) {
    const router = yield* SubjectAgentRouterPort;
    const continuationIdentity = defaultProviderContinuationIdentity({
      driverKind: SUBJECT_AGENT_PROVIDER,
      instanceId,
    });
    const stampIdentity = withInstanceIdentity({
      instanceId,
      displayName,
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    const effectiveConfig: SubjectAgentSettings = { ...config, enabled };

    const orchestrationAdapter = yield* SubjectAgentAdapterV2Driver.create({
      instanceId,
      displayName,
      accentColor,
      environment,
      enabled,
      config,
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: SUBJECT_AGENT_PROVIDER,
            instanceId,
            detail: "Failed to create The Subject Agent orchestration adapter.",
            cause,
          }),
      ),
    );

    const textGeneration = yield* makeSubjectAgentTextGeneration(effectiveConfig);
    const snapshotSettings = yield* makeProviderSnapshotSettingsSource(effectiveConfig);

    const snapshot = yield* makeManagedServerProvider<
      ProviderSnapshotSettings<SubjectAgentSettings>
    >({
      resolveMaintenance: () =>
        Effect.succeed({
          canUpdate: false,
          canInstall: false,
          canRemove: false,
          supportsVersionPins: false,
        } as never),
      getSettings: snapshotSettings.getSettings,
      streamSettings: snapshotSettings.streamSettings,
      haveSettingsChanged: haveProviderSnapshotSettingsChanged,
      initialSnapshot: (settings) =>
        Effect.map(DateTime.now, (now) =>
          stampIdentity(
            buildServerProvider({
              driver: SUBJECT_AGENT_PROVIDER,
              presentation: SUBJECT_AGENT_PRESENTATION,
              enabled: settings.provider.enabled,
              checkedAt: DateTime.formatIso(now),
              models: mapRouterModelsToServerModels([], settings.provider),
              slashCommands: [COMPACT_SLASH_COMMAND],
              probe: {
                installed: true,
                version: "1.0.0",
                status: "warning",
                auth: { status: "unknown", type: "llm-router" },
                message: "Checking LLM Router availability...",
              },
            }),
          ),
        ),
      checkProvider: probeSubjectAgentStatus(effectiveConfig).pipe(
        Effect.provideService(SubjectAgentRouterPort, router),
        Effect.map((result) => stampIdentity(result.draft)),
      ),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: SUBJECT_AGENT_PROVIDER,
            instanceId,
            detail: "Failed to build The Subject Agent snapshot.",
            cause,
          }),
      ),
    );

    return {
      instanceId,
      driverKind: SUBJECT_AGENT_PROVIDER,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      snapshot,
      refreshModels: () => snapshot.refresh,
      orchestrationAdapter,
      textGeneration,
    } satisfies ProviderInstance;
  }),
};
