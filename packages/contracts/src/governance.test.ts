import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  AuditQueryInput,
  CircuitBreakerPolicyInput,
  PolicyEvaluationInput,
  RepoPolicyDocument,
  WORKTREE_PORT_MIN,
  WorktreeProvisionInput,
  WorktreeRuntimeLease,
} from "./governance.ts";

describe("governance contracts", () => {
  it("accepts valid policy, breaker, audit, and worktree schemas", () => {
    const decodeRepo = Schema.decodeUnknownSync(RepoPolicyDocument);
    const repo = decodeRepo({
      version: 1,
      rules: [
        {
          id: "allow-vitest",
          toolKind: "shell",
          pattern: "bun x vp test",
          decision: "allow",
          riskTier: "low",
        },
      ],
    });
    expect(repo.rules).toHaveLength(1);

    const decodeBreaker = Schema.decodeUnknownSync(CircuitBreakerPolicyInput);
    const breaker = decodeBreaker({
      scopeKind: "thread",
      scopeId: "thread-1",
      maxTurns: 25,
      maxEstimatedUsd: 5.5,
      maxIdenticalFailures: 3,
      onTripAction: "pause",
    });
    expect(breaker.maxIdenticalFailures).toBe(3);

    const decodeLease = Schema.decodeUnknownSync(WorktreeRuntimeLease);
    const lease = decodeLease({
      worktreeId: "wt-1",
      threadId: "thread-1",
      portBase: WORKTREE_PORT_MIN,
      portCount: 4,
      envHash: "abc123",
      pidManifestJson: "[1234]",
      status: "active",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    });
    expect(lease.portBase).toBe(WORKTREE_PORT_MIN);
  });

  it("rejects out-of-bounds limits, ports, empty IDs, and unsafe thresholds", () => {
    const decodeAuditQuery = Schema.decodeUnknownSync(AuditQueryInput);
    expect(() => decodeAuditQuery({ limit: 201 })).toThrow();
    expect(() => decodeAuditQuery({ limit: 0 })).toThrow();
    expect(() => decodeAuditQuery({ offset: -1 })).toThrow();

    const decodeBreaker = Schema.decodeUnknownSync(CircuitBreakerPolicyInput);
    expect(() =>
      decodeBreaker({
        scopeKind: "thread",
        scopeId: "thread-1",
        maxTurns: 10,
        maxEstimatedUsd: 2,
        maxIdenticalFailures: 1,
        onTripAction: "pause",
      }),
    ).toThrow();
    expect(() =>
      decodeBreaker({
        scopeKind: "thread",
        scopeId: "   ",
        maxTurns: 10,
        maxEstimatedUsd: 2,
        maxIdenticalFailures: 3,
        onTripAction: "pause",
      }),
    ).toThrow();

    const decodeLease = Schema.decodeUnknownSync(WorktreeRuntimeLease);
    expect(() =>
      decodeLease({
        worktreeId: "wt-1",
        threadId: "thread-1",
        portBase: 80,
        portCount: 4,
        envHash: "abc123",
        pidManifestJson: "[]",
        status: "active",
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      }),
    ).toThrow();

    const decodeEval = Schema.decodeUnknownSync(PolicyEvaluationInput);
    expect(() =>
      decodeEval({
        actorId: "agent-1",
        toolKind: "unknown" as never,
        target: "echo hi",
      }),
    ).toThrow();

    const decodeProvision = Schema.decodeUnknownSync(WorktreeProvisionInput);
    expect(() =>
      decodeProvision({
        worktreeId: "wt-1",
        threadId: "thread-1",
        worktreePath: "/tmp/wt-1",
        portCount: 20,
      }),
    ).toThrow();
  });
});
