import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthAccessReadScope,
  AuthAdministrativeClientScopes,
  AuthDiagnosticsReadScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  EnvironmentHttpApi,
} from "@thesubject/contracts";
import { assert, describe, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { HttpRouter, HttpServer } from "effect/http";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as AuthHttp from "../auth/http.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as CircuitBreakerService from "../usage/CircuitBreakerService.ts";
import * as WorktreeRuntimeService from "../workspace/WorktreeRuntimeService.ts";
import * as AuditSinkService from "./AuditSinkService.ts";
import * as GovernanceHttp from "./governanceHttp.ts";
import * as ManagedPolicy from "./ManagedPolicy.ts";
import * as PolicyEngineV2 from "./PolicyEngineV2.ts";

class GovernanceTestApi extends HttpApi.make("environment").add(
  EnvironmentHttpApi.groups.governance,
) {}

const makeHttpTestRuntimeLayer = (tempDir: string) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const infraLayer = Layer.mergeAll(
    ServerConfig.layerTest(tempDir, tempDir),
    SqlitePersistence.layerMemory,
    ManagedPolicy.layerTest(),
  ).pipe(Layer.provideMerge(platformLayer));
  const authBaseLayer = Layer.mergeAll(
    ServerSecretStore.layer,
    ServerEnvironment.layerIdentity,
  ).pipe(Layer.provideMerge(infraLayer));
  const authLayer = EnvironmentAuth.layer.pipe(Layer.provideMerge(authBaseLayer));
  const auditLayer = AuditSinkService.layer.pipe(Layer.provideMerge(authLayer));
  return Layer.mergeAll(
    PolicyEngineV2.layer,
    CircuitBreakerService.layer,
    WorktreeRuntimeService.layer.pipe(
      Layer.provide(
        Layer.succeed(WorktreeRuntimeService.WorktreePortProber, {
          isBlockFree: () => Effect.succeed(true),
        }),
      ),
    ),
  ).pipe(Layer.provideMerge(auditLayer));
};

