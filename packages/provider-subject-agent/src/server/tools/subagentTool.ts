import * as IdAllocator from "@thesubject/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { SubjectAgentToolDefinition } from "./types.ts";

export const spawnSubagentTool: SubjectAgentToolDefinition = {
  category: "subagent",
  definition: {
    name: "spawn_subagent",
    description:
      "Spawn a scoped subagent to investigate or execute a focused subtask and return its final result.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short role/task label for the subagent." },
        prompt: { type: "string", description: "Self-contained instructions for the subagent." },
        model: { type: "string", description: "Optional model override." },
        maxSteps: { type: "integer", minimum: 1, maximum: 50 },
      },
      required: ["prompt"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.spawnSubagent")(function* (args, ctx) {
    if (!ctx.settings.enableSubagents || ctx.runSubagent === undefined) {
      return { output: "Subagents are disabled for this session.", isError: true };
    }
    const prompt = typeof args["prompt"] === "string" ? args["prompt"].trim() : "";
    if (prompt.length === 0) {
      return { output: "Missing required parameter: prompt", isError: true };
    }
    const title =
      typeof args["title"] === "string" && args["title"].trim().length > 0
        ? args["title"].trim()
        : "Subagent";
    const model =
      typeof args["model"] === "string" && args["model"].trim().length > 0
        ? args["model"].trim()
        : null;
    const maxSteps =
      typeof args["maxSteps"] === "number" && args["maxSteps"] >= 1
        ? Math.min(50, Math.trunc(args["maxSteps"]))
        : undefined;

    const nativeTaskId = `${ctx.toolCallId}:subagent`;
    const subagentId = IdAllocator.derive.nodeFromProviderItem({
      driver: ctx.driver,
      nativeItemId: nativeTaskId,
    });
    const startedAt = yield* DateTime.now;

    yield* ctx.emitEvent({
      type: "subagent.updated",
      driver: ctx.driver,
      subagent: {
        id: subagentId,
        threadId: ctx.threadId,
        runId: ctx.runId,
        parentNodeId: ctx.nodeId,
        origin: "provider_native",
        createdBy: "agent",
        driver: ctx.driver,
        providerInstanceId: ctx.instanceId,
        providerThreadId: ctx.providerThreadId,
        childThreadId: null,
        nativeTaskRef: { driver: ctx.driver, nativeId: nativeTaskId, strength: "strong" },
        prompt,
        title,
        model,
        status: "running",
        result: null,
        startedAt,
        completedAt: null,
        updatedAt: startedAt,
      },
    });

    const outcome = yield* ctx.runSubagent({
      title,
      prompt,
      ...(model === null ? {} : { model }),
      ...(maxSteps === undefined ? {} : { maxSteps }),
    });

    const completedAt = yield* DateTime.now;
    yield* ctx.emitEvent({
      type: "subagent.updated",
      driver: ctx.driver,
      subagent: {
        id: subagentId,
        threadId: ctx.threadId,
        runId: ctx.runId,
        parentNodeId: ctx.nodeId,
        origin: "provider_native",
        createdBy: "agent",
        driver: ctx.driver,
        providerInstanceId: ctx.instanceId,
        providerThreadId: ctx.providerThreadId,
        childThreadId: null,
        nativeTaskRef: { driver: ctx.driver, nativeId: nativeTaskId, strength: "strong" },
        prompt,
        title,
        model,
        status: outcome.status,
        result: outcome.output.slice(0, 10_000),
        startedAt,
        completedAt,
        updatedAt: completedAt,
      },
    });

    return {
      output: outcome.output,
      isError: outcome.status !== "completed",
      itemOverride: {
        type: "subagent",
        title,
        subagentId,
        origin: "provider_native",
        driver: ctx.driver,
        providerInstanceId: ctx.instanceId,
        childThreadId: null,
        prompt,
        result: outcome.output.slice(0, 10_000),
        status: outcome.status,
        completedAt,
      },
    };
  }),
};

export const subagentTools: ReadonlyArray<SubjectAgentToolDefinition> = [spawnSubagentTool];
