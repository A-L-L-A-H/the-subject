import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import Migration0124 from "../persistence/Migrations/124_KnowledgeIndexFts5.ts";
import * as LocalKnowledgeIndexService from "./LocalKnowledgeIndexService.ts";
import {
  KnowledgeDocumentId,
  ProjectId,
  ProvenanceRef,
  TrimmedNonEmptyString,
} from "@thesubject/contracts";

const decodeKnowledgeDocumentId = Schema.decodeSync(KnowledgeDocumentId);
const decodeProjectId = Schema.decodeSync(ProjectId);
const decodeTrimmedNonEmptyString = Schema.decodeSync(TrimmedNonEmptyString);
const decodeProjectIdEffect = Schema.decodeEffect(ProjectId);
const decodeKnowledgeDocumentIdEffect = Schema.decodeEffect(KnowledgeDocumentId);
const decodeProvenanceRefEffect = Schema.decodeEffect(ProvenanceRef);

const sqliteLayer = NodeSqliteClient.layer({ filename: ":memory:" });
// Apply 124 idempotently until Migrations.ts registers it centrally.
const layer = LocalKnowledgeIndexService.layer.pipe(
  Layer.provideMerge(Layer.effectDiscard(Migration0124).pipe(Layer.provideMerge(sqliteLayer))),
);

// Synchronous branded-value constructors for test fixtures.
const makeDocument = (
  id: string,
  projectId: string,
  fields: {
    title: string;
    content: string;
    updatedAt?: string;
    provenance?: ProvenanceRef;
  },
) => ({
  id: decodeKnowledgeDocumentId(id),
  projectId: decodeProjectId(projectId),
  sourceRef: decodeTrimmedNonEmptyString(`docs/${id}.md`),
  title: decodeTrimmedNonEmptyString(fields.title),
  content: fields.content,
  ...(fields.updatedAt === undefined ? {} : { updatedAt: fields.updatedAt }),
  ...(fields.provenance === undefined ? {} : { provenance: fields.provenance }),
});

const makeSearchQuery = (projectId: string, text: string, limit?: number) => ({
  projectId: decodeProjectId(projectId),
  text: decodeTrimmedNonEmptyString(text),
  ...(limit === undefined ? {} : { limit }),
});

const makeProvenanceQuery = (projectId: string, documentId: string) => ({
  projectId: decodeProjectId(projectId),
  documentId: decodeKnowledgeDocumentId(documentId),
});