describe("governanceHttp API & Authorization", () => {
  it.live(
    "enforces 401/403 scope isolation, 400 validation, and 200 happy paths without stack leaks",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-gov-http-" });
        const servicesLayer = makeHttpTestRuntimeLayer(tempDir);

        yield* Effect.gen(function* () {
          const auth = yield* EnvironmentAuth.EnvironmentAuth;
          const audit = yield* AuditSinkService.AuditSinkService;
          const policyEngine = yield* PolicyEngineV2.PolicyEngineV2;
          const breaker = yield* CircuitBreakerService.CircuitBreakerService;
          const worktrees = yield* WorktreeRuntimeService.WorktreeRuntimeService;

          const requestContext = Context.make(EnvironmentAuth.EnvironmentAuth, auth).pipe(
            Context.add(AuditSinkService.AuditSinkService, audit),
            Context.add(PolicyEngineV2.PolicyEngineV2, policyEngine),
            Context.add(CircuitBreakerService.CircuitBreakerService, breaker),
            Context.add(WorktreeRuntimeService.WorktreeRuntimeService, worktrees),
          );

          // Seed 1 audit entry + 1 worktree lease + issue admin & narrow-read sessions.
          yield* audit.append({
            actorId: "seed-actor",
            threadId: "t-http",
            toolKind: "shell",
            decision: "allow",
            riskTier: "low",
            target: "vp test run",
          });
          yield* worktrees.provision({
            worktreeId: "wt-http-1",
            threadId: "t-http",
            worktreePath: tempDir,
          });

          const adminSession = yield* auth.issueSession({
            scopes: [...AuthAdministrativeClientScopes],
            subject: "test-admin",
          });
          const narrowSession = yield* auth.issueSession({
            scopes: [AuthOrchestrationReadScope],
            subject: "test-narrow-reader",
          });
          const diagOnlySession = yield* auth.issueSession({
            scopes: [AuthDiagnosticsReadScope],
            subject: "test-diag-only",
          });
          const policyEditSession = yield* auth.issueSession({
            scopes: [
              AuthDiagnosticsReadScope,
              AuthAccessReadScope,
              AuthSettingsWriteScope,
              AuthOrchestrationOperateScope,
            ],
            subject: "test-operator",
          });

          const routesLayer = HttpApiBuilder.layer(GovernanceTestApi).pipe(
            Layer.provide(GovernanceHttp.layer),
            Layer.provide(AuthHttp.layerAuthenticatedAuth),
            Layer.provide(Layer.succeedContext(requestContext)),
            Layer.provide(HttpServer.layerServices),
          );

          const { handler, dispose } = HttpRouter.toWebHandler(routesLayer, {
            disableLogger: true,
          });
          const invoke = (req: Request) => Effect.promise(() => handler(req, requestContext));

          try {
            // 1. Unauthenticated caller -> 401
            const unauthRes = yield* invoke(new Request("http://localhost/api/governance/audit"));
            assert.strictEqual(unauthRes.status, 401);
            const unauthJson = (yield* Effect.promise(() => unauthRes.json())) as Record<
              string,
              unknown
            >;
            assert.strictEqual(unauthJson.code, "auth_invalid");
            assert.isUndefined(unauthJson.stack);

            // 1b. Invalid DPoP header -> 401 with WWW-Authenticate: DPoP challenge
            const dpopRes = yield* invoke(
              new Request("http://localhost/api/governance/audit", {
                headers: { authorization: "DPoP invalid-token" },
              }),
            );
            assert.strictEqual(dpopRes.status, 401);
            assert.strictEqual(dpopRes.headers.get("www-authenticate"), "DPoP");

            // 2. Narrow reader missing diagnostics:read & access:read -> 403
            const narrowRes = yield* invoke(
              new Request("http://localhost/api/governance/audit", {
                headers: { authorization: `Bearer ${narrowSession.token}` },
              }),
            );
            assert.strictEqual(narrowRes.status, 403);
            const narrowJson = (yield* Effect.promise(() => narrowRes.json())) as Record<
              string,
              unknown
            >;
            assert.strictEqual(narrowJson.code, "insufficient_scope");

            // 3. Diagnostics-only missing access:read -> 403 on audit query, yet 200 on verifyChain
            const diagAuditRes = yield* invoke(
              new Request("http://localhost/api/governance/audit", {
                headers: { authorization: `Bearer ${diagOnlySession.token}` },
              }),
            );
            assert.strictEqual(diagAuditRes.status, 403);

            const diagVerifyRes = yield* invoke(
              new Request("http://localhost/api/governance/audit/verify", {
                method: "POST",
                headers: { authorization: `Bearer ${diagOnlySession.token}` },
              }),
            );
            assert.strictEqual(diagVerifyRes.status, 200);
            const verifyJson = (yield* Effect.promise(() => diagVerifyRes.json())) as {
              valid: boolean;
              checkedCount: number;
            };
            assert.isTrue(verifyJson.valid);
            assert.strictEqual(verifyJson.checkedCount, 1);

            // 4. Admin audit query -> 200 bounded result
            const auditOkRes = yield* invoke(
              new Request("http://localhost/api/governance/audit?limit=10", {
                headers: { authorization: `Bearer ${adminSession.token}` },
              }),
            );
            assert.strictEqual(auditOkRes.status, 200);
            const auditOkJson = (yield* Effect.promise(() => auditOkRes.json())) as {
              total: number;
            };
            assert.strictEqual(auditOkJson.total, 1);

            // 5. Invalid audit limit > 200 -> 400
            const badQueryRes = yield* invoke(
              new Request("http://localhost/api/governance/audit?limit=999", {
                headers: { authorization: `Bearer ${adminSession.token}` },
              }),
            );
            assert.strictEqual(badQueryRes.status, 400);

            // 6. Policy evaluate endpoint -> 200
            const policyRes = yield* invoke(
              new Request("http://localhost/api/governance/policy/evaluate", {
                method: "POST",
                headers: {
                  authorization: `Bearer ${policyEditSession.token}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify({
                  actorId: "agent-1",
                  toolKind: "git_push",
                  target: "origin main",
                }),
              }),
            );
            assert.strictEqual(policyRes.status, 200);
            const policyJson = (yield* Effect.promise(() => policyRes.json())) as {
              decision: string;
              riskTier: string;
            };
            assert.strictEqual(policyJson.decision, "escalate");
            assert.strictEqual(policyJson.riskTier, "critical");

            // 7. Circuit breaker upsert -> sample trip -> agent reset 403 -> human reset 200
            const upsertRes = yield* invoke(
              new Request("http://localhost/api/governance/circuit-breakers", {
                method: "PUT",
                headers: {
                  authorization: `Bearer ${policyEditSession.token}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify({
                  scopeKind: "thread",
                  scopeId: "t-http",
                  maxTurns: 5,
                  maxEstimatedUsd: 2.0,
                  maxIdenticalFailures: 2,
                  onTripAction: "pause",
                }),
              }),
            );
            assert.strictEqual(upsertRes.status, 200);

            yield* breaker.recordSample({
              scopeKind: "thread",
              scopeId: "t-http",
              threadId: "t-http",
              toolSignature: "shell:lint",
              failureCode: "ERR",
            });
            yield* breaker.recordSample({
              scopeKind: "thread",
              scopeId: "t-http",
              threadId: "t-http",
              toolSignature: "shell:lint",
              failureCode: "ERR",
            });

            const getBreakerRes = yield* invoke(
              new Request("http://localhost/api/governance/circuit-breakers/thread/t-http", {
                headers: { authorization: `Bearer ${policyEditSession.token}` },
              }),
            );
            assert.strictEqual(getBreakerRes.status, 200);
            const getBreakerJson = (yield* Effect.promise(() => getBreakerRes.json())) as {
              evaluation: { state: string };
            };
            assert.strictEqual(getBreakerJson.evaluation.state, "TRIPPED_PAUSED");

            const agentResetRes = yield* invoke(
              new Request("http://localhost/api/governance/circuit-breakers/reset", {
                method: "POST",
                headers: {
                  authorization: `Bearer ${policyEditSession.token}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify({
                  scopeKind: "thread",
                  scopeId: "t-http",
                  threadId: "t-http",
                  actorType: "agent",
                }),
              }),
            );
            assert.strictEqual(agentResetRes.status, 403);
            const agentResetJson = (yield* Effect.promise(() => agentResetRes.json())) as Record<
              string,
              unknown
            >;
            assert.strictEqual(agentResetJson.code, "operation_forbidden");
            assert.strictEqual(agentResetJson.reason, "human_reset_required");
            assert.isUndefined(agentResetJson.stack);

            const humanResetRes = yield* invoke(
              new Request("http://localhost/api/governance/circuit-breakers/reset", {
                method: "POST",
                headers: {
                  authorization: `Bearer ${policyEditSession.token}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify({
                  scopeKind: "thread",
                  scopeId: "t-http",
                  threadId: "t-http",
                  actorType: "user",
                }),
              }),
            );
            assert.strictEqual(humanResetRes.status, 200);
            const humanResetJson = (yield* Effect.promise(() => humanResetRes.json())) as {
              state: string;
            };
            assert.strictEqual(humanResetJson.state, "CLOSED");

            // 8. Worktree leases listing -> 200
            const leasesRes = yield* invoke(
              new Request("http://localhost/api/governance/worktree-leases?status=active", {
                headers: { authorization: `Bearer ${policyEditSession.token}` },
              }),
            );
            assert.strictEqual(leasesRes.status, 200);
            const leasesJson = (yield* Effect.promise(() => leasesRes.json())) as {
              leases: Array<{ worktreeId: string }>;
            };
            assert.strictEqual(leasesJson.leases[0]?.worktreeId, "wt-http-1");
          } finally {
            yield* Effect.promise(() => dispose());
          }
        }).pipe(Effect.provide(servicesLayer));
      }).pipe(Effect.provide(NodeServices.layer)),
  );
});
