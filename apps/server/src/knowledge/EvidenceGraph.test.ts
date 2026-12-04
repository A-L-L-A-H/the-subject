import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "@effect/vitest";

import {
  EvidenceGraphError,
  bm25Rank,
  makeEvidenceGraph,
  scoreTwoHopSubgraph,
  type EvidenceEdge,
  type EvidenceNode,
} from "./EvidenceGraph.js";

const nodes: ReadonlyArray<EvidenceNode> = [
  { id: "a", label: "signal lattice", summary: "temporal signal" },
  { id: "b", label: "world radar", summary: "source evidence" },
  { id: "c", label: "provenance", summary: "audit trail" },
  { id: "d", label: "outside", summary: "not linked" },
];

const edges: ReadonlyArray<EvidenceEdge> = [
  { id: "ab", sourceId: "a", targetId: "b", relation: "supports", weight: 2 },
  { id: "bc", sourceId: "b", targetId: "c", relation: "supports", weight: 3 },
  { id: "cd", sourceId: "c", targetId: "d", relation: "supports", weight: 1 },
];

describe("EvidenceGraph", () => {
  it.effect("rejects duplicate nodes, invalid nodes, and dangling or duplicate edges", () =>
    Effect.gen(function* () {
      const graph = makeEvidenceGraph();
      yield* graph.addNode(nodes[0]!);
      const duplicate = yield* graph.addNode(nodes[0]!).pipe(Effect.flip);
      const invalid = yield* graph.addNode({ id: "", label: "" }).pipe(Effect.flip);
      const dangling = yield* graph.addEdge(edges[0]!).pipe(Effect.flip);
      yield* graph.addNode(nodes[1]!);
      yield* graph.addEdge(edges[0]!);
      const duplicateEdge = yield* graph.addEdge(edges[0]!).pipe(Effect.flip);
      const result = {
        duplicate,
        invalid,
        dangling,
        duplicateEdge,
        edgeIds: (yield* graph.edges).map((edge) => edge.id),
      };
      expect(result.duplicate).toBeInstanceOf(EvidenceGraphError);
      expect(result.duplicate._tag).toBe("EvidenceGraphError");
      expect(result.invalid.reason).toBe("InvalidEvidenceNode");
      expect(result.dangling.reason).toBe("NodeNotFound");
      expect(result.duplicateEdge.reason).toBe("DuplicateEdgeId");
      expect(result.edgeIds).toEqual(["ab"]);
    }),
  );
});

it("ranks documents with BM25", () => {
  const ranked = bm25Rank("signal", [
    { id: "a", text: "signal signal temporal" },
    { id: "b", text: "unrelated text" },
    { id: "c", text: "signal provenance" },
  ]);
  expect(ranked.map((entry) => entry.id)).toEqual(["a", "c"]);
  expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
});

it("scores only the two-hop neighborhood", () => {
  const now = DateTime.makeUnsafe("2024-01-02T03:04:05.000Z");
  const subgraph = scoreTwoHopSubgraph("a", nodes, edges, "signal provenance", now);
  expect(subgraph.nodeIds.toSorted()).toEqual(["a", "b", "c"]);
  expect(subgraph.edgeIds.toSorted()).toEqual(["ab", "bc"]);
  expect(subgraph.score).toBeGreaterThan(0);
  expect(subgraph.assessedAt).toEqual(now);
  expect(
    scoreTwoHopSubgraph(
      "missing",
      nodes,
      edges,
      "signal",
      DateTime.makeUnsafe("2024-01-01T00:00:00.000Z"),
    ).nodeIds,
  ).toEqual([]);
});