describe("LocalKnowledgeIndexService", () => {
  // it.layer shares one SqlClient across the block, so every test owns a distinct project.
  it.layer(layer)("FTS5 knowledge index", (it) => {
    it.effect("starts empty", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;
        const projectId = yield* decodeProjectIdEffect("project-empty");
        const stats = yield* index.stats(projectId);
        assert.strictEqual(stats.documentCount, 0);
        assert.strictEqual(stats.totalContentBytes, 0);
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-empty", "anything"))).hits,
          [],
        );
      }),
    );

    it.effect("ranks FTS5 matches across title and content", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;

        yield* index.upsertDocument(
          makeDocument("doc-fts", "project-rank", {
            title: "FTS5 knowledge index",
            content: "Ranked full text search over indexed repository knowledge.",
            updatedAt: "2026-12-02T00:00:00.000Z",
          }),
        );
        yield* index.upsertDocument(
          makeDocument("doc-other", "project-rank", {
            title: "Migration runbook",
            content: "Applying migrations touches the search index only once.",
            updatedAt: "2026-12-02T00:00:01.000Z",
          }),
        );
        yield* index.upsertDocument(
          makeDocument("doc-unrelated", "project-rank", {
            title: "Terminal theming",
            content: "Colours for the embedded terminal.",
            updatedAt: "2026-12-02T00:00:02.000Z",
          }),
        );

        const result = yield* index.search(makeSearchQuery("project-rank", "fts5 ranked"));
        assert.strictEqual(result.hits.length, 1);
        assert.strictEqual(result.hits[0]?.document.id, "doc-fts");
        assert.isTrue(result.hits[0]!.snippet.toLowerCase().includes("ranked"));
        assert.isTrue(result.hits[0]!.rank < 0);
        assert.strictEqual(result.total, 1);

        // Terms are matched whole: "indexed" is not "index", and one shared term brings both in,
        // ranked so the title match on "index" wins.
        const shared = yield* index.search(makeSearchQuery("project-rank", "index"));
        assert.deepStrictEqual(
          shared.hits.map((hit) => hit.document.id),
          ["doc-fts", "doc-other"],
        );
        assert.isTrue(shared.hits[0]!.rank < shared.hits[1]!.rank);

        const prefix = yield* index.search(makeSearchQuery("project-rank", "knowl"));
        assert.deepStrictEqual(prefix.hits, []);
      }),
    );

    it.effect("keeps FTS syntax in user text inert instead of failing the query", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;
        yield* index.upsertDocument(
          makeDocument("doc-injection", "project-inject", {
            title: "Search index",
            content: "Content with OR AND NOT NEAR and a colon: token.",
          }),
        );

        const result = yield* index.search(
          makeSearchQuery("project-inject", `"index" OR content: * ( NOT`),
        );
        assert.strictEqual(result.hits[0]?.document.id, "doc-injection");
      }),
    );

    it.effect("never returns a document belonging to another project", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;
        const sql = yield* SqlClient.SqlClient;

        yield* index.upsertDocument(
          makeDocument("doc-a", "project-iso-a", {
            title: "Shared deployment notes",
            content: "Deployment notes for project alpha only.",
          }),
        );
        yield* index.upsertDocument(
          makeDocument("doc-b", "project-iso-b", {
            title: "Shared deployment notes",
            content: "Deployment notes for project beta only.",
          }),
        );

        const alpha = yield* index.search(makeSearchQuery("project-iso-a", "deployment"));
        const beta = yield* index.search(makeSearchQuery("project-iso-b", "deployment"));
        assert.deepStrictEqual(
          alpha.hits.map((hit) => hit.document.id),
          ["doc-a"],
        );
        assert.deepStrictEqual(
          beta.hits.map((hit) => hit.document.id),
          ["doc-b"],
        );
        assert.isTrue(alpha.hits.every((hit) => hit.document.projectId === "project-iso-a"));

        const ghost = yield* index.search(makeSearchQuery("project-iso-c", "deployment"));
        assert.deepStrictEqual(ghost.hits, []);

        // The FTS table genuinely holds both rows: isolation is the query, not a missing index.
        const ftsRows = yield* sql<{ readonly total: number }>`
          SELECT COUNT(*) AS total FROM knowledge_documents_fts WHERE knowledge_documents_fts MATCH 'deployment'
        `;
        assert.strictEqual(ftsRows[0]?.total, 2);

        assert.isFalse(yield* index.removeDocument("project-iso-b", "doc-a"));
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-iso-a", "deployment"))).hits.map(
            (hit) => hit.document.id,
          ),
          ["doc-a"],
        );
        assert.isTrue(yield* index.removeDocument("project-iso-a", "doc-a"));
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-iso-a", "deployment"))).hits,
          [],
        );
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-iso-b", "deployment"))).hits.map(
            (hit) => hit.document.id,
          ),
          ["doc-b"],
        );
      }),
    );

    it.effect("refuses to move an existing document id into another project", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;
        yield* index.upsertDocument(
          makeDocument("doc-owned", "project-move-a", {
            title: "Owned",
            content: "Alpha content.",
          }),
        );
        const exit = yield* Effect.exit(
          index.upsertDocument(
            makeDocument("doc-owned", "project-move-b", {
              title: "Hijack",
              content: "Beta content.",
            }),
          ),
        );
        assert.isTrue(Exit.isFailure(exit));
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-move-a", "alpha"))).hits.map(
            (hit) => hit.document.title,
          ),
          ["Owned"],
        );
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-move-b", "beta"))).hits,
          [],
        );
      }),
    );

    it.effect("reindexes an updated document incrementally and within the latency budget", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;

        const first = yield* index.upsertDocument(
          makeDocument("doc-live", "project-live", {
            title: "Index version one",
            content: "Original wording about checkpoints.",
          }),
        );
        assert.isTrue(first.created);
        assert.isBelow(first.elapsedMs, 20);

        const second = yield* index.upsertDocument(
          makeDocument("doc-live", "project-live", {
            title: "Index version two",
            content: "Rewritten wording about provenance ledger grounding.",
          }),
        );
        assert.isFalse(second.created);
        assert.isBelow(second.elapsedMs, 20);

        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-live", "checkpoints"))).hits,
          [],
        );
        assert.deepStrictEqual(
          (yield* index.search(makeSearchQuery("project-live", "provenance"))).hits.map(
            (hit) => hit.document.id,
          ),
          ["doc-live"],
        );

        const stats = yield* index.stats(yield* decodeProjectIdEffect("project-live"));
        assert.strictEqual(stats.documentCount, 1);
        assert.isAbove(stats.totalContentBytes, 0);
        assert.strictEqual(
          (yield* index.stats(yield* decodeProjectIdEffect("project-live-other"))).documentCount,
          0,
        );
      }),
    );

    it.effect("measures incremental upserts against the 20ms budget over 300 documents", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;
        const samples: Array<number> = [];

        for (let position = 0; position < 300; position++) {
          const result = yield* index.upsertDocument(
            makeDocument(`doc-bulk-${position}`, "project-bulk", {
              title: `Bulk document ${position}`,
              content: `Body ${position} covering incremental indexing latency measurements.`,
            }),
          );
          if (position >= 50) samples.push(result.elapsedMs);
        }

        samples.sort((left, right) => left - right);
        const median = samples[Math.floor(samples.length / 2)]!;
        const p95 = samples[Math.floor(samples.length * 0.95)]!;
        assert.isBelow(median, 20, `median ${median}ms`);
        assert.isBelow(p95, 20, `p95 ${p95}ms`);

        const result = yield* index.search(makeSearchQuery("project-bulk", "incremental latency"));
        assert.strictEqual(result.hits.length, 20);
      }),
    );

    it.effect("round-trips provenance references as grounding for a hit", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;
        const provenance = yield* decodeProvenanceRefEffect({
          source: "provenance",
          threadId: "thread-1",
          turnId: "turn-1",
          commitSha: "a1b2c3d",
          sourceRef: "apps/server/src/knowledge/LocalKnowledgeIndexService.ts",
          recordedAt: "2026-12-02T00:00:00.000Z",
          lineage: {
            lineageId: "lineage-1",
            commitSha: "a1b2c3d",
            threadId: "thread-1",
            turnId: "turn-1",
            sessionId: "session-1",
            actorId: "agent-codex",
            provider: null,
            model: null,
            toolCallIds: [],
            mcpServers: [],
            auditSeq: null,
            decisionSummary: null,
            diffSummary: null,
            branchName: null,
            createdAtIso: "2026-12-02T00:00:00.000Z",
          },
        });

        yield* index.upsertDocument(
          makeDocument("doc-prov", "project-prov", {
            title: "Provenance grounded hit",
            content: "Grounding keeps the commit lineage attached to search results.",
            provenance,
          }),
        );
        yield* index.upsertDocument(
          makeDocument("doc-no-prov", "project-prov", {
            title: "Ungrounded hit",
            content: "Grounding is absent for this document.",
          }),
        );

        const result = yield* index.search(makeSearchQuery("project-prov", "grounding"));
        const grounded = result.hits.find((hit) => hit.document.id === "doc-prov");
        const ungrounded = result.hits.find((hit) => hit.document.id === "doc-no-prov");
        assert.strictEqual(grounded?.provenance?.commitSha, "a1b2c3d");
        assert.strictEqual(grounded?.provenance?.lineage?.sessionId, "session-1");
        assert.isNull(ungrounded?.provenance ?? null);

        const fetched = yield* index.getProvenance(makeProvenanceQuery("project-prov", "doc-prov"));
        assert.deepStrictEqual(fetched, provenance);
        assert.isNull(
          yield* index.getProvenance(makeProvenanceQuery("project-prov-other", "doc-prov")),
        );
      }),
    );

    it.effect("rejects blank identifiers and oversized documents", () =>
      Effect.gen(function* () {
        const index = yield* LocalKnowledgeIndexService.LocalKnowledgeIndexService;

        const validDocumentId = yield* decodeKnowledgeDocumentIdEffect("doc-blank");
        const blankProject = yield* Effect.exit(
          index.upsertDocument({
            id: validDocumentId,
            projectId: "   " as ProjectId,
            sourceRef: "docs/doc-blank.md",
            title: "Blank project",
            content: "Body",
          }),
        );
        assert.isTrue(Exit.isFailure(blankProject));

        const oversized = yield* Effect.exit(
          index.upsertDocument(
            makeDocument("doc-huge", "project-invalid", {
              title: "Huge",
              content: "x".repeat(1_048_577),
            }),
          ),
        );
        assert.isTrue(Exit.isFailure(oversized));

        const invalidLimit = yield* Effect.exit(
          index.search(makeSearchQuery("project-invalid", "valid", 0)),
        );
        assert.isTrue(Exit.isFailure(invalidLimit));
      }),
    );
  });
});
