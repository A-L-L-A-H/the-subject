import { type EnvironmentId, WS_METHODS } from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import type { Atom, AtomRegistry } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createAtomCommandScheduler, createEnvironmentRpcCommand } from "../state/runtime.ts";

export const LLM_ROUTER_RPC_TAGS = [
  WS_METHODS.llmRouterGetSnapshot,
  WS_METHODS.llmRouterListModels,
  WS_METHODS.llmRouterListLogs,
  WS_METHODS.llmRouterGetMetrics,
  WS_METHODS.llmRouterTestConnection,
  WS_METHODS.llmRouterUpdateSettings,
  WS_METHODS.llmRouterUpsertCombo,
  WS_METHODS.llmRouterDeleteCombo,
  WS_METHODS.llmRouterClearCache,
  WS_METHODS.llmRouterResetCircuitBreaker,
  WS_METHODS.llmRouterUpsertProvider,
  WS_METHODS.llmRouterDeleteProvider,
  WS_METHODS.llmRouterUpsertAccount,
  WS_METHODS.llmRouterDeleteAccount,
  WS_METHODS.llmRouterOAuthStart,
  WS_METHODS.llmRouterOAuthComplete,
  WS_METHODS.llmRouterOAuthCancel,
  WS_METHODS.llmRouterOAuthLogout,
  WS_METHODS.llmRouterCreateVirtualKey,
  WS_METHODS.llmRouterUpdateVirtualKey,
  WS_METHODS.llmRouterRevokeVirtualKey,
] as const;

export type LlmRouterMutationKind = "snapshot" | "metrics" | "both";

export interface LlmRouterCommandsOptions {
  readonly onMutated?: (
    target: { readonly environmentId: EnvironmentId; readonly kind: LlmRouterMutationKind },
    registry: AtomRegistry.AtomRegistry,
  ) => void;
}

export function createLlmRouterCommands<R, ER>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, ER>,
  options: LlmRouterCommandsOptions = {},
) {
  const mutationScheduler = createAtomCommandScheduler();
  const mutationConcurrency = {
    mode: "serial" as const,
    key: ({ environmentId }: { readonly environmentId: EnvironmentId }) => environmentId,
  };
  const notifyMutated =
    (kind: LlmRouterMutationKind) =>
    (target: { readonly environmentId: EnvironmentId }, registry: AtomRegistry.AtomRegistry) =>
      Effect.sync(() => {
        options.onMutated?.({ environmentId: target.environmentId, kind }, registry);
      });

  return {
    getSnapshot: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:get-snapshot",
      tag: WS_METHODS.llmRouterGetSnapshot,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId }) => environmentId,
      },
    }),
    listModels: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:list-models",
      tag: WS_METHODS.llmRouterListModels,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input]),
      },
    }),
    listLogs: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:list-logs",
      tag: WS_METHODS.llmRouterListLogs,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input]),
      },
    }),
    getMetrics: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:get-metrics",
      tag: WS_METHODS.llmRouterGetMetrics,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input]),
      },
    }),
    testConnection: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:test-connection",
      tag: WS_METHODS.llmRouterTestConnection,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) =>
          JSON.stringify([
            environmentId,
            input.providerId,
            input.accountId ?? null,
            input.modelId ?? null,
          ]),
      },
    }),
    updateSettings: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:update-settings",
      tag: WS_METHODS.llmRouterUpdateSettings,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    upsertCombo: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:upsert-combo",
      tag: WS_METHODS.llmRouterUpsertCombo,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    deleteCombo: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:delete-combo",
      tag: WS_METHODS.llmRouterDeleteCombo,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    clearCache: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:clear-cache",
      tag: WS_METHODS.llmRouterClearCache,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("metrics"),
    }),
    resetCircuitBreaker: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:reset-circuit-breaker",
      tag: WS_METHODS.llmRouterResetCircuitBreaker,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("both"),
    }),
    upsertProvider: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:upsert-provider",
      tag: WS_METHODS.llmRouterUpsertProvider,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    deleteProvider: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:delete-provider",
      tag: WS_METHODS.llmRouterDeleteProvider,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    upsertAccount: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:upsert-account",
      tag: WS_METHODS.llmRouterUpsertAccount,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    deleteAccount: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:delete-account",
      tag: WS_METHODS.llmRouterDeleteAccount,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    oauthStart: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:oauth-start",
      tag: WS_METHODS.llmRouterOAuthStart,
      onSuccess: notifyMutated("snapshot"),
    }),
    oauthComplete: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:oauth-complete",
      tag: WS_METHODS.llmRouterOAuthComplete,
      onSuccess: notifyMutated("snapshot"),
    }),
    oauthCancel: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:oauth-cancel",
      tag: WS_METHODS.llmRouterOAuthCancel,
    }),
    oauthLogout: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:oauth-logout",
      tag: WS_METHODS.llmRouterOAuthLogout,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    createVirtualKey: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:create-virtual-key",
      tag: WS_METHODS.llmRouterCreateVirtualKey,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    updateVirtualKey: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:update-virtual-key",
      tag: WS_METHODS.llmRouterUpdateVirtualKey,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
    revokeVirtualKey: createEnvironmentRpcCommand(runtime, {
      label: "llm-router:revoke-virtual-key",
      tag: WS_METHODS.llmRouterRevokeVirtualKey,
      scheduler: mutationScheduler,
      concurrency: mutationConcurrency,
      onSuccess: notifyMutated("snapshot"),
    }),
  } as const;
}

export type LlmRouterCommands = ReturnType<typeof createLlmRouterCommands>;
