import {
  LlmRouterAccountMetadata,
  LlmRouterListModelsInput,
  LlmRouterListModelsResult,
  LlmRouterMetricsSummary,
  LlmRouterProviderConfig,
  OrchestratorMcpFailure,
  PositiveInt,
} from "@thesubject/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as LlmRouterService from "../../../llmRouter/LlmRouterService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [McpInvocationContext.McpInvocationContext, LlmRouterService.LlmRouterService],
};

const RouterListModelsTool = Tool.make("router_list_models", {
  ...shared,
  description:
    "List models available through the local LLM router, including auto-routing aliases, combos, and configured provider models.",
  parameters: LlmRouterListModelsInput,
  success: LlmRouterListModelsResult,
})
  .annotate(Tool.Title, "List LLM router models")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

const RouterHealthStatusTool = Tool.make("router_health_status", {
  ...shared,
  description:
    "Inspect LLM router health, provider/account circuit breaker states, metrics summary, and loopback gateway status.",
  parameters: Schema.Struct({
    windowHours: Schema.optionalKey(PositiveInt),
  }),
  success: Schema.Struct({
    gatewayEnabled: Schema.Boolean,
    gatewayPort: Schema.NullOr(Schema.Int),
    loopback: Schema.Struct({
      running: Schema.Boolean,
      host: Schema.String,
      port: Schema.NullOr(Schema.Int),
    }),
    providers: Schema.Array(
      LlmRouterProviderConfig.mapFields(({ id, name, protocol, locality, enabled }) => ({
        id,
        name,
        protocol,
        locality,
        enabled,
      })),
    ),
    accounts: Schema.Array(LlmRouterAccountMetadata),
    metrics: LlmRouterMetricsSummary,
  }),
})
  .annotate(Tool.Title, "Get LLM router health status")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

export const LlmRouterToolkit = Toolkit.make(RouterListModelsTool, RouterHealthStatusTool);
