import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/** MIT/Apache-2.0 absorption: mw-echo evidence roles + mw-nexus provenance graph primitives. */

const DateTimeSchema = Schema.DateTimeUtc;

export class EvidenceGraphError extends Schema.TaggedError<EvidenceGraphError>()(
  "EvidenceGraphError",
  {
    reason: Schema.String,
    detail: Schema.optional(Schema.String),
  },
) {
  override get message(): string {
    return this.detail ? `${this.reason}: ${this.detail}` : this.reason;
  }
}

export const EvidenceRole = Schema.Literal("primary", "supporting", "contradicting");
export type EvidenceRole = Schema.Schema.Type<typeof EvidenceRole>;

export const EvidenceNode = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  title: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.String),
  domain: Schema.optional(Schema.String),
  sourceUri: Schema.optional(Schema.String),
  independenceGroup: Schema.optional(Schema.String),
  createdAt: Schema.optional(DateTimeSchema),
});
export type EvidenceNode = Schema.Schema.Type<typeof EvidenceNode>;

export const EvidenceEdge = Schema.Struct({
  id: Schema.String,
  sourceId: Schema.String,
  targetId: Schema.String,
  relation: Schema.String,
  evidenceHash: Schema.optional(Schema.String),
  evidenceLocator: Schema.optional(Schema.String),
  role: Schema.optional(EvidenceRole),
  weight: Schema.optional(Schema.Number),
  createdAt: Schema.optional(DateTimeSchema),
});
export type EvidenceEdge = Schema.Schema.Type<typeof EvidenceEdge>;

export interface EvidenceGraphShape {
  readonly addNode: (node: EvidenceNode) => Effect.Effect<void, EvidenceGraphError>;
  readonly addEdge: (edge: EvidenceEdge) => Effect.Effect<void, EvidenceGraphError>;
  readonly nodes: Effect.Effect<ReadonlyArray<EvidenceNode>>;
  readonly edges: Effect.Effect<ReadonlyArray<EvidenceEdge>>;
}

type Self = EvidenceGraph;
type Shape = EvidenceGraphShape;

export class EvidenceGraph extends Context.Service<Self, Shape>()(
  "thesubject/knowledge/EvidenceGraph",
) {}

/** Build an EvidenceGraph service instance for `Context.make(EvidenceGraph, makeEvidenceGraph(...))`. */
export const makeEvidenceGraph = (
  initialNodes: ReadonlyArray<EvidenceNode> = [],
  initialEdges: ReadonlyArray<EvidenceEdge> = [],
): EvidenceGraphShape => {
  const nodes = new Map<string, EvidenceNode>();
  const edges = new Map<string, EvidenceEdge>();
  for (const node of initialNodes) nodes.set(node.id, node);
  for (const edge of initialEdges) edges.set(edge.id, edge);
  return {
    addNode: (node) =>
      Effect.fn("EvidenceGraph.addNode")(function* () {
        if (!node.id || !node.label) {
          return yield* Effect.fail(
            new EvidenceGraphError({
              reason: "InvalidEvidenceNode",
              detail: "id and label are required",
            }),
          );
        }
        if (nodes.has(node.id)) {
          return yield* Effect.fail(
            new EvidenceGraphError({ reason: "DuplicateNodeId", detail: node.id }),
          );
        }
        nodes.set(node.id, node);
      })(),
    addEdge: (edge) =>
      Effect.fn("EvidenceGraph.addEdge")(function* () {
        if (!nodes.has(edge.sourceId) || !nodes.has(edge.targetId)) {
          return yield* Effect.fail(
            new EvidenceGraphError({ reason: "NodeNotFound", detail: edge.id }),
          );
        }
        if (edges.has(edge.id)) {
          return yield* Effect.fail(
            new EvidenceGraphError({ reason: "DuplicateEdgeId", detail: edge.id }),
          );
        }
        edges.set(edge.id, edge);
      })(),
    nodes: Effect.sync(() => [...nodes.values()]),
    edges: Effect.sync(() => [...edges.values()]),
  };
};

