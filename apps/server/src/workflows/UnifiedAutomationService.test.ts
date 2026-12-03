import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import type { LocalAiRuntimeContract } from "@thesubject/intelligence";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import Migration123DurableAutomation from "../persistence/Migrations/123_DurableAutomation.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as AuditSinkService from "../policy/AuditSinkService.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as PolicyEngineV2 from "../policy/PolicyEngineV2.ts";
import * as CircuitBreakerService from "../usage/CircuitBreakerService.ts";
import * as UnifiedAutomationService from "./UnifiedAutomationService.ts";

const LOCAL_OLLAMA: LocalAiRuntimeContract = {
  id: "local-ollama",
  provider: "ollama",
  modelId: "qwen2.5-coder:7b",
  endpointUrl: "http://127.0.0.1:11434",
  supportsStreaming: true,
  contextWindow: 32768,
};

const REMOTE_ANTHROPIC: LocalAiRuntimeContract = {
  id: "remote-anthropic",
  provider: "anthropic",
  modelId: "claude-haiku",
  endpointUrl: "https://api.anthropic.com/v1",
  supportsStreaming: true,
  contextWindow: 200000,
};

const makeTestLayer = (options: {
  readonly tempDir: string;
  readonly dbPath?: string;
  readonly worktreeLayoutCommands?: boolean;
}) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const sqliteLayer =
    options.dbPath === undefined
      ? SqlitePersistence.layerMemory
      : SqlitePersistence.layerFromPath(options.dbPath);

  const migratedSqliteLayer = Layer.effectDiscard(Migration123DurableAutomation).pipe(
    Layer.provideMerge(sqliteLayer),
  );

  const managedPolicyLayer = Layer.effect(
    ManagedPolicy.ManagedPolicy,
    ManagedPolicy.fromDocument(
      `${options.tempDir}/managed-policy.json`,
      options.worktreeLayoutCommands === undefined
        ? undefined
        : {
            schemaVersion: 1,
            organization: "TestOrg",
            limits: { worktreeLayoutCommands: options.worktreeLayoutCommands },
          },
    ),
  );

  const baseLayer = Layer.mergeAll(
    ServerConfig.layerTest(options.tempDir, options.tempDir),
    migratedSqliteLayer,
    managedPolicyLayer,
  ).pipe(Layer.provideMerge(platformLayer));

  const auditLayer = AuditSinkService.layer.pipe(Layer.provideMerge(baseLayer));
  const policyAndBreakerLayer = Layer.mergeAll(
    PolicyEngineV2.layer,
    CircuitBreakerService.layer,
  ).pipe(Layer.provideMerge(auditLayer));

  return UnifiedAutomationService.layer.pipe(Layer.provideMerge(policyAndBreakerLayer));
};

