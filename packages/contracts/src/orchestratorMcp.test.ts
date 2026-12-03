import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import {
  OrchestratorMcpDelegateTaskInput,
  OrchestratorMcpDelegateTaskResult,
  OrchestratorMcpThreadSendInput,
  OrchestratorMcpThreadWaitResult,
} from "./orchestratorMcp.ts";

const decodeDelegateTaskInput = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskInput);
const decodeDelegateTaskResult = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskResult);
const decodeThreadSendInput = Schema.decodeUnknownSync(OrchestratorMcpThreadSendInput);
const decodeThreadWaitResult = Schema.decodeUnknownSync(OrchestratorMcpThreadWaitResult);

describe("orchestrator MCP contracts", () => {
  it("decodes cross-provider delegated task requests and durable results", () => {
    const request = decodeDelegateTaskInput({
      task: "Inspect the workspace and report the result.",
      target: {
        providerInstanceId: "claudeAgent",
        model: "claude-sonnet-4-6",
      },
      mode: "wait",
      timeoutMs: 5_000,
      clientRequestId: "delegate-1",
      runtimeMode: "inherit",
      interactionMode: "inherit",
    });
    const result = decodeDelegateTaskResult({
      taskId: "node-task-1",
      childThreadId: "thread-child-1",
      childRunId: "run-child-1",
      childNodeId: "node-task-1",
      status: "completed",
      workState: "result_available",
      hasPendingChildRuns: false,
      providerInstanceId: "claudeAgent",
      model: "claude-sonnet-4-6",
      summary: "Workspace inspected.",
      resultContextTransferId: "context-transfer-result-1",
      latestTerminalRunId: "run-child-1",
      latestTerminalStatus: "completed",
      latestTerminalSummary: "Workspace inspected.",
      latestTerminalResultContextTransferId: "context-transfer-result-1",
      hasPendingQuestion: false,
      pendingApproval: null,
      waitTimedOut: false,
    });

    expect(request.target?.providerInstanceId).toBe("claudeAgent");
    expect(result.status).toBe("completed");
    expect(result.summary).toBe("Workspace inspected.");
    expect(result.pendingApproval).toBeNull();
    const pendingApproval = {
      requestId: "request-approval-1",
      kind: "command",
      runId: "run-child-1",
    };
    expect(
      decodeDelegateTaskResult({
        ...result,
        pendingApproval: { ...pendingApproval, input: { command: "private command" } },
      }).pendingApproval,
    ).toEqual(pendingApproval);
    expect(() =>
      decodeDelegateTaskResult({
        ...result,
        pendingApproval: { ...pendingApproval, kind: "user_input" },
      }),
    ).toThrow();
  });

  it("decodes a running-task next written by another version", () => {
    const next = "Completion wakes this thread, so end your turn. Do not wait on it or poll it.";
    expect(
      decodeThreadWaitResult({
        threadId: "thread-child-1",
        runId: "run-child-1",
        status: "running",
        timedOut: true,
        next,
      }).next,
    ).toBe(next);
  });

  it("decodes delegation tier, ownership, readOnly, and reviewLoop fields while remaining backward compatible", () => {
    const legacy = decodeDelegateTaskInput({
      task: "Run legacy delegation.",
    });
    expect(legacy.tierDelta).toBeUndefined();
    expect(legacy.ownerFiles).toBeUndefined();
    expect(legacy.readOnly).toBeUndefined();
    expect(legacy.reviewLoop).toBeUndefined();

    const extended = decodeDelegateTaskInput({
      task: "Audit diff and verify invariants.",
      tierDelta: 1,
      ownerFiles: ["packages/contracts/src/orchestratorMcp.ts"],
      readOnly: true,
      reviewLoop: {
        maxRounds: 2,
        crossFamilyAudit: true,
        blastRadiusTriage: true,
      },
    });
    expect(extended.tierDelta).toBe(1);
    expect(extended.ownerFiles).toEqual(["packages/contracts/src/orchestratorMcp.ts"]);
    expect(extended.readOnly).toBe(true);
    expect(extended.reviewLoop).toEqual({
      maxRounds: 2,
      crossFamilyAudit: true,
      blastRadiusTriage: true,
    });

    expect(() =>
      decodeDelegateTaskInput({
        task: "Invalid maxRounds",
        reviewLoop: { maxRounds: 0 },
      }),
    ).toThrow();
  });

  it("decodes optional wave, modelTier, and brief delegation metadata while preserving legacy payloads", () => {
    const legacy = decodeDelegateTaskInput({
      task: "Run legacy delegation without swarm metadata.",
    });
    expect(legacy.wave).toBeUndefined();
    expect(legacy.modelTier).toBeUndefined();
    expect(legacy.brief).toBeUndefined();

    const withSwarmMeta = decodeDelegateTaskInput({
      task: "Persist swarm worker assignment.",
      wave: "W2",
      modelTier: "standard",
      brief: "Implement durable SwarmAssignmentStore",
    });
    expect(withSwarmMeta.wave).toBe("W2");
    expect(withSwarmMeta.modelTier).toBe("standard");
    expect(withSwarmMeta.brief).toBe("Implement durable SwarmAssignmentStore");
  });

  it("decodes thread send with optional target override as object or JSON string", () => {
    const withoutTarget = decodeThreadSendInput({
      threadId: "thread-1",
      message: "Continue on current model.",
    });
    expect(withoutTarget.target).toBeUndefined();

    const withTarget = decodeThreadSendInput({
      threadId: "thread-1",
      message: "Escalate to stronger model.",
      target: {
        providerInstanceId: "claudeAgent",
        model: "claude-opus-4-6",
      },
    });
    expect(withTarget.target?.model).toBe("claude-opus-4-6");

    const withJsonTarget = decodeThreadSendInput({
      threadId: "thread-1",
      message: "Escalate via JSON string.",
      target: JSON.stringify({ model: "gpt-5.4" }),
    });
    expect(withJsonTarget.target?.model).toBe("gpt-5.4");
  });
});
