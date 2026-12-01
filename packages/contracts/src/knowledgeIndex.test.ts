import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  KNOWLEDGE_SEARCH_MAX_LIMIT,
  KnowledgeDocument,
  KnowledgeDocumentInput,
  KnowledgeSearchHit,
  KnowledgeSearchLimit,
  KnowledgeSearchQuery,
  KnowledgeSearchResult,
  KnowledgeUpsertResult,
  ProvenanceRef,
} from "./knowledgeIndex.ts";

const decodeDocument = Schema.decodeUnknownSync(KnowledgeDocument);
const decodeDocumentInput = Schema.decodeUnknownSync(KnowledgeDocumentInput);
const decodeSearchQuery = Schema.decodeUnknownSync(KnowledgeSearchQuery);
const decodeSearchHit = Schema.decodeUnknownSync(KnowledgeSearchHit);
const decodeSearchResult = Schema.decodeUnknownSync(KnowledgeSearchResult);
const decodeSearchLimit = Schema.decodeUnknownSync(KnowledgeSearchLimit);
const decodeProvenanceRef = Schema.decodeUnknownSync(ProvenanceRef);
const decodeUpsertResult = Schema.decodeUnknownSync(KnowledgeUpsertResult);

const document = {
  id: "doc-1",
  projectId: "project-a",
  sourceRef: "apps/server/src/knowledge/LocalKnowledgeIndexService.ts",
  title: "Local FTS5 knowledge index",
  content: "Ranked full-text search scoped to one project.",
  updatedAt: "2026-12-02T00:00:00.000Z",
} as const;

const provenance = {
  source: "provenance",
  threadId: "thread-1",
  turnId: "turn-1",
  commitSha: "a1b2c3d",
  sourceRef: "apps/server/src/knowledge/LocalKnowledgeIndexService.ts",
  recordedAt: "2026-12-02T00:00:00.000Z",
  lineage: {
    commitSha: "a1b2c3d",
    threadId: "thread-1",
    turnId: "turn-1",
    sessionId: "session-1",
    actorId: "agent-codex",
  },
} as const;

describe("knowledge index contracts", () => {
  it("round-trips documents, queries, hits, and provenance references", () => {
    const decoded = decodeDocument(document);
    expect(decoded.projectId).toBe("project-a");

    const { updatedAt: _omitted, ...withoutUpdatedAt } = document;
    const input = decodeDocumentInput({ ...withoutUpdatedAt, provenance });
    expect(input.provenance?.commitSha).toBe("a1b2c3d");

    const query = decodeSearchQuery({ projectId: "project-a", text: "fts5 ranking" });
    expect(query.limit).toBeUndefined();

    const ref = decodeProvenanceRef(provenance);
    expect(ref.threadId).toBe("thread-1");
    expect(ref.lineage?.sessionId).toBe("session-1");

    const hit = decodeSearchHit({
      document: decoded,
      rank: -1.25,
      snippet: "fts5",
      provenance: ref,
    });
    expect(hit.rank).toBeLessThan(0);

    const result = decodeSearchResult({
      projectId: "project-a",
      text: "fts5",
      hits: [hit],
      total: 1,
      queryElapsedMs: 2.5,
    });
    expect(result.hits).toHaveLength(1);
  });

  it("accepts nullable provenance and reports the incremental-indexing budget", () => {
    const ref = decodeProvenanceRef({
      source: "note",
      threadId: null,
      turnId: null,
      commitSha: null,
      sourceRef: null,
      recordedAt: null,
      lineage: null,
    });
    expect(ref.lineage).toBeNull();

    const upsert = decodeUpsertResult({
      document: decodeDocument(document),
      provenance: null,
      elapsedMs: 3.5,
      created: true,
    });
    expect(upsert.elapsedMs).toBeLessThan(20);
  });

  it("rejects blank identifiers, empty search text, and out-of-range limits", () => {
    expect(() => decodeDocument({ ...document, projectId: "   " })).toThrow();
    expect(() => decodeDocument({ ...document, title: "   " })).toThrow();
    expect(() => decodeDocument({ ...document, sourceRef: "" })).toThrow();
    expect(() => decodeSearchQuery({ projectId: "project-a", text: "   " })).toThrow();
    expect(() => decodeSearchLimit(0)).toThrow();
    expect(() => decodeSearchLimit(KNOWLEDGE_SEARCH_MAX_LIMIT + 1)).toThrow();
    expect(() => decodeProvenanceRef({ ...provenance, commitSha: "not a sha!" })).toThrow();
    expect(() =>
      decodeSearchResult({
        projectId: "project-a",
        text: "fts5",
        hits: [],
        total: 0,
        queryElapsedMs: -1,
      }),
    ).toThrow();
  });
});