describe("UnifiedAutomationService", () => {
  it.effect(
    "deduplicates retries after simulated crash recovery without creating duplicate runs",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-auto-crash-" });
        const dbPath = path.join(tempDir, "automation.sqlite");
        const repoDir = path.join(tempDir, "repo");
        yield* fs.makeDirectory(path.join(repoDir, ".thesubject"), { recursive: true });
        yield* fs.writeFileString(
          path.join(repoDir, ".thesubject", "policy.json"),
          JSON.stringify({
            version: 1,
            rules: [
              {
                id: "allow-vp-test",
                toolKind: "shell",
                pattern: "vp test",
                decision: "allow",
                riskTier: "low",
              },
            ],
          }),
        );

        const idempotencyKey = "sched-nightly:2026-12-02T00:00:00Z";
        const dispatchInput = {
          scheduleId: "sched-nightly",
          idempotencyKey,
          triggerKind: "schedule" as const,
          actorId: "scheduler",
          threadId: "thread-crash",
          toolKind: "shell" as const,
          target: "bun x vp test run",
          workspaceRoot: repoDir,
          routingPolicy: {
            preferLocal: true,
            locality: "hybrid" as const,
            fallbackOrder: ["local-ollama", "remote-anthropic"],
            routingMode: "local-first" as const,
          },
        };

        // First server instance claims and starts the run, then crashes before marking completed.
        const firstRunId = yield* Effect.gen(function* () {
          const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
          yield* automation.registerRuntime(LOCAL_OLLAMA);
          yield* automation.registerRuntime(REMOTE_ANTHROPIC);

          const result = yield* automation.dispatchRun(dispatchInput);
          assert.isFalse(result.deduplicated);
          assert.strictEqual(result.status, "running");
          assert.strictEqual(result.routingDecision?.runtimeId, "local-ollama");
          assert.strictEqual(result.policyDecision?.decision, "allow");
          assert.strictEqual(result.breakerState, "CLOSED");
          return result.runId;
        }).pipe(Effect.provide(makeTestLayer({ tempDir, dbPath })));

        // Restarted server instance recovers inflight runs and deduplicates retry.
        yield* Effect.gen(function* () {
          const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
          const sql = yield* SqlClient.SqlClient;
          yield* automation.registerRuntime(LOCAL_OLLAMA);

          const recovered = yield* automation.recoverInflightRuns();
          assert.strictEqual(recovered.length, 1);
          assert.strictEqual(recovered[0]?.runId, firstRunId);
          assert.strictEqual(recovered[0]?.status, "failed");
          assert.isNotNull(recovered[0]?.completedAtIso);

          const retry = yield* automation.dispatchRun(dispatchInput);
          assert.isTrue(retry.deduplicated);
          assert.strictEqual(retry.runId, firstRunId);
          assert.strictEqual(retry.status, "failed");

          const counts = yield* sql<{ readonly total: number }>`
            SELECT COUNT(*) AS total
            FROM durable_automation_runs
            WHERE idempotency_key = ${idempotencyKey}
          `;
          assert.strictEqual(counts[0]?.total, 1);

          // A separate run with a new key completes and rejects invalid subsequent transitions.
          const second = yield* automation.dispatchRun({
            ...dispatchInput,
            idempotencyKey: "sched-nightly:2026-12-02T01:00:00Z",
          });
          assert.isFalse(second.deduplicated);
          assert.strictEqual(second.status, "running");

          const completed = yield* automation.markCompleted(second.runId);
          assert.strictEqual(completed.status, "completed");
          assert.isNotNull(completed.completedAtIso);

          const invalidTransitionExit = yield* Effect.exit(
            automation.markFailed(second.runId, "late failure"),
          );
          assert.isTrue(Exit.isFailure(invalidTransitionExit));
          if (Exit.isFailure(invalidTransitionExit)) {
            assert.include(String(invalidTransitionExit.cause), "AutomationInvalidTransitionError");
          }

          const missingExit = yield* Effect.exit(automation.markCompleted("nonexistent-run"));
          assert.isTrue(Exit.isFailure(missingExit));
          if (Exit.isFailure(missingExit)) {
            assert.include(String(missingExit.cause), "AutomationRunNotFoundError");
          }

          const listed = yield* automation.listRuns({ scheduleId: "sched-nightly" });
          assert.strictEqual(listed.length, 2);
          const fetched = yield* automation.getRunByIdempotencyKey(idempotencyKey);
          assert.strictEqual(fetched?.runId, firstRunId);
        }).pipe(Effect.provide(makeTestLayer({ tempDir, dbPath })));
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("blocks runs on PolicyEngineV2 hard-deny and tripped CircuitBreakerService", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-auto-gates-" });

      // 1. Policy hard-deny gate blocks protected target before breaker or routing.
      yield* Effect.gen(function* () {
        const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
        yield* automation.registerRuntime(LOCAL_OLLAMA);

        const denied = yield* automation.dispatchRun({
          scheduleId: "sched-evil",
          idempotencyKey: "policy-deny-1",
          triggerKind: "webhook",
          actorId: "webhook-actor",
          threadId: "thread-policy",
          toolKind: "shell",
          target: "rm -rf ~/.t3/userdata",
          routingPolicy: {
            preferLocal: true,
            locality: "local",
            fallbackOrder: ["local-ollama"],
          },
        });

        assert.isFalse(denied.deduplicated);
        assert.strictEqual(denied.status, "blocked_policy");
        assert.strictEqual(denied.policyDecision?.decision, "deny");
        assert.strictEqual(denied.policyDecision?.matchedRule, "protected_path_guard");
        assert.isNull(denied.routingDecision);
        assert.isNull(denied.breakerState);
      }).pipe(Effect.provide(makeTestLayer({ tempDir })));

      // 2. ManagedPolicy hard-deny also produces blocked_policy.
      yield* Effect.gen(function* () {
        const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
        const denied = yield* automation.dispatchRun({
          idempotencyKey: "managed-deny-1",
          triggerKind: "manual",
          actorId: "user-1",
          toolKind: "shell",
          target: "echo hello",
          routingPolicy: {
            preferLocal: true,
            locality: "hybrid",
            fallbackOrder: [],
          },
        });
        assert.strictEqual(denied.status, "blocked_policy");
        assert.strictEqual(denied.policyDecision?.matchedRule, "managed_policy_hard_deny");
      }).pipe(Effect.provide(makeTestLayer({ tempDir, worktreeLayoutCommands: false })));

      // 3. Tripped CircuitBreakerService blocks with blocked_breaker.
      yield* Effect.gen(function* () {
        const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
        const breaker = yield* CircuitBreakerService.CircuitBreakerService;
        yield* automation.registerRuntime(LOCAL_OLLAMA);

        yield* breaker.upsertPolicy({
          scopeKind: "workflow",
          scopeId: "wf-tripped",
          maxTurns: 1,
          maxEstimatedUsd: 5.0,
          maxIdenticalFailures: 2,
          onTripAction: "pause",
        });

        const tripped = yield* breaker.recordSample({
          scopeKind: "workflow",
          scopeId: "wf-tripped",
          threadId: "thread-wf",
          estimatedUsd: 0.25,
        });
        assert.strictEqual(tripped.state, "TRIPPED_PAUSED");

        const blocked = yield* automation.dispatchRun({
          workflowId: "wf-tripped",
          idempotencyKey: "breaker-trip-1",
          triggerKind: "workflow",
          actorId: "wf-runner",
          threadId: "thread-wf",
          toolKind: "fs_read",
          target: "README.md",
          routingPolicy: {
            preferLocal: true,
            locality: "hybrid",
            fallbackOrder: ["local-ollama"],
          },
        });

        assert.isFalse(blocked.deduplicated);
        assert.strictEqual(blocked.status, "blocked_breaker");
        assert.strictEqual(blocked.breakerState, "TRIPPED_PAUSED");
        assert.isNull(blocked.routingDecision);
      }).pipe(Effect.provide(makeTestLayer({ tempDir })));
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("enforces airgapped and local-first routing through @thesubject/intelligence", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-auto-route-" });

      // Airgapped fails closed when only remote runtimes are registered.
      yield* Effect.gen(function* () {
        const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
        yield* automation.registerRuntime(REMOTE_ANTHROPIC);

        const failedAirgap = yield* automation.dispatchRun({
          idempotencyKey: "airgap-fail-closed-1",
          triggerKind: "workflow",
          actorId: "wf-runner",
          toolKind: "fs_read",
          target: "src/index.ts",
          routingPolicy: {
            preferLocal: false,
            locality: "remote",
            fallbackOrder: ["remote-anthropic"],
            airgapped: true,
          },
        });

        assert.strictEqual(failedAirgap.status, "failed");
        assert.isNull(failedAirgap.routingDecision);
        assert.include(failedAirgap.run.errorMessage ?? "", "airgapped");
      }).pipe(Effect.provide(makeTestLayer({ tempDir })));

      // Airgapped selects loopback runtime even when remote runtime appears first in fallbackOrder.
      yield* Effect.gen(function* () {
        const automation = yield* UnifiedAutomationService.UnifiedAutomationService;
        const breaker = yield* CircuitBreakerService.CircuitBreakerService;
        yield* automation.registerRuntime(REMOTE_ANTHROPIC);
        yield* automation.registerRuntime(LOCAL_OLLAMA);
        yield* automation.setRuntimeHealth("local-ollama", { healthy: true, latencyMs: 22 });

        const runtimes = yield* automation.listRuntimes();
        assert.strictEqual(runtimes.length, 2);

        const airgapLocal = yield* automation.dispatchRun({
          idempotencyKey: "airgap-local-1",
          triggerKind: "schedule",
          actorId: "scheduler",
          toolKind: "fs_read",
          target: "package.json",
          routingPolicy: {
            preferLocal: false,
            locality: "remote",
            fallbackOrder: ["remote-anthropic", "local-ollama"],
            routingMode: "airgapped",
          },
        });

        assert.strictEqual(airgapLocal.status, "running");
        assert.strictEqual(airgapLocal.routingDecision?.runtimeId, "local-ollama");
        assert.strictEqual(airgapLocal.routingDecision?.locality, "local");
        assert.isTrue(airgapLocal.routingDecision?.airgapped);

        // DEGRADED_LOCAL breaker state overrides remote-first to local-only.
        yield* breaker.upsertPolicy({
          scopeKind: "workflow",
          scopeId: "wf-degraded",
          maxTurns: 1,
          maxEstimatedUsd: 5,
          maxIdenticalFailures: 2,
          onTripAction: "downgrade_local",
        });
        yield* breaker.recordSample({
          scopeKind: "workflow",
          scopeId: "wf-degraded",
          threadId: "thread-degraded",
          estimatedUsd: 0.1,
          hasHealthyLocalRuntime: true,
        });

        const downgraded = yield* automation.dispatchRun({
          workflowId: "wf-degraded",
          idempotencyKey: "degraded-local-1",
          triggerKind: "workflow",
          actorId: "wf-runner",
          threadId: "thread-degraded",
          toolKind: "fs_read",
          target: "README.md",
          routingPolicy: {
            preferLocal: false,
            locality: "remote",
            fallbackOrder: ["remote-anthropic", "local-ollama"],
            routingMode: "remote-first",
          },
        });

        assert.strictEqual(downgraded.status, "running");
        assert.strictEqual(downgraded.breakerState, "DEGRADED_LOCAL");
        assert.strictEqual(downgraded.routingDecision?.runtimeId, "local-ollama");
        assert.strictEqual(downgraded.routingDecision?.locality, "local");
      }).pipe(Effect.provide(makeTestLayer({ tempDir })));
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
