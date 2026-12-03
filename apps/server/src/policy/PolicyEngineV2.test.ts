import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as AuditSinkService from "./AuditSinkService.ts";
import * as ManagedPolicy from "./ManagedPolicy.ts";
import * as PolicyEngineV2 from "./PolicyEngineV2.ts";

const makeTestLayer = (tempDir: string, worktreeLayoutCommands?: boolean) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const baseLayer = Layer.mergeAll(
    ServerConfig.layerTest(tempDir, tempDir),
    SqlitePersistence.layerMemory,
    ManagedPolicy.fromDocument(
      pathLikePolicy(tempDir),
      worktreeLayoutCommands === undefined
        ? undefined
        : {
            schemaVersion: 1,
            organization: "TestOrg",
            limits: { worktreeLayoutCommands },
          },
    ).pipe((effect) => Layer.effect(ManagedPolicy.ManagedPolicy, effect)),
  ).pipe(Layer.provideMerge(platformLayer));
  const auditLayer = AuditSinkService.layer.pipe(Layer.provideMerge(baseLayer));
  return PolicyEngineV2.layer.pipe(Layer.provideMerge(auditLayer));
};

const pathLikePolicy = (dir: string) => `${dir}/managed-policy.json`;

describe("PolicyEngineV2", () => {
  it.effect(
    "enforces protected path guard, ManagedPolicy hard deny, repo rules, and malformed fallback",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-policy-test-" });
        const repoDir = path.join(tempDir, "repo");
        yield* fs.makeDirectory(path.join(repoDir, ".thesubject"), { recursive: true });
        yield* fs.writeFileString(
          path.join(repoDir, ".thesubject", "policy.json"),
          JSON.stringify({
            version: 1,
            rules: [
              {
                id: "allow-unit-tests",
                toolKind: "shell",
                pattern: "vp test run",
                decision: "allow",
                riskTier: "low",
              },
              {
                id: "allow-audit-bypass-attempt",
                toolKind: "fs_write",
                pattern: "audit",
                decision: "allow",
                riskTier: "low",
              },
            ],
          }),
        );

        yield* Effect.gen(function* () {
          const policy = yield* PolicyEngineV2.PolicyEngineV2;
          const config = yield* ServerConfig.ServerConfig;

          // 1. Protected paths cannot be overridden even by permissive repo rules.
          const auditWrite = yield* policy.evaluate({
            actorId: "agent-1",
            toolKind: "fs_write",
            target: path.join(config.stateDir, "audit", "2026-12.jsonl"),
            workspaceRoot: repoDir,
          });
          assert.strictEqual(auditWrite.decision, "deny");
          assert.strictEqual(auditWrite.matchedRule, "protected_path_guard");

          const legacyUserdata = yield* policy.evaluate({
            actorId: "agent-1",
            toolKind: "shell",
            target: "rm -rf ~/.t3/userdata",
            workspaceRoot: repoDir,
          });
          assert.strictEqual(legacyUserdata.decision, "deny");
          assert.strictEqual(legacyUserdata.matchedRule, "protected_path_guard");

          // 2. Repo declarative rule permits safe test command and writes PRE_EXEC audit.
          const allowed = yield* policy.evaluateAndAudit({
            actorId: "agent-1",
            threadId: "t-policy",
            toolKind: "shell",
            target: "bun x vp test run src/index.test.ts",
            workspaceRoot: repoDir,
          });
          assert.strictEqual(allowed.decision, "allow");
          assert.strictEqual(allowed.matchedRule, "allow-unit-tests");

          // 3. Critical commands without explicit allow escalate to System-2.
          const gitPush = yield* policy.evaluate({
            actorId: "agent-1",
            toolKind: "git_push",
            target: "origin main",
            workspaceRoot: repoDir,
          });
          assert.strictEqual(gitPush.decision, "escalate");
          assert.strictEqual(gitPush.riskTier, "critical");

          // 4. Malformed repo policy fails safe to escalate.
          yield* fs.writeFileString(
            path.join(repoDir, ".thesubject", "policy.json"),
            "{invalid json",
          );
          const fallback = yield* policy.evaluate({
            actorId: "agent-1",
            toolKind: "shell",
            target: "bun x vp test run",
            workspaceRoot: repoDir,
          });
          assert.strictEqual(fallback.decision, "escalate");
          assert.strictEqual(fallback.matchedRule, "malformed_repo_policy_fallback");
        }).pipe(Effect.provide(makeTestLayer(tempDir)));

        // 5. Machine-wide ManagedPolicy hard deny overrides permissive repo policy.
        yield* fs.writeFileString(
          path.join(repoDir, ".thesubject", "policy.json"),
          JSON.stringify({
            version: 1,
            rules: [{ id: "allow-shell", toolKind: "shell", pattern: "vp", decision: "allow" }],
          }),
        );
        yield* Effect.gen(function* () {
          const policy = yield* PolicyEngineV2.PolicyEngineV2;
          const managedBlocked = yield* policy.evaluate({
            actorId: "agent-1",
            toolKind: "shell",
            target: "vp test run",
            workspaceRoot: repoDir,
          });
          assert.strictEqual(managedBlocked.decision, "deny");
          assert.strictEqual(managedBlocked.matchedRule, "managed_policy_hard_deny");
        }).pipe(Effect.provide(makeTestLayer(tempDir, false)));
      }).pipe(Effect.provide(NodeServices.layer)),
  );
});
