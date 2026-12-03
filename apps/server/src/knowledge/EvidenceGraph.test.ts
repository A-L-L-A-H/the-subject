import { expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  EvidenceGraph,
  EvidenceGraphError,
  bm25Rank,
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

it.effect("rejects duplicate nodes and dangling edges", () =>
  Effect.gen(function* () {
    const graph = EvidenceGraph.of();
    yield* graph.addNode(nodes[0]!);
    const duplicate = yield* graph.addNode(nodes[0]!).pipe(Effect.flip);
    expect(duplicate).toBeInstanceOf(EvidenceGraphError);
    expect(duplicate._tag).toBe("EvidenceGraphError");
    const dangling = yield* graph.addEdge(edges[0]!).pipe(Effect.flip);
    expect(dangling.reason).toBe("NodeNotFound");
    yield* graph.addNode(nodes[1]!);
    yield* graph.addEdge(edges[0]!);
    expect((yield* graph.edges).map((edge) => edge.id)).toEqual(["ab"]);
  }),
);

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
  expect(scoreTwoHopSubgraph("missing", nodes, edges, "signal").nodeIds).toEqual([]);
});
