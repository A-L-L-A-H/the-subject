import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import {
  buildWorkGraphDag,
  dagEdgeKey,
  dagNodeKey,
  graphCommitmentKey,
  normalizeOwnerPath,
  pathsOverlap,
  selectDisjointFrontier,
  tasksConflict,
  type WorkTask,
} from "./TaskGraphEngine.ts";

const task = (
  taskId: string,
  ownerFiles: ReadonlyArray<string>,
  dependsOn: ReadonlyArray<string> = [],
  priority = 0,
): WorkTask => ({ taskId, ownerFiles, dependsOn, priority });

describe("TaskGraphEngine", () => {
  it("uses deterministic thesubject/taskos keys", () => {
    assert.equal(dagNodeKey("T01"), "thesubject/taskos/dag/node/T01");
    assert.equal(dagEdgeKey("T01", "T02"), "thesubject/taskos/dag/edge/T01/T02");
  });

  it("normalizes paths and proves owner-file disjointness", () => {
    assert.equal(normalizeOwnerPath(".\\apps\\server\\src\\a.ts"), "apps/server/src/a.ts");
    assert.equal(pathsOverlap("apps/server/src/taskos/A.ts", "apps/server/src/taskos/A.ts"), true);
    assert.equal(pathsOverlap("apps/server/src/taskos", "apps/server/src/taskos/A.ts"), true);
    assert.equal(pathsOverlap("apps/server/src/taskos/A.ts", "apps/mobile/src/A.ts"), false);
    assert.equal(tasksConflict(task("a", ["a.ts"]), task("b", ["b.ts"])), false);
    assert.equal(tasksConflict(task("a", ["dir/"]), task("b", ["dir/b.ts"])), true);
  });

  it("builds a deterministic topological DAG with cycle detection", () => {
    const dag = buildWorkGraphDag([
      task("C", ["c.ts"], ["B"]),
      task("A", ["a.ts"]),
      task("B", ["b.ts"], ["A"]),
      task("D", ["d.ts"], ["C"]),
    ]);
    assert.deepEqual(dag.roots, [dagNodeKey("A")]);
    assert.deepEqual(dag.leaves, [dagNodeKey("D")]);
    assert.deepEqual(
      dag.topologicalOrder.map((key) => dag.nodes[key]!.taskId),
      ["A", "B", "C", "D"],
    );
    assert.deepEqual(dag.cycleTaskIds, []);
    const cyclic = buildWorkGraphDag([task("X", ["x.ts"], ["Y"]), task("Y", ["y.ts"], ["X"])]);
    assert.deepEqual(cyclic.cycleTaskIds, ["X", "Y"]);
  });

  it("selects a maximal pairwise-disjoint frontier", () => {
    const tasks = [
      task("A", ["apps/server/src/a.ts"], [], 1),
      task("B", ["apps/server/src/a.ts"], [], 2), // conflicts with A
      task("C", ["apps/mobile/src/c.ts"], [], 3),
      task("D", ["apps/mobile/src/c.ts"], ["C"]), // blocked until C is done
    ];
    const dag = buildWorkGraphDag(tasks);
    const selection = selectDisjointFrontier(dag, tasks);
    assert.deepEqual(selection.frontier, ["A", "C"]);
    assert.deepEqual(selection.conflicts["B"], ["A"]);
    assert.equal(selection.skipped.includes("B"), true);
  });

  it.effect("derives deterministic commitment keys from DateTime", () =>
    Effect.gen(function* () {
      const dag = buildWorkGraphDag([task("A", ["a.ts"])]);
      const now = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
      const key = yield* graphCommitmentKey(dag, now);
      assert.match(key, /^thesubject\/taskos\/dag\/commitment\//);
      assert.equal(key, yield* graphCommitmentKey(dag, now));
    }),
  );
});
