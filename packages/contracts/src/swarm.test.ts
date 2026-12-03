import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import {
  SwarmGetStateResult,
  SwarmScopeViolation,
  SwarmVerdictRecord,
  SwarmWorkerAssignment,
} from "./swarm.ts";

const decodeAssignment = Schema.decodeUnknownSync(SwarmWorkerAssignment);
const decodeVerdict = Schema.decodeUnknownSync(SwarmVerdictRecord);
const decodeViolation = Schema.decodeUnknownSync(SwarmScopeViolation);
const decodeGetStateResult = Schema.decodeUnknownSync(SwarmGetStateResult);

describe("swarm contracts", () => {
  it("decodes SwarmWorkerAssignment with optional wave, modelTier, and brief omitted", () => {
    const legacy = decodeAssignment({
      swarmSessionId: "swarm-1",
      workerId: "worker-1",
      assignedAt: "2026-12-03T10:00:00.000Z",
      updatedAt: "2026-12-03T10:01:00.000Z",
    });

    expect(legacy.wave).toBeUndefined();
    expect(legacy.modelTier).toBeUndefined();
    expect(legacy.brief).toBeUndefined();
    expect(legacy.commandId).toBeUndefined();

    const full = decodeAssignment({
      swarmSessionId: "swarm-1",
      workerId: "worker-2",
      commandId: "cmd-123",
      name: "orchestrator-ops",
      role: "implementation",
      wave: "W2",
      modelTier: "deep",
      brief: "Implement SQLite assignment store",
      ownerFiles: ["apps/server/src/persistence/SwarmAssignmentStore.ts"],
      state: "running",
      remoteEnvironmentId: "env-remote-1",
      remoteThreadId: "thread-remote-1",
      assignedAt: "2026-12-03T10:00:00.000Z",
      updatedAt: "2026-12-03T10:02:00.000Z",
    });

    expect(full.wave).toBe("W2");
    expect(full.modelTier).toBe("deep");
    expect(full.brief).toBe("Implement SQLite assignment store");
    expect(full.remoteEnvironmentId).toBe("env-remote-1");
  });

  it("decodes durable verdict and scope violation records", () => {
    const verdict = decodeVerdict({
      workerId: "worker-2",
      round: 1,
      verdict: "approve",
      reviewerId: "reviewer-1",
      timestamp: "2026-12-03T10:05:00.000Z",
      reasoning: "Verified idempotent retry and cold restart invariants.",
      wave: "W2",
      modelTier: "deep",
    });
    expect(verdict.verdict).toBe("approve");
    expect(verdict.round).toBe(1);

    const violation = decodeViolation({
      workerId: "worker-2",
      filePath: "apps/server/src/server.ts",
      ownerFiles: ["apps/server/src/persistence/SwarmAssignmentStore.ts"],
      violationType: "outside_owner_files",
      detectedAt: "2026-12-03T10:06:00.000Z",
      guardRunId: "guard-run-1",
    });
    expect(violation.violationType).toBe("outside_owner_files");
    expect(violation.guardRunId).toBe("guard-run-1");

    expect(() =>
      decodeViolation({
        workerId: "worker-2",
        filePath: "apps/server/src/server.ts",
        ownerFiles: [],
        violationType: "unknown_type",
        detectedAt: "2026-12-03T10:06:00.000Z",
        guardRunId: "guard-run-1",
      }),
    ).toThrow();
  });

  it("preserves backward compatibility for SwarmGetStateResult payloads without optional arrays", () => {
    const state = decodeGetStateResult({
      swimlanes: [
        {
          wave: "W1",
          title: "Wave 1: Contracts",
          workers: [],
        },
      ],
      telemetry: {
        groupLatencyMs: 0,
        neverStuckLatencyMs: 0,
        localRouterDiscoveries: 0,
        offloadRatioPercent: 0,
        tokenSavingsEstimate: 0,
        routerHealth: "down",
        lastUpdated: "1970-01-01T00:00:00.000Z",
      },
      scopeRadar: { nodes: [], violations: [] },
      telegraphicEntries: [],
    });

    expect(state.assignments).toBeUndefined();
    expect(state.verdicts).toBeUndefined();
    expect(state.violations).toBeUndefined();
  });
});
