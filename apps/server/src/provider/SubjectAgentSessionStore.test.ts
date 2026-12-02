import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import Migration127 from "../persistence/Migrations/127_BuiltInAgentSessions.ts";
import * as SubjectAgentSessionStore from "./SubjectAgentSessionStore.ts";

const makeTestLayer = () => {
  const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });
  const migrated = Layer.effectDiscard(Migration127).pipe(Layer.provideMerge(sqlite));
  return SubjectAgentSessionStore.layer.pipe(Layer.provideMerge(migrated));
};

it.effect(
  "appends durably, queries via index, rolls back atomically, forks in O(1), and compacts",
  () =>
    Effect.gen(function* () {
      const store = yield* SubjectAgentSessionStore.SubjectAgentSessionStore;
      const sql = yield* SqlClient.SqlClient;

      yield* store.ensureThread({
        providerThreadId: "pt-root",
        appThreadId: "thread-1",
        providerInstanceId: "subjectAgent",
        cwd: "/repo",
        modelId: "auto/coding",
      });

      yield* store.appendMessages({
        providerThreadId: "pt-root",
        turnOrdinal: 1,
        messages: [
          {
            role: "user",
            contentJson: JSON.stringify({ role: "user", content: "hi" }),
            tokenEstimate: 10,
          },
          {
            role: "assistant",
            contentJson: JSON.stringify({ role: "assistant", content: "hello" }),
            tokenEstimate: 12,
          },
        ],
      });
      yield* store.appendMessages({
        providerThreadId: "pt-root",
        turnOrdinal: 2,
        messages: [
          {
            role: "user",
            contentJson: JSON.stringify({ role: "user", content: "step 2" }),
            tokenEstimate: 15,
          },
          {
            role: "assistant",
            contentJson: JSON.stringify({ role: "assistant", content: "done 2" }),
            tokenEstimate: 20,
          },
        ],
      });
      yield* store.appendMessages({
        providerThreadId: "pt-root",
        turnOrdinal: 3,
        messages: [
          {
            role: "user",
            contentJson: JSON.stringify({ role: "user", content: "step 3" }),
            tokenEstimate: 18,
          },
        ],
      });

      const indexes = yield* sql<{ readonly name: string }>`
      SELECT name FROM sqlite_master
      WHERE type = 'index' AND tbl_name = 'subject_agent_messages' AND sql IS NOT NULL
    `;
      assert.include(
        indexes.map((row) => row.name),
        "idx_subject_agent_messages_thread_turn_seq",
      );

      const forked = yield* store.forkThread({
        sourceProviderThreadId: "pt-root",
        targetProviderThreadId: "pt-fork",
        targetAppThreadId: "thread-2",
        upToTurnOrdinal: 2,
      });
      assert.strictEqual(forked.forkedFromThreadId, "pt-root");
      assert.strictEqual(forked.forkedUpToTurnOrdinal, 2);

      // O(1) fork must not duplicate message rows for the child.
      const childRowCount = yield* sql<{ readonly count: number }>`
      SELECT COUNT(*) AS count FROM subject_agent_messages WHERE provider_thread_id = 'pt-fork'
    `;
      assert.strictEqual(childRowCount[0]?.count, 0);

      yield* store.appendMessages({
        providerThreadId: "pt-fork",
        turnOrdinal: 3,
        messages: [
          {
            role: "user",
            contentJson: JSON.stringify({ role: "user", content: "fork branch 3" }),
            tokenEstimate: 14,
          },
        ],
      });

      const forkRead = yield* store.readMessages({ providerThreadId: "pt-fork" });
      assert.strictEqual(forkRead.messages.length, 5);
      assert.strictEqual(JSON.parse(forkRead.messages[4]!.contentJson).content, "fork branch 3");

      // Rolling back parent to turn 1 must preserve pt-fork's inherited turn 2 while deleting parent turns > 1.
      yield* store.rollbackToTurnOrdinal({ providerThreadId: "pt-root", targetTurnOrdinal: 1 });
      const rootAfterRollback = yield* store.readMessages({ providerThreadId: "pt-root" });
      assert.strictEqual(rootAfterRollback.messages.length, 2);
      assert.isTrue(rootAfterRollback.messages.every((message) => message.turnOrdinal <= 1));

      const forkAfterParentRollback = yield* store.readMessages({ providerThreadId: "pt-fork" });
      assert.strictEqual(forkAfterParentRollback.messages.length, 5);

      // Compacting pt-fork through turn 2 hides turns <= 2 behind compactedSummary unless includeCompacted is set.
      yield* store.markCompacted({
        providerThreadId: "pt-fork",
        upToTurnOrdinal: 2,
        summary: "Turns 1-2 summary",
      });
      const compactedRead = yield* store.readMessages({ providerThreadId: "pt-fork" });
      assert.strictEqual(compactedRead.compactedSummary, "Turns 1-2 summary");
      assert.strictEqual(compactedRead.compactedUpToTurnOrdinal, 2);
      assert.strictEqual(compactedRead.messages.length, 1);
      assert.strictEqual(compactedRead.messages[0]?.turnOrdinal, 3);

      const fullRead = yield* store.readMessages({
        providerThreadId: "pt-fork",
        includeCompacted: true,
      });
      assert.isNull(fullRead.compactedSummary);
      assert.strictEqual(fullRead.messages.length, 5);

      // Rolling back pt-fork to turn 1 clears compaction above turn 1 and clamps fork ceiling.
      yield* store.rollbackToTurnOrdinal({ providerThreadId: "pt-fork", targetTurnOrdinal: 1 });
      const forkAfterSelfRollback = yield* store.readMessages({ providerThreadId: "pt-fork" });
      assert.isNull(forkAfterSelfRollback.compactedSummary);
      assert.strictEqual(forkAfterSelfRollback.messages.length, 2);
    }).pipe(Effect.provide(makeTestLayer())),
);
