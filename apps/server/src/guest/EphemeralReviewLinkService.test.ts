import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import { ProjectId, ThreadId } from "@thesubject/contracts";
import Migration0125 from "../persistence/Migrations/125_EphemeralReviewLinks.ts";
import * as ReviewLinks from "./EphemeralReviewLinkService.ts";

const layerDatabase = NodeSqliteClient.layer({ filename: ":memory:" });
const layer = Layer.merge(
  ReviewLinks.layer.pipe(Layer.provide(layerDatabase)),
  Layer.merge(layerDatabase, Layer.effectDiscard(Migration0125).pipe(Layer.provide(layerDatabase))),
);

const mint = (scope: "read-only" | "comment-only", ttlMs?: number) =>
  Effect.flatMap(ReviewLinks.EphemeralReviewLinkService, (service) =>
    service.mint(
      ttlMs === undefined
        ? {
            projectId: ProjectId.make("project-a"),
            threadRef: ThreadId.make("thread-a"),
            scope,
            createdBy: "owner",
          }
        : {
            projectId: ProjectId.make("project-a"),
            threadRef: ThreadId.make("thread-a"),
            scope,
            createdBy: "owner",
            ttlMs,
          },
    ),
  );

describe("ReviewLinks.EphemeralReviewLinkService", () => {
  it.layer(layer)("scoped ephemeral review links", (it) => {
    it.effect("rejects links once their TTL has elapsed", () =>
      Effect.gen(function* () {
        const service = yield* ReviewLinks.EphemeralReviewLinkService;
        const { link, credential } = yield* mint("read-only", 1000);
        assert.strictEqual(link.scope, "read-only");
        assert.isAbove(Date.parse(link.expiresAt), Date.parse(link.createdAt));

        yield* TestClock.adjust("999 millis");
        const live = yield* service.access({ credential, action: "view" });
        assert.strictEqual(live.threadRef, "thread-a");

        yield* TestClock.adjust("2 millis");
        const failure = yield* Effect.flip(service.access({ credential, action: "view" }));
        assert.strictEqual(failure.code, "expired");
        assert.strictEqual(failure.status, 403);
      }),
    );

    it.effect("blocks comments on a read-only link and allows them on comment-only", () =>
      Effect.gen(function* () {
        const service = yield* ReviewLinks.EphemeralReviewLinkService;
        const readOnly = yield* mint("read-only");
        const denied = yield* Effect.flip(service.comment(readOnly.credential, "a review"));
        assert.strictEqual(denied.code, "scope_denied");
        assert.strictEqual(denied.scope, "read-only");
        assert.strictEqual(denied.status, 403);
        const deniedView = yield* Effect.flip(
          service.access({ credential: readOnly.credential, action: "comment" }),
        );
        assert.strictEqual(deniedView.code, "scope_denied");

        const commentOnly = yield* mint("comment-only");
        yield* service.comment(commentOnly.credential, "a review");
        const allowed = yield* service.access({
          credential: commentOnly.credential,
          action: "comment",
        });
        assert.strictEqual(allowed.scope, "comment-only");
      }),
    );

    it.effect("redacts bearer tokens, API keys, and private keys from a handoff pack", () =>
      Effect.gen(function* () {
        const service = yield* ReviewLinks.EphemeralReviewLinkService;
        const { credential } = yield* mint("read-only");
        const privateKey = [
          "-----BEGIN PRIVATE KEY-----",
          "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC",
          "-----END PRIVATE KEY-----",
        ].join("\n");
        const pack = {
          title: "Review handoff",
          content: [
            "Authorization: Bearer test_token_abcdefghijklmnopqrstuvwxyz",
            "api_key=test_key_abcdefghijklmnopqrstuvwxyz",
            "DATABASE_PASSWORD=hunter2supersecret",
            privateKey,
            "Safe summary: the parser change is ready for review.",
          ].join("\n"),
        };

        const response = yield* service.prepareHandoff({ credential, pack });
        assert.strictEqual(response.pack.title, "Review handoff");
        assert.isFalse(response.pack.content.includes("test_token_abcdefghijklmnopqrstuvwxyz"));
        assert.isFalse(response.pack.content.includes("test_key_abcdefghijklmnopqrstuvwxyz"));
        assert.isFalse(response.pack.content.includes("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC"));
        assert.isFalse(response.pack.content.toLowerCase().includes("private key-----"));
        assert.isTrue(response.pack.content.includes("Safe summary"));
        assert.strictEqual(response.pack.content.split("[redacted]").length, 5);

        const direct = ReviewLinks.scrubReviewHandoff({
          title: "Bearer secretvalue123456",
          content: "",
        });
        assert.strictEqual(direct.title, "[redacted]");
      }),
    );

    it.effect("grants only scoped review permissions, never project or environment access", () =>
      Effect.gen(function* () {
        const service = yield* ReviewLinks.EphemeralReviewLinkService;
        const { credential } = yield* mint("comment-only");
        const permissions = yield* service.permissionsFor(credential);
        assert.deepEqual(permissions, ["review:view", "review:comment"]);
        assert.isFalse(permissions.some((permission) => permission.startsWith("environment:")));
        assert.isFalse(permissions.some((permission) => permission.startsWith("project:")));

        const wrongProject = yield* Effect.flip(
          service.access({
            credential,
            action: "view",
            projectId: ProjectId.make("project-b"),
          }),
        );
        assert.strictEqual(wrongProject.code, "invalid");
        assert.strictEqual(wrongProject.status, 403);
        const wrongThread = yield* Effect.flip(
          service.access({
            credential,
            action: "view",
            threadRef: ThreadId.make("thread-b"),
          }),
        );
        assert.strictEqual(wrongThread.code, "invalid");
        assert.strictEqual(wrongThread.status, 403);
        const unknown = yield* Effect.flip(
          service.access({ credential: "unknown-credential", action: "view" }),
        );
        assert.strictEqual(unknown.code, "invalid");
      }),
    );

    it.effect("does not leak a credential into stored rows or handoff results", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const service = yield* ReviewLinks.EphemeralReviewLinkService;
        const { link, credential } = yield* mint("read-only");
        const rows = yield* sql<{ readonly credential_hash: string }>`
          SELECT credential_hash FROM ephemeral_review_links WHERE link_id = ${link.id}
        `;
        assert.lengthOf(rows, 1);
        assert.notStrictEqual(rows[0]?.credential_hash, credential);
        assert.isFalse(rows[0]?.credential_hash.includes(credential) ?? true);

        const packFailure = yield* Effect.exit(
          service.prepareHandoff({
            credential: "not-the-link",
            pack: { title: "Handoff", content: "Nothing private" },
          }),
        );
        assert.isTrue(Exit.isFailure(packFailure));
      }),
    );
  });
});
