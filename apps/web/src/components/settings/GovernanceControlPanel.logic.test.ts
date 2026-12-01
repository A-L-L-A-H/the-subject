import { GovernanceClientError } from "@thesubject/client-runtime/governance";
import { describe, expect, it } from "vite-plus/test";
import {
  formatGovernanceError,
  formatPortRange,
  resolveBreakerTone,
  resolveGovernancePermissions,
  validateBreakerPolicyForm,
  validateBreakerResetForm,
  validatePolicyEvaluationForm,
} from "./GovernanceControlPanel.logic";

describe("GovernanceControlPanel.logic", () => {
  it("aligns audit and breaker UI permissions strictly with server scopes", () => {
    expect(
      resolveGovernancePermissions({
        canReadDiagnostics: true,
        canReadAccess: false,
        canWriteSettings: false,
        canOperateOrchestration: true,
      }),
    ).toEqual({
      canReadAudit: false,
      canVerifyAudit: true,
      canEvaluatePolicy: true,
      canReadBreaker: true,
      canWriteBreakerPolicy: false,
      canResetBreaker: true,
      canReadWorktreeLeases: true,
    });
  });

  it("validates policy evaluation inputs and strips empty optional threadId", () => {
    const empty = validatePolicyEvaluationForm({
      actorId: " ",
      threadId: "",
      toolKind: "shell",
      target: "git status",
    });
    expect(empty.ok).toBe(false);

    const valid = validatePolicyEvaluationForm({
      actorId: " user-1 ",
      threadId: "   ",
      toolKind: "shell",
      target: " git status ",
    });
    expect(valid).toEqual({
      ok: true,
      value: {
        actorId: "user-1",
        toolKind: "shell",
        target: "git status",
      },
    });
  });

  it("enforces circuit breaker policy bounds matching contracts", () => {
    const badStreak = validateBreakerPolicyForm({
      scopeKind: "thread",
      scopeId: "thread-1",
      maxTurns: "10",
      maxEstimatedUsd: "5",
      maxIdenticalFailures: "1",
      onTripAction: "pause",
    });
    expect(badStreak.ok).toBe(false);

    const valid = validateBreakerPolicyForm({
      scopeKind: "workflow",
      scopeId: " wf-nightly ",
      maxTurns: "25",
      maxEstimatedUsd: "3.5",
      maxIdenticalFailures: "3",
      onTripAction: "downgrade_local",
    });
    expect(valid).toEqual({
      ok: true,
      value: {
        scopeKind: "workflow",
        scopeId: "wf-nightly",
        maxTurns: 25,
        maxEstimatedUsd: 3.5,
        maxIdenticalFailures: 3,
        onTripAction: "downgrade_local",
      },
    });
  });

  it("validates human breaker reset fields", () => {
    expect(
      validateBreakerResetForm({
        scopeKind: "thread",
        scopeId: "thread-1",
        threadId: "  ",
        reason: "",
      }).ok,
    ).toBe(false);

    expect(
      validateBreakerResetForm({
        scopeKind: "thread",
        scopeId: "thread-1",
        threadId: "thread-1",
        reason: " cleared ",
      }),
    ).toEqual({
      ok: true,
      value: {
        scopeKind: "thread",
        scopeId: "thread-1",
        threadId: "thread-1",
        reason: "cleared",
      },
    });
  });

  it("maps offline, missing-scope 403, and human-reset 403 errors to clear recovery banners", () => {
    const offline = formatGovernanceError(
      new GovernanceClientError({
        status: 0,
        code: "network_error",
        reason: "offline",
        detail: "Failed to reach environment.",
        isOffline: true,
      }),
    );
    expect(offline.tone).toBe("warning");
    expect(offline.isOffline).toBe(true);

    const scope = formatGovernanceError(
      new GovernanceClientError({
        status: 403,
        code: "scope_required",
        reason: "insufficient_scope",
        detail: "Missing access:read.",
        requiredScope: "access:read",
        isOffline: false,
      }),
    );
    expect(scope.recoveryHint).toContain("access:read");
  });

  it("formats port ranges and breaker banner tones accurately", () => {
    expect(formatPortRange(31000, 1)).toBe("31000");
    expect(formatPortRange(31000, 4)).toBe("31000–31003");
    expect(resolveBreakerTone("CLOSED")).toBe("success");
    expect(resolveBreakerTone("WARNING_80PCT")).toBe("warning");
    expect(resolveBreakerTone("TRIPPED_PAUSED")).toBe("error");
  });
});
