import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  AutomationDispatchInput,
  AutomationDispatchResult,
  AutomationRunRecord,
  AutomationRunStatus,
  AutomationTriggerKind,
} from "./automation.ts";

describe("automation contracts", () => {
  it("validates trigger kinds, run statuses, dispatch inputs, records, and results", () => {
    const decodeTrigger = Schema.decodeUnknownSync(AutomationTriggerKind);
    expect(decodeTrigger("schedule")).toBe("schedule");
    expect(decodeTrigger("workflow")).toBe("workflow");
    expect(decodeTrigger("webhook")).toBe("webhook");
    expect(decodeTrigger("manual")).toBe("manual");

    const decodeStatus = Schema.decodeUnknownSync(AutomationRunStatus);
    for (const status of [
      "queued",
      "running",
      "blocked_policy",
      "blocked_breaker",
      "completed",
      "failed",
    ] as const) {
      expect(decodeStatus(status)).toBe(status);
    }

    const decodeInput = Schema.decodeUnknownSync(AutomationDispatchInput);
    const input = decodeInput({
      scheduleId: "sched-nightly",
      idempotencyKey: "sched-nightly:2026-12-02T00:00:00Z",
      triggerKind: "schedule",
      actorId: "scheduler-daemon",
      threadId: "thread-1",
      toolKind: "shell",
      target: "bun x vp test run",
      routingPolicy: {
        preferLocal: true,
        locality: "hybrid",
        fallbackOrder: ["local-ollama", "remote-anthropic"],
        airgapped: false,
        routingMode: "local-first",
        turnKind: "auxiliary",
      },
    });
    expect(input.scheduleId).toBe("sched-nightly");
    expect(input.routingPolicy.preferLocal).toBe(true);

    const decodeRecord = Schema.decodeUnknownSync(AutomationRunRecord);
    const record = decodeRecord({
      runId: "auto_1",
      scheduleId: "sched-nightly",
      workflowId: null,
      idempotencyKey: input.idempotencyKey,
      triggerKind: "schedule",
      status: "running",
      actorId: "scheduler-daemon",
      threadId: "thread-1",
      toolKind: "shell",
      target: "bun x vp test run",
      routingPolicy: input.routingPolicy,
      routingDecision: {
        runtimeId: "local-ollama",
        locality: "local",
        reason: "routed auxiliary turn to healthy local runtime",
        latencyMs: 18,
      },
      policyDecision: {
        decision: "allow",
        riskTier: "low",
        matchedRule: "allow-tests",
        reason: "Permitted by repository policy.",
      },
      breakerState: "CLOSED",
      errorMessage: null,
      attemptCount: 1,
      createdAtIso: "2026-12-02T00:00:00.000Z",
      updatedAtIso: "2026-12-02T00:00:00.000Z",
      completedAtIso: null,
    });
    expect(record.status).toBe("running");

    const decodeResult = Schema.decodeUnknownSync(AutomationDispatchResult);
    const result = decodeResult({
      runId: record.runId,
      deduplicated: false,
      status: "running",
      routingDecision: record.routingDecision,
      policyDecision: record.policyDecision,
      breakerState: "CLOSED",
      run: record,
    });
    expect(result.deduplicated).toBe(false);
    expect(result.routingDecision?.runtimeId).toBe("local-ollama");
  });

  it("rejects invalid trigger kinds, statuses, empty idempotency keys, and negative latencies", () => {
    const decodeTrigger = Schema.decodeUnknownSync(AutomationTriggerKind);
    expect(() => decodeTrigger("cron" as never)).toThrow();

    const decodeStatus = Schema.decodeUnknownSync(AutomationRunStatus);
    expect(() => decodeStatus("unknown" as never)).toThrow();

    const decodeInput = Schema.decodeUnknownSync(AutomationDispatchInput);
    expect(() =>
      decodeInput({
        idempotencyKey: "   ",
        triggerKind: "manual",
        actorId: "user-1",
        toolKind: "fs_read",
        target: "README.md",
        routingPolicy: {
          preferLocal: true,
          locality: "local",
          fallbackOrder: [],
        },
      }),
    ).toThrow();

    expect(() =>
      decodeInput({
        idempotencyKey: "k-1",
        triggerKind: "workflow",
        actorId: "wf-engine",
        toolKind: "shell",
        target: "echo ok",
        routingPolicy: {
          preferLocal: true,
          locality: "hybrid",
          fallbackOrder: [],
          maxLatencyMs: -5,
        },
      }),
    ).toThrow();
  });
});