const tokenize = (value: string): ReadonlyArray<string> =>
  value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);

export interface Bm25Document {
  readonly id: string;
  readonly text: string;
}

export interface Bm25Score {
  readonly id: string;
  readonly score: number;
}

/** Okapi BM25 with k1=1.2 and b=0.75, ported from mw-nexus ranking behavior. */
export const bm25Rank = (
  query: string,
  documents: ReadonlyArray<Bm25Document>,
  limit = 10,
): ReadonlyArray<Bm25Score> => {
  const queryTokens = tokenize(query);
  const tokenized = documents.map((document) => tokenize(document.text));
  const documentLengths = tokenized.map((tokens) => tokens.length);
  const averageLength =
    documentLengths.length === 0
      ? 0
      : documentLengths.reduce((sum, length) => sum + length, 0) / documentLengths.length;
  const documentFrequency = new Map<string, number>();
  for (const tokens of tokenized) {
    for (const token of new Set(tokens)) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }
  const scores = documents.map((document, index) => {
    let score = 0;
    for (const token of new Set(queryTokens)) {
      const frequency = tokenized[index]!.filter((candidate) => candidate === token).length;
      if (frequency === 0) continue;
      const df = documentFrequency.get(token) ?? 0;
      const idf = Math.log(1 + (documents.length - df + 0.5) / (df + 0.5));
      const length = documentLengths[index] ?? 0;
      const normalization = 1.2 * (1 - 0.75 + (0.75 * length) / (averageLength || 1));
      score += idf * ((frequency * 2.2) / (frequency + normalization));
    }
    return { id: document.id, score };
  });
  return scores
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

export interface ScoredSubgraph {
  readonly rootId: string;
  readonly nodeIds: ReadonlyArray<string>;
  readonly edgeIds: ReadonlyArray<string>;
  readonly score: number;
  readonly assessedAt: DateTime.DateTime;
}

/** Two-hop traversal (mw-nexus subgraph response) with BM25 relevance and edge-weight scoring. */
export const scoreTwoHopSubgraph = (
  rootId: string,
  nodes: ReadonlyArray<EvidenceNode>,
  edges: ReadonlyArray<EvidenceEdge>,
  query: string,
  now: DateTime.DateTime = DateTime.unsafeNow(),
): ScoredSubgraph => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, Array<EvidenceEdge>>();
  for (const edge of edges) {
    adjacency.set(edge.sourceId, [...(adjacency.get(edge.sourceId) ?? []), edge]);
    adjacency.set(edge.targetId, [...(adjacency.get(edge.targetId) ?? []), edge]);
  }
  const selectedNodes = new Set<string>(byId.has(rootId) ? [rootId] : []);
  const selectedEdges = new Set<string>();
  let frontier = [rootId];
  for (let hop = 0; hop < 2; hop += 1) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const edge of adjacency.get(current) ?? []) {
        selectedEdges.add(edge.id);
        const target = edge.sourceId === current ? edge.targetId : edge.sourceId;
        if (!selectedNodes.has(target)) {
          selectedNodes.add(target);
          next.push(target);
        }
      }
    }
    frontier = next;
  }
  const ranked = bm25Rank(
    query,
    [...selectedNodes].flatMap((id) => {
      const node = byId.get(id);
      if (!node) return [];
      return [{ id, text: [node.label, node.title, node.summary].filter(Boolean).join(" ") }];
    }),
    Number.MAX_SAFE_INTEGER,
  );
  const relevance = new Map(ranked.map((entry) => [entry.id, entry.score]));
  const evidenceWeight = [...selectedEdges].reduce((sum, id) => {
    const edge = edges.find((candidate) => candidate.id === id);
    return sum + (edge?.weight ?? 1);
  }, 0);
  const score =
    [...selectedNodes].reduce((sum, id) => sum + (relevance.get(id) ?? 0), 0) + evidenceWeight;
  return {
    rootId,
    nodeIds: [...selectedNodes],
    edgeIds: [...selectedEdges],
    score,
    assessedAt: now,
  };
};
