import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import Migration0122 from "../persistence/Migrations/122_ProvenanceLineage.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProvenanceLedgerService from "./ProvenanceLedgerService.ts";

const makeTestLayer = (tempDir: string) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const baseLayer = Layer.mergeAll(
    ServerConfig.layerTest(tempDir, tempDir),
    SqlitePersistence.layerMemory,
  ).pipe(Layer.provideMerge(platformLayer));
  // Apply 122 idempotently until Migrations.ts registers it centrally.
  const migrationLayer = Layer.effectDiscard(Migration0122).pipe(Layer.provideMerge(baseLayer));
  return ProvenanceLedgerService.layer.pipe(Layer.provideMerge(migrationLayer));
};

const makeSha = (seed: number) => seed.toString(16).padStart(40, "0");

describe("ProvenanceLedgerService", () => {
  it.effect(
    "records idempotent commit lineage and resolves ordered session/turn/MCP/audit trace",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-prov-test-" });
        const layer = makeTestLayer(tempDir);

        yield* Effect.gen(function* () {
          const ledger = yield* ProvenanceLedgerService.ProvenanceLedgerService;
          const commitSha = makeSha(0xabcdef);

          const first = yield* ledger.recordLineage({
            lineageId: "lin-step-1",
            commitSha: commitSha.toUpperCase(),
            threadId: "thread-prov-1",
            turnId: "turn-1",
            sessionId: "session-1",
            actorId: "agent-codex",
            provider: "codex",
            model: "gpt-5",
            toolCallIds: ["tc-1", "tc-2", "tc-1"],
            mcpServers: ["filesystem", "github"],
            auditSeq: 12,
            decisionSummary: "Ran targeted tests before staging patch",
            diffSummary: "1 file changed",
            branchName: "feat/f3",
            createdAtIso: "2026-12-02T01:00:00.000Z",
          });
          assert.strictEqual(first.commitSha, commitSha);
          assert.deepStrictEqual(first.toolCallIds, ["tc-1", "tc-2"]);

          // Replaying the same lineageId is idempotent and preserves the original row.
          const replay = yield* ledger.recordLineage({
            lineageId: "lin-step-1",
            commitSha,
            threadId: "thread-prov-1",
            turnId: "turn-mutated",
            sessionId: "session-mutated",
            actorId: "agent-other",
          });
          assert.strictEqual(replay.turnId, "turn-1");
          assert.strictEqual(replay.sessionId, "session-1");
          assert.strictEqual(replay.auditSeq, 12);

          yield* ledger.recordLineage({
            lineageId: "lin-step-2",
            commitSha,
            threadId: "thread-prov-1",
            turnId: "turn-2",
            sessionId: "session-2",
            actorId: "agent-verifier",
            toolCallIds: ["tc-3"],
            mcpServers: ["github", "vitest"],
            auditSeq: 15,
            createdAtIso: "2026-12-02T01:02:00.000Z",
          });

          const byCommit = yield* ledger.queryByCommitSha(commitSha.toUpperCase());
          assert.isTrue(byCommit.found);
          assert.strictEqual(byCommit.commitSha, commitSha);
          assert.strictEqual(byCommit.entries.length, 2);
          assert.deepStrictEqual(byCommit.turnIds, ["turn-1", "turn-2"]);
          assert.deepStrictEqual(byCommit.sessionIds, ["session-1", "session-2"]);
          assert.deepStrictEqual(byCommit.actorIds, ["agent-codex", "agent-verifier"]);
          assert.deepStrictEqual(byCommit.toolCallIds, ["tc-1", "tc-2", "tc-3"]);
          assert.deepStrictEqual(byCommit.mcpServers, ["filesystem", "github", "vitest"]);
          assert.deepStrictEqual(byCommit.auditSeqs, [12, 15]);
          assert.isBelow(byCommit.queryElapsedMs, 50);

          const missing = yield* ledger.queryByCommitSha(makeSha(0x999999));
          assert.isFalse(missing.found);
          assert.deepStrictEqual(missing.entries, []);

          const byThread = yield* ledger.queryByThread("thread-prov-1", 1);
          assert.strictEqual(byThread.length, 1);
          assert.strictEqual(byThread[0]?.lineageId, "lin-step-2");

          // Omitting lineageId generates a valid UUID automatically.
          const autoEntry = yield* ledger.recordLineage({
            commitSha: makeSha(0x123456),
            threadId: "thread-prov-auto",
            turnId: "turn-auto",
            sessionId: "session-auto",
            actorId: "agent-auto",
          });
          assert.isAbove(autoEntry.lineageId.length, 0);

          const invalidCommitExit = yield* Effect.exit(ledger.queryByCommitSha("not-a-sha"));
          assert.isTrue(Exit.isFailure(invalidCommitExit));

          const invalidLimitExit = yield* Effect.exit(ledger.queryByThread("thread-prov-1", 0));
          assert.isTrue(Exit.isFailure(invalidLimitExit));
        }).pipe(Effect.provide(layer));
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("resolves commit SHA lineage in under 50ms across 250+ rows using the index", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-prov-perf-" });
      const layer = makeTestLayer(tempDir);

      yield* Effect.gen(function* () {
        const ledger = yield* ProvenanceLedgerService.ProvenanceLedgerService;
        const sql = yield* SqlClient.SqlClient;

        yield* Effect.forEach(
          Array.from({ length: 250 }, (_, index) => index),
          (index) =>
            ledger.recordLineage({
              lineageId: `lin-bulk-${index}`,
              commitSha: makeSha(index + 1),
              threadId: `thread-${index % 10}`,
              turnId: `turn-${index}`,
              sessionId: `session-${index % 5}`,
              actorId: `actor-${index % 3}`,
              toolCallIds: [`tc-${index}`],
              mcpServers: ["filesystem"],
              auditSeq: index + 1,
              createdAtIso: `2026-12-02T02:${String(Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}.000Z`,
            }),
          { concurrency: 10 },
        );

        const targetSha = makeSha(187);
        const plan = yield* sql<{ readonly detail: string }>`
          EXPLAIN QUERY PLAN
          SELECT lineage_id FROM provenance_lineage
          WHERE commit_sha = ${targetSha}
          ORDER BY created_at_iso ASC, lineage_id ASC
        `;
        const planText = plan.map((row) => row.detail).join(" ");
        assert.include(planText, "provenance_lineage_commit_sha_idx");

        const result = yield* ledger.queryByCommitSha(targetSha);
        assert.isTrue(result.found);
        assert.strictEqual(result.entries.length, 1);
        assert.strictEqual(result.entries[0]?.auditSeq, 187);
        assert.isAtLeast(result.queryElapsedMs, 0);
        assert.isBelow(result.queryElapsedMs, 50);
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
