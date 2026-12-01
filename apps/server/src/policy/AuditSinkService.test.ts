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

const makeTestLayer = (tempDir: string) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const baseLayer = Layer.mergeAll(
    ServerConfig.layerTest(tempDir, tempDir),
    SqlitePersistence.layerMemory,
  ).pipe(Layer.provideMerge(platformLayer));
  return AuditSinkService.layer.pipe(Layer.provideMerge(baseLayer));
};

describe("AuditSinkService", () => {
  it.effect(
    "writes hash-chained JSONL entries, redacts secrets before hashing, and verifies cleanly",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-audit-test-" });
        const layer = makeTestLayer(tempDir);

        yield* Effect.gen(function* () {
          const audit = yield* AuditSinkService.AuditSinkService;
          const first = yield* audit.append({
            actorId: "agent-1",
            threadId: "thread-alpha",
            toolKind: "shell",
            decision: "allow",
            riskTier: "medium",
            target:
              "curl -H 'Authorization: Bearer secret_token_1234567890' https://example.com api_key=sk-test-redaction-1234567890",
          });
          const second = yield* audit.append({
            actorId: "agent-1",
            threadId: "thread-alpha",
            toolKind: "fs_write",
            decision: "escalate",
            riskTier: "high",
            target: "src/index.ts",
          });

          assert.strictEqual(first.seq, 1);
          assert.strictEqual(second.seq, 2);
          assert.strictEqual(second.prevSha256, first.entrySha256);
          assert.notInclude(first.redactedTarget, "secret_token_1234567890");
          assert.notInclude(first.redactedTarget, "sk-test-redaction-1234567890");
          assert.include(first.redactedTarget, "[REDACTED]");

          const verify = yield* audit.verifyChain();
          assert.isTrue(verify.valid);
          assert.strictEqual(verify.checkedCount, 2);
          assert.isNull(verify.brokenAtSeq);

          const queried = yield* audit.query({
            threadId: "thread-alpha",
            decision: "escalate",
            limit: 10,
          });
          assert.strictEqual(queried.total, 1);
          assert.strictEqual(queried.entries[0]?.seq, 2);

          // Tamper 1 line in external JSONL and verify detection catches it.
          const config = yield* ServerConfig.ServerConfig;
          const auditDir = path.join(config.stateDir, "audit");
          const files = yield* fs.readDirectory(auditDir);
          const segPath = path.join(auditDir, files[0]!);
          const original = yield* fs.readFileString(segPath);
          const tampered = original.replace("src/index.ts", "src/tampered.ts");
          yield* fs.writeFileString(segPath, tampered);

          const broken = yield* audit.verifyChain();
          assert.isFalse(broken.valid);
          assert.strictEqual(broken.brokenAtSeq, 2);
        }).pipe(Effect.provide(layer));
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("serializes concurrent appends without breaking monotonic sequence or hash chain", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-audit-conc-" });
      const layer = makeTestLayer(tempDir);

      yield* Effect.gen(function* () {
        const audit = yield* AuditSinkService.AuditSinkService;
        yield* Effect.forEach(
          Array.from({ length: 8 }, (_, index) => index),
          (index) =>
            audit.append({
              actorId: "worker",
              threadId: "thread-conc",
              toolKind: "shell",
              decision: "allow",
              riskTier: "low",
              target: `cmd-${index}`,
            }),
          { concurrency: "unbounded" },
        );
        const verify = yield* audit.verifyChain();
        assert.isTrue(verify.valid);
        assert.strictEqual(verify.checkedCount, 8);
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
