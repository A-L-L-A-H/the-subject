import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { LlmRouterOperationError } from "@thesubject/contracts";

import * as LocalRouterDiscovery from "./LocalRouterDiscovery.ts";
import * as LlmRouterService from "./LlmRouterService.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

const autoRegisterEnabled = process.env.THESUBJECT_DISABLE_LOCAL_ROUTER_AUTO_REGISTER !== "1";

type AutoRegisterError = LlmRouterStore.LlmRouterStoreError | LlmRouterOperationError;

export class LocalRouterAutoRegister extends Context.Service<
  LocalRouterAutoRegister,
  {
    readonly runOnce: (options?: {
      readonly force?: boolean;
    }) => Effect.Effect<void, AutoRegisterError, never>;
  }
>()("thesubject/llmRouter/LocalRouterAutoRegister") {}

const make = Effect.gen(function* () {
  const router = yield* LlmRouterService.LlmRouterService;
  const store = yield* LlmRouterStore.LlmRouterStore;
  const discovery = yield* LocalRouterDiscovery.LocalRouterDiscovery;

  const runOnce = Effect.fn("LocalRouterAutoRegister.runOnce")(function* (options?: {
    readonly force?: boolean;
  }) {
    if (!autoRegisterEnabled && options?.force !== true) {
      yield* Effect.logInfo(
        "[LocalRouterAutoRegister] Skipping auto-registration (disabled via THESUBJECT_DISABLE_LOCAL_ROUTER_AUTO_REGISTER)",
      );
      return;
    }

    yield* Effect.logInfo("[LocalRouterAutoRegister] Starting local router discovery...");

    const discovered = yield* discovery.discover({ timeoutMs: 2000 });

    for (const routerInfo of discovered) {
      if (!routerInfo.reachable) {
        yield* Effect.logInfo(
          `[LocalRouterAutoRegister] ${routerInfo.name} at ${routerInfo.baseUrl} not reachable: ${routerInfo.errorCategory ?? "unknown"}`,
        );
        continue;
      }
      if (routerInfo.models.length === 0) {
        yield* Effect.logInfo(
          `[LocalRouterAutoRegister] ${routerInfo.name} at ${routerInfo.baseUrl} reachable but no models reported`,
        );
        continue;
      }

      // Compact model list: keep only group/* and auto/* virtual models, plus first few concrete models
      // This avoids storing 1000+ models in the DB (~113KB) while preserving routing to key virtual models
      const keyModels = routerInfo.models.filter(
        (m) => m.startsWith("group/") || m.startsWith("auto/"),
      );
      const sampleConcrete = routerInfo.models
        .filter((m) => !m.startsWith("group/") && !m.startsWith("auto/"))
        .slice(0, 10);
      const compactModels = [...keyModels, ...sampleConcrete];

      yield* Effect.logInfo(
        `[LocalRouterAutoRegister] Found ${routerInfo.name} at ${routerInfo.baseUrl} with ${routerInfo.models.length} models (storing ${compactModels.length} key models)`,
      );

      const existingProviders = yield* store.listProviders;
      const existing = existingProviders.find((p) => p.baseUrl === routerInfo.baseUrl && p.enabled);

      let providerId: string;
      if (existing) {
        providerId = existing.id;
        yield* Effect.logInfo(
          `[LocalRouterAutoRegister] Provider ${routerInfo.name} already exists (${providerId}), updating models`,
        );
        yield* router.upsertProvider({
          id: existing.id,
          name: existing.name,
          protocol: existing.protocol,
          baseUrl: existing.baseUrl,
          locality: existing.locality,
          enabled: existing.enabled,
          customModels: compactModels,
          defaultHeaders: existing.defaultHeaders ?? {},
          pricingOverrides: existing.pricingOverrides ?? {},
        });
      } else {
        const now = yield* Clock.currentTimeMillis;
        providerId = `local_${routerInfo.id}_${now.toString(36)}`;
        yield* router.upsertProvider({
          id: providerId,
          name: routerInfo.name,
          protocol: "openai-compatible",
          baseUrl: routerInfo.baseUrl,
          locality: "local",
          enabled: true,
          customModels: compactModels,
          defaultHeaders: {},
          pricingOverrides: {},
        });
        yield* Effect.logInfo(
          `[LocalRouterAutoRegister] Registered provider ${routerInfo.name} as ${providerId}`,
        );
      }

      const accounts = yield* store.listAccounts;
      const existingAccount = accounts.find(
        (a) => a.providerId === providerId && a.authType === "none" && a.enabled,
      );
      if (!existingAccount) {
        yield* router.upsertAccount({
          providerId,
          label: `${routerInfo.name} Local`,
          authType: "none",
          weight: 100,
          priority: 0,
          enabled: true,
        });
        yield* Effect.logInfo(
          `[LocalRouterAutoRegister] Created local account for ${routerInfo.name}`,
        );
      }
    }

    yield* Effect.logInfo("[LocalRouterAutoRegister] Auto-registration complete");
  });

  return LocalRouterAutoRegister.of({ runOnce });
});

export const layer = Layer.effect(LocalRouterAutoRegister, make);
