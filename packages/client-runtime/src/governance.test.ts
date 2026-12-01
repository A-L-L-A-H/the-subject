import { describe, expect, it } from "vite-plus/test";
import {
  buildGovernanceRequestInit,
  evaluateGovernancePolicy,
  fetchCircuitBreakerState,
  fetchGovernanceAudit,
  fetchWorktreeRuntimeLeases,
  GovernanceClientError,
  resetCircuitBreaker,
  upsertCircuitBreakerPolicy,
  verifyGovernanceAuditChain,
} from "./governance.ts";

describe("client-runtime governance API client", () => {
  const bearerConn = {
    httpBaseUrl: "http://127.0.0.1:3773/",
    httpAuthorization: { _tag: "Bearer" as const, token: "tok-123" },
  };

  it("builds cookie, bearer, and DPoP headers cleanly relative to environment origin", () => {
    const cookieInit = buildGovernanceRequestInit(
      { httpBaseUrl: "https://host.tailnet.ts.net", httpAuthorization: null },
      "GET",
    );
    expect(cookieInit.credentials).toBe("include");

    const bearerInit = buildGovernanceRequestInit(bearerConn, "POST", undefined, { ok: true });
    expect((bearerInit.headers as Record<string, string>).authorization).toBe("Bearer tok-123");
    expect((bearerInit.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("validates payloads client-side and parses happy-path audit, policy, breaker, and lease responses", async () => {
    await expect(fetchGovernanceAudit(bearerConn, { limit: 999 })).rejects.toThrow();
    await expect(
      upsertCircuitBreakerPolicy(bearerConn, {
        scopeKind: "thread",
        scopeId: "t-1",
        maxTurns: 5,
        maxEstimatedUsd: 2,
        maxIdenticalFailures: 1,
        onTripAction: "pause",
      }),
    ).rejects.toThrow();

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/api/governance/audit") {
        return Response.json({ entries: [], total: 0 });
      }
      if (url.pathname === "/api/governance/audit/verify") {
        return Response.json({ valid: true, checkedCount: 4, brokenAtSeq: null, reason: null });
      }
      if (url.pathname === "/api/governance/policy/evaluate") {
        return Response.json({
          decision: "escalate",
          riskTier: "critical",
          matchedRule: "default_critical",
          reason: "Approval required.",
        });
      }
      if (url.pathname === "/api/governance/circuit-breakers/thread/t-1") {
        return Response.json({
          policy: null,
          evaluation: {
            state: "CLOSED",
            turnsUsed: 0,
            estimatedUsdUsed: 0,
            identicalFailureStreak: 0,
            warningTriggered: false,
            tripped: false,
            reason: null,
          },
          recentEvents: [],
        });
      }
      if (url.pathname === "/api/governance/circuit-breakers") {
        return Response.json({
          policyId: "cbp_thread_t-1",
          scopeKind: "thread",
          scopeId: "t-1",
          maxTurns: 10,
          maxEstimatedUsd: 5,
          maxIdenticalFailures: 3,
          onTripAction: "pause",
          updatedAt: "2026-12-02T00:00:00.000Z",
        });
      }
      if (url.pathname === "/api/governance/circuit-breakers/reset") {
        return Response.json({
          state: "CLOSED",
          turnsUsed: 0,
          estimatedUsdUsed: 0,
          identicalFailureStreak: 0,
          warningTriggered: false,
          tripped: false,
          reason: "Operator reset",
        });
      }
      if (url.pathname === "/api/governance/worktree-leases") {
        return Response.json({ leases: [] });
      }
      return Response.json({ code: "not_found", reason: "unknown" }, { status: 404 });
    }) as typeof globalThis.fetch;

    const opts = { fetch: mockFetch };
    expect((await fetchGovernanceAudit(bearerConn, { limit: 20 }, opts)).total).toBe(0);
    expect((await verifyGovernanceAuditChain(bearerConn, opts)).checkedCount).toBe(4);
    expect(
      (
        await evaluateGovernancePolicy(
          bearerConn,
          { actorId: "ui", toolKind: "git_push", target: "origin main" },
          opts,
        )
      ).riskTier,
    ).toBe("critical");
    expect(
      (await fetchCircuitBreakerState(bearerConn, "thread", "t-1", opts)).evaluation.state,
    ).toBe("CLOSED");
    expect(
      (
        await upsertCircuitBreakerPolicy(
          bearerConn,
          {
            scopeKind: "thread",
            scopeId: "t-1",
            maxTurns: 10,
            maxEstimatedUsd: 5,
            maxIdenticalFailures: 3,
            onTripAction: "pause",
          },
          opts,
        )
      ).policyId,
    ).toBe("cbp_thread_t-1");
    expect(
      (
        await resetCircuitBreaker(
          bearerConn,
          { scopeKind: "thread", scopeId: "t-1", threadId: "t-1" },
          opts,
        )
      ).state,
    ).toBe("CLOSED");
    expect(await fetchWorktreeRuntimeLeases(bearerConn, "active", opts)).toHaveLength(0);
  });

  it("maps 403 insufficient_scope and offline fetch failures to GovernanceClientError", async () => {
    const forbiddenFetch = (async () =>
      Response.json(
        {
          code: "insufficient_scope",
          requiredScope: "access:read",
          requiredPermission: "access:read",
        },
        { status: 403 },
      )) as typeof globalThis.fetch;

    await expect(
      fetchGovernanceAudit(bearerConn, { limit: 10 }, { fetch: forbiddenFetch }),
    ).rejects.toMatchObject({
      status: 403,
      code: "insufficient_scope",
      requiredScope: "access:read",
      isOffline: false,
    });

    const offlineFetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof globalThis.fetch;

    try {
      await verifyGovernanceAuditChain(bearerConn, { fetch: offlineFetch });
      expect.unreachable("Should have thrown offline error");
    } catch (error) {
      expect(error).toBeInstanceOf(GovernanceClientError);
      expect((error as GovernanceClientError).isOffline).toBe(true);
    }
  });
});
