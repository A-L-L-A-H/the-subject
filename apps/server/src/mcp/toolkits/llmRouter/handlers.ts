import { OrchestratorMcpFailure } from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as LlmRouterLoopbackServer from "../../../llmRouter/LlmRouterLoopbackServer.ts";
import * as LlmRouterService from "../../../llmRouter/LlmRouterService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { LlmRouterToolkit } from "./tools.ts";

const toMcpFailure = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({
    code: "orchestration_error",
    message: error.message,
  });

export const layer = McpToolAccess.toLayer(LlmRouterToolkit, {
  router_list_models: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const router = yield* LlmRouterService.LlmRouterService;
      return yield* router.listModels(input).pipe(Effect.mapError(toMcpFailure));
    }),
  ),

  router_health_status: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const router = yield* LlmRouterService.LlmRouterService;
      const loopbackOpt = yield* Effect.serviceOption(
        LlmRouterLoopbackServer.LlmRouterLoopbackServer,
      );
      const [snapshot, metricsResult, loopback] = yield* Effect.all(
        [
          router.getSnapshot({}).pipe(Effect.mapError(toMcpFailure)),
          router
            .getMetrics(input.windowHours !== undefined ? { windowHours: input.windowHours } : {})
            .pipe(Effect.mapError(toMcpFailure)),
          Option.isSome(loopbackOpt)
            ? loopbackOpt.value.status
            : Effect.succeed({
                running: false,
                host: "127.0.0.1" as const,
                port: null,
              }),
        ],
        { concurrency: "unbounded" },
      );

      return {
        gatewayEnabled: snapshot.gatewayEnabled,
        gatewayPort: snapshot.gatewayPort,
        loopback,
        providers: snapshot.providers.map((provider) => ({
          id: provider.id,
          name: provider.name,
          protocol: provider.protocol,
          locality: provider.locality,
          enabled: provider.enabled,
        })),
        accounts: snapshot.accounts,
        metrics: metricsResult.summary,
      };
    }),
  ),
});
