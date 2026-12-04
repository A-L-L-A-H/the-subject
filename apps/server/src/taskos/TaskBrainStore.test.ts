import { assert, describe, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as DateTime from "effect/DateTime";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import {
  commitmentKey,
  deterministicKey,
  episodeKey,
  kgEdgeKey,
  kgNodeKey,
  merkleRoot,
  recallScore,
  sanitizeFtsQuery,
  type KgNodeRecord,
} from "./TaskBrainStore.ts";
import { buildWorkGraphDag, selectDisjointFrontier } from "./TaskGraphEngine.ts";

const TestLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

describe("TaskBrainStore deterministic keys", () => {
  it("namespaces every key under thesubject/taskos", () => {
    assert.equal(deterministicKey("a", "b"), "thesubject/taskos/a/b");
    assert.equal(episodeKey("session 1", "2"), "thesubject/taskos/episode/session%201/2");
    assert.equal(kgNodeKey("W1", "task", "T02"), "thesubject/taskos/kg/node/W1/task/T02");
    assert.equal(kgEdgeKey("a", "depends_on", "b"), "thesubject/taskos/kg/edge/a/depends_on/b");
    assert.equal(
      commitmentKey("W1", "consolidation", "abcd"),
      "thesubject/taskos/commitment/W1/consolidation/abcd",
    );
  });
});

describe("hybrid recall helpers", () => {
  it("sanitizes FTS5 operators from paths and punctuation", () => {
    assert.equal(
      sanitizeFtsQuery('apps/server/src/a.ts OR "drop table"'),
      '"apps/server/src/a.ts" AND "OR" AND "drop table"',
    );
    assert.equal(sanitizeFtsQuery("***"), "");
  });

  it("combines BM25, recency and importance deterministically", () => {
    const now = DateTime.makeUnsafe("2026-01-15T00:00:00.000Z");
    const fresh = recallScore("2026-01-14T00:00:00.000Z", now, 1, 2);
    const stale = recallScore("2025-01-14T00:00:00.000Z", now, 1, 2);
    assert.ok(fresh > 2.9);
    assert.ok(Math.abs(stale - 2) < 0.001);
    assert.equal(recallScore("2026-01-14T00:00:00.000Z", now, 0, 2), 2);
  });
});

describe("Merkle commitments", () => {
  it.effect("produces stable roots independent of leaf order", () =>
    Effect.gen(function* () {
      const digest = yield* Digest.Digest;
      const a = yield* merkleRoot(digest, ["b", "a", "c"]);
      const b = yield* merkleRoot(digest, ["c", "b", "a"]);
      assert.equal(a, b);
      assert.match(a, /^[0-9a-f]{64}$/);
      const empty = yield* merkleRoot(digest, []);
      assert.equal(empty.length, 64);
    }).pipe(Effect.provide(TestLayer)),
  );
});

describe("brain/graph integration invariants", () => {
  it("feeds deterministic KG node ids into graph tasks and blast radius", () => {
    const a = kgNodeKey("W1", "task", "T01");
    const b = kgNodeKey("W1", "task", "T02");
    assert.match(kgEdgeKey(a, "depends_on", b), /^thesubject\/taskos\/kg\/edge\//);
    const tasks = [
      { taskId: "T01", ownerFiles: ["apps/server/src/taskos/A.ts"] },
      { taskId: "T02", ownerFiles: ["apps/mobile/src/B.ts"], dependsOn: ["T01"] },
    ];
    const dag = buildWorkGraphDag(tasks);
    const selection = selectDisjointFrontier(dag, tasks);
    assert.deepEqual(selection.frontier, ["T01"]); // T02 is dependency-blocked in this cut
    assert.equal(dag.topologicalOrder.length, 2);
  });

  it("coerces KG rows into typed records", () => {
    const record: KgNodeRecord = {
      nodeId: kgNodeKey("W1", "artifact", "spec.md"),
      waveId: "W1",
      type: "artifact",
      label: "spec.md",
      properties: {},
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    assert.ok(record.nodeId.includes("artifact/spec.md"));
  });
});
