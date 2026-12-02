import {
  PlanId,
  type OrchestrationV2PlanArtifact,
  type OrchestrationV2PlanStep,
} from "@thesubject/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { SubjectAgentToolDefinition } from "./types.ts";

function parsePlanSteps(rawSteps: unknown): ReadonlyArray<OrchestrationV2PlanStep> {
  if (!Array.isArray(rawSteps)) return [];
  const steps: Array<OrchestrationV2PlanStep> = [];
  for (let i = 0; i < rawSteps.length; i += 1) {
    const raw = rawSteps[i];
    if (typeof raw !== "object" || raw === null) continue;
    const record = raw as Record<string, unknown>;
    const text = typeof record["text"] === "string" ? record["text"].trim() : "";
    if (text.length === 0) continue;
    const id =
      typeof record["id"] === "string" && record["id"].trim().length > 0
        ? record["id"].trim()
        : `step-${i + 1}`;
    const status =
      record["status"] === "running" || record["status"] === "completed"
        ? record["status"]
        : "pending";
    steps.push({ id, text, status });
  }
  return steps;
}

export const submitPlanTool: SubjectAgentToolDefinition = {
  category: "plan",
  definition: {
    name: "submit_plan",
    description:
      "Emit a structured implementation plan (proposed_plan markdown or todo_list steps) for the user.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["proposed_plan", "todo_list"] },
        markdown: { type: "string", description: "Plan markdown when kind is proposed_plan." },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              text: { type: "string" },
              status: { type: "string", enum: ["pending", "running", "completed"] },
            },
            required: ["text"],
          },
        },
        explanation: { type: "string" },
        status: { type: "string", enum: ["draft", "active", "completed", "superseded"] },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.submitPlan")(function* (args, ctx) {
    const now = yield* DateTime.now;
    const kind = args["kind"] === "todo_list" ? "todo_list" : "proposed_plan";
    const status =
      args["status"] === "active" ||
      args["status"] === "completed" ||
      args["status"] === "superseded"
        ? args["status"]
        : "draft";
    const planId = PlanId.make(`plan:${ctx.providerTurnId}:${ctx.toolCallId}`);

    if (kind === "todo_list") {
      const steps = parsePlanSteps(args["steps"]);
      if (steps.length === 0) {
        return { output: "todo_list plan requires at least one non-empty step.", isError: true };
      }
      const explanation = typeof args["explanation"] === "string" ? args["explanation"] : undefined;
      const plan: OrchestrationV2PlanArtifact = {
        id: planId,
        threadId: ctx.threadId,
        runId: ctx.runId,
        nodeId: ctx.nodeId,
        status,
        detailInTurnItem: true,
        kind: "todo_list",
        steps,
        ...(explanation === undefined ? {} : { explanation }),
      };
      yield* ctx.emitEvent({ type: "plan.updated", driver: ctx.driver, plan });
      return {
        output: `Submitted todo_list plan (${steps.length} steps).`,
        itemOverride: {
          type: "todo_list",
          title: "Implementation steps",
          planId,
          steps,
          ...(explanation === undefined ? {} : { explanation }),
          completedAt: now,
        },
      };
    }

    const markdown = typeof args["markdown"] === "string" ? args["markdown"].trim() : "";
    if (markdown.length === 0) {
      return { output: "proposed_plan requires non-empty markdown.", isError: true };
    }
    const plan: OrchestrationV2PlanArtifact = {
      id: planId,
      threadId: ctx.threadId,
      runId: ctx.runId,
      nodeId: ctx.nodeId,
      status,
      detailInTurnItem: true,
      kind: "proposed_plan",
      markdown,
    };
    yield* ctx.emitEvent({ type: "plan.updated", driver: ctx.driver, plan });
    return {
      output: "Submitted proposed plan.",
      itemOverride: {
        type: "proposed_plan",
        title: "Proposed plan",
        planId,
        markdown,
        streaming: false,
        completedAt: now,
      },
    };
  }),
};

export const planTools: ReadonlyArray<SubjectAgentToolDefinition> = [submitPlanTool];
