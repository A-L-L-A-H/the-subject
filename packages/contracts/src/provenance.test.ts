import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import {
  PROVENANCE_QUERY_MAX_LIMIT,
  ProvenanceCommitQueryResult,
  ProvenanceCommitSha,
  ProvenanceLineageEntry,
  ProvenanceQueryLimit,
  ProvenanceRecordInput,
} from "./provenance.ts";

const decodeCommitSha = Schema.decodeUnknownSync(ProvenanceCommitSha);
const decodeRecordInput = Schema.decodeUnknownSync(ProvenanceRecordInput);
const decodeLineageEntry = Schema.decodeUnknownSync(ProvenanceLineageEntry);
const decodeCommitResult = Schema.decodeUnknownSync(ProvenanceCommitQueryResult);
const decodeQueryLimit = Schema.decodeUnknownSync(ProvenanceQueryLimit);

describe("provenance contracts", () => {
  it("accepts valid commit SHAs, lineage records, and commit query results", () => {
    const sha40 = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    expect(decodeCommitSha("abc1234")).toBe("abc1234");
    expect(decodeCommitSha(sha40)).toBe(sha40);

    const record = decodeRecordInput({
      lineageId: "lin-1",
      commitSha: sha40,
      threadId: "thread-1",
      turnId: "turn-1",
      sessionId: "session-1",
      actorId: "agent-1",
      provider: "codex",
      model: "gpt-5",
      toolCallIds: ["tc-1", "tc-2"],
      mcpServers: ["filesystem", "github"],
      auditSeq: 7,
      decisionSummary: "Approved scoped refactor after test run",
      diffSummary: "2 files changed, 18 insertions(+), 4 deletions(-)",
      branchName: "feat/provenance",
      createdAtIso: "2026-12-02T00:00:00.000Z",
    });
    expect(record.commitSha).toBe(sha40);
    expect(record.auditSeq).toBe(7);

    const entry = decodeLineageEntry({
      lineageId: "lin-1",
      commitSha: sha40,
      threadId: "thread-1",
      turnId: "turn-1",
      sessionId: "session-1",
      actorId: "agent-1",
      provider: null,
      model: null,
      toolCallIds: ["tc-1"],
      mcpServers: ["filesystem"],
      auditSeq: null,
      decisionSummary: null,
      diffSummary: "1 file changed",
      branchName: null,
      createdAtIso: "2026-12-02T00:00:00.000Z",
    });

    const result = decodeCommitResult({
      commitSha: sha40,
      found: true,
      entries: [entry],
      threadIds: ["thread-1"],
      sessionIds: ["session-1"],
      turnIds: ["turn-1"],
      actorIds: ["agent-1"],
      toolCallIds: ["tc-1"],
      mcpServers: ["filesystem"],
      auditSeqs: [],
      queryElapsedMs: 1.25,
    });
    expect(result.found).toBe(true);
    expect(result.entries).toHaveLength(1);
    expect(decodeQueryLimit(PROVENANCE_QUERY_MAX_LIMIT)).toBe(PROVENANCE_QUERY_MAX_LIMIT);
  });

  it("rejects malformed commit SHAs, blank IDs, invalid audit sequences, and out-of-range limits", () => {
    expect(() => decodeCommitSha("not-a-sha")).toThrow();
    expect(() => decodeCommitSha("abc12")).toThrow();
    expect(() => decodeCommitSha("   ")).toThrow();

    expect(() =>
      decodeRecordInput({
        commitSha: "abc1234",
        threadId: "   ",
        turnId: "turn-1",
        sessionId: "session-1",
        actorId: "agent-1",
      }),
    ).toThrow();

    expect(() =>
      decodeRecordInput({
        commitSha: "abc1234",
        threadId: "thread-1",
        turnId: "turn-1",
        sessionId: "session-1",
        actorId: "agent-1",
        auditSeq: 0,
      }),
    ).toThrow();

    expect(() =>
      decodeCommitResult({
        commitSha: "abc1234",
        found: false,
        entries: [],
        threadIds: [],
        sessionIds: [],
        turnIds: [],
        actorIds: [],
        toolCallIds: [],
        mcpServers: [],
        auditSeqs: [],
        queryElapsedMs: -0.1,
      }),
    ).toThrow();

    expect(() => decodeQueryLimit(0)).toThrow();
    expect(() => decodeQueryLimit(PROVENANCE_QUERY_MAX_LIMIT + 1)).toThrow();
  });
});
