import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as AuditSinkService from "../policy/AuditSinkService.ts";
import * as CircuitBreakerService from "./CircuitBreakerService.ts";

const makeTestLayer = (tempDir: string) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const baseLayer = Layer.mergeAll(
    ServerConfig.layerTest(tempDir, tempDir),
    SqlitePersistence.layerMemory,
  ).pipe(Layer.provideMerge(platformLayer));
  const auditLayer = AuditSinkService.layer.pipe(Layer.provideMerge(baseLayer));
  return CircuitBreakerService.layer.pipe(Layer.provideMerge(auditLayer));
};

describe("CircuitBreakerService", () => {
  it.effect(
    "warns at 80%, trips on 3x identical failures, rejects agent reset, and audits human reset",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-cb-test-" });
        const layer = makeTestLayer(tempDir);

        yield* Effect.gen(function* () {
          const breaker = yield* CircuitBreakerService.CircuitBreakerService;
          const audit = yield* AuditSinkService.AuditSinkService;

          yield* breaker.upsertPolicy({
            scopeKind: "thread",
            scopeId: "t-loop",
            maxTurns: 5,
            maxEstimatedUsd: 1.0,
            maxIdenticalFailures: 3,
            onTripAction: "pause",
          });

          const s1 = yield* breaker.recordSample({
            scopeKind: "thread",
            scopeId: "t-loop",
            threadId: "t-loop",
            promptChars: 1000,
            completionChars: 1000,
            toolSignature: "shell:vp test",
            failureCode: "EXIT_1",
          });
          assert.strictEqual(s1.state, "CLOSED");
          assert.isAbove(s1.estimatedUsdUsed, 0);

          const s2 = yield* breaker.recordSample({
            scopeKind: "thread",
            scopeId: "t-loop",
            threadId: "t-loop",
            estimatedUsd: 0.2,
            toolSignature: "shell:vp test",
            failureCode: "EXIT_1",
          });
          assert.strictEqual(s2.identicalFailureStreak, 2);

          const s3 = yield* breaker.recordSample({
            scopeKind: "thread",
            scopeId: "t-loop",
            threadId: "t-loop",
            estimatedUsd: 0.1,
            toolSignature: "shell:vp test",
            failureCode: "EXIT_1",
          });
          assert.strictEqual(s3.state, "TRIPPED_PAUSED");
          assert.isTrue(s3.tripped);

          // Agent self-reset must be rejected.
          const forbiddenExit = yield* Effect.exit(
            breaker.reset({
              scopeKind: "thread",
              scopeId: "t-loop",
              threadId: "t-loop",
              actorId: "agent-1",
              actorType: "agent",
            }),
          );
          assert.isTrue(Exit.isFailure(forbiddenExit));

          // Human operator reset succeeds and logs to F4 external audit sink.
          const resetResult = yield* breaker.reset({
            scopeKind: "thread",
            scopeId: "t-loop",
            threadId: "t-loop",
            actorId: "user-session-1",
            actorType: "user",
            reason: "Fixed lint manually",
          });
          assert.strictEqual(resetResult.state, "CLOSED");
          assert.strictEqual(resetResult.turnsUsed, 0);

          // 80% warning threshold check.
          for (let i = 0; i < 4; i++) {
            const step = yield* breaker.recordSample({
              scopeKind: "thread",
              scopeId: "t-loop",
              threadId: "t-loop",
              estimatedUsd: 0.05,
            });
            if (i === 3) {
              assert.strictEqual(step.state, "WARNING_80PCT");
              assert.isTrue(step.warningTriggered);
            }
          }

          const audited = yield* audit.query({ threadId: "t-loop" });
          assert.strictEqual(audited.total, 1);
          assert.strictEqual(audited.entries[0]?.toolKind, "circuit_breaker_reset");
        }).pipe(Effect.provide(layer));
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect(
    "downgrades to DEGRADED_LOCAL when policy prefers local fallback and runtime is healthy",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-cb-local-" });
        const layer = makeTestLayer(tempDir);

        yield* Effect.gen(function* () {
          const breaker = yield* CircuitBreakerService.CircuitBreakerService;
          yield* breaker.upsertPolicy({
            scopeKind: "workflow",
            scopeId: "wf-1",
            maxTurns: 1,
            maxEstimatedUsd: 5.0,
            maxIdenticalFailures: 3,
            onTripAction: "downgrade_local",
          });

          const res = yield* breaker.recordSample({
            scopeKind: "workflow",
            scopeId: "wf-1",
            threadId: "wf-1",
            estimatedUsd: 0.1,
            hasHealthyLocalRuntime: true,
          });
          assert.strictEqual(res.state, "DEGRADED_LOCAL");
          assert.isTrue(res.tripped);
        }).pipe(Effect.provide(layer));
      }).pipe(Effect.provide(NodeServices.layer)),
  );
});
