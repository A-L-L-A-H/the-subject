import {
  REVIEW_LINK_DEFAULT_TTL_MS,
  type EphemeralReviewLink,
  EphemeralReviewLinkId,
  type ReviewHandoffPack,
  type ReviewLinkAccessRequest,
  ReviewLinkAction,
  ReviewLinkError,
  ReviewLinkMintRequest,
  type ReviewLinkMintResponse,
  ReviewLinkPackRequest,
  type ReviewLinkPackResponse,
  REVIEW_LINK_MAX_PACK_BYTES,
  permissionsForReviewLinkScope,
} from "@thesubject/contracts";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "@thesubject/contracts";
// @effect-diagnostics nodeBuiltinImport:off - credential hashing uses a synchronous digest
import * as NodeCrypto from "node:crypto";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";

const CREDENTIAL_BYTES = 32;
const REDACTED = "[redacted]";

const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/giu,
  /(?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|secret|password|passwd|client[_-]?secret)\b\s*[:=]\s*["']?[^\s"',;]+/giu,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/gu,
  /\bsk-[A-Za-z0-9_-]{16,}/gu,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/gu,
  /\bAKIA[A-Z0-9]{16}/gu,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu,
  /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@\S+/giu,
];

interface ReviewLinkRow {
  readonly link_id: string;
  readonly project_id: string;
  readonly thread_ref: string;
  readonly scope: "read-only" | "comment-only";
  readonly expires_at: string;
  readonly created_at: string;
  readonly created_by: string;
}

const decodeMintRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    ...ReviewLinkMintRequest.fields,
    ttlMs: Schema.optionalKey(Schema.Number),
  }),
);
const decodeAccessRequest = Schema.decodeUnknownEffect(
  Schema.Struct({
    credential: TrimmedNonEmptyString,
    action: ReviewLinkAction,
    projectId: Schema.optionalKey(ProjectId),
    threadRef: Schema.optionalKey(ThreadId),
  }),
);
const decodePackRequest = Schema.decodeUnknownEffect(ReviewLinkPackRequest);

const validation = (cause: Schema.SchemaError) =>
  new ReviewLinkError({ code: "validation", cause });
const storage = (cause: SqlError.SqlError) => new ReviewLinkError({ code: "storage", cause });
const invalid = () => new ReviewLinkError({ code: "invalid" });
const expired = () => new ReviewLinkError({ code: "expired" });
const scopeDenied = (scope: EphemeralReviewLink["scope"]) =>
  new ReviewLinkError({ code: "scope_denied", scope });

const hashCredential = (credential: string) =>
  NodeCrypto.createHash("sha256").update(credential, "utf8").digest("hex");

/**
 * Redacts credential-bearing spans in one pass. Overlapping matches are merged so a secret whose
 * value contains another pattern cannot leave a tail behind.
 */
export const scrubReviewHandoff = (pack: ReviewHandoffPack): ReviewHandoffPack => {
  const scrub = (text: string) => {
    if (Buffer.byteLength(text, "utf8") > REVIEW_LINK_MAX_PACK_BYTES) {
      return `${REDACTED} (handoff pack exceeds size limit)`;
    }
    const spans = SECRET_PATTERNS.flatMap((pattern) =>
      Array.from(text.matchAll(pattern), (match) => [match.index, match.index + match[0].length]),
    ).sort(([a = 0], [b = 0]) => a - b);
    let result = "";
    let at = 0;
    for (const [start = 0, end = 0] of spans) {
      if (start < at) {
        at = Math.max(at, end);
        continue;
      }
      result += `${text.slice(at, start)}${REDACTED}`;
      at = end;
    }
    return result + text.slice(at);
  };
  return { title: scrub(pack.title), content: scrub(pack.content) };
};

export class EphemeralReviewLinkService extends Context.Service<
  EphemeralReviewLinkService,
  {
    /** Mints a single-purpose credential that grants no environment or project permission. */
    readonly mint: (
      input: ReviewLinkMintRequest,
    ) => Effect.Effect<ReviewLinkMintResponse, ReviewLinkError>;
    /** Validates expiry and the action's scope, returning only the scoped view metadata. */
    readonly access: (
      input: ReviewLinkAccessRequest,
    ) => Effect.Effect<
      Pick<EphemeralReviewLink, "projectId" | "threadRef" | "scope">,
      ReviewLinkError
    >;
    /** Approved comment action on a scoped thread; read-only links cannot reach it. */
    readonly comment: (credential: string, body: string) => Effect.Effect<void, ReviewLinkError>;
    /** Redacts secrets before a handoff pack is given to a guest. */
    readonly prepareHandoff: (
      input: ReviewLinkPackRequest,
    ) => Effect.Effect<ReviewLinkPackResponse, ReviewLinkError>;
    /** Permissions a link carries: never an environment or project role. */
    readonly permissionsFor: (
      credential: string,
    ) => Effect.Effect<ReadonlyArray<"review:view" | "review:comment">, ReviewLinkError>;
  }
>()("thesubject/guest/EphemeralReviewLinkService") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const findByCredential = Effect.fnUntraced(function* (credential: string) {
    const rows = yield* sql<ReviewLinkRow>`
      SELECT link_id, project_id, thread_ref, scope, expires_at, created_at, created_by
      FROM ephemeral_review_links
      WHERE credential_hash = ${hashCredential(credential)}
    `.pipe(Effect.mapError(storage));
    return rows[0] ?? null;
  });

  const requireLiveLink = Effect.fnUntraced(function* (credential: string) {
    const row = yield* findByCredential(credential);
    if (row === null) return yield* invalid();
    const now = yield* DateTime.now;
    if (DateTime.toEpochMillis(now) >= Date.parse(row.expires_at)) return yield* expired();
    return row;
  });

  const mint = Effect.fn("EphemeralReviewLinkService.mint")(function* (
    input: ReviewLinkMintRequest,
  ) {
    const request = yield* decodeMintRequest(input).pipe(Effect.mapError(validation));
    const now = yield* DateTime.now;
    const expiresAt = DateTime.toEpochMillis(now) + (request.ttlMs ?? REVIEW_LINK_DEFAULT_TTL_MS);
    const link: EphemeralReviewLink = {
      id: EphemeralReviewLinkId.make(
        NodeCrypto.randomBytes(CREDENTIAL_BYTES).toString("base64url"),
      ),
      projectId: request.projectId,
      threadRef: request.threadRef,
      scope: request.scope,
      createdAt: DateTime.formatIso(now),
      expiresAt: DateTime.formatIso(DateTime.mapEpochMillis(now, () => expiresAt)),
      createdBy: request.createdBy,
    };
    const credential = NodeCrypto.randomBytes(CREDENTIAL_BYTES).toString("base64url");
    yield* sql`
      INSERT INTO ephemeral_review_links (
        link_id, project_id, thread_ref, scope, credential_hash, expires_at, created_at, created_by
      ) VALUES (
        ${link.id}, ${link.projectId}, ${link.threadRef}, ${link.scope}, ${hashCredential(credential)},
        ${link.expiresAt}, ${link.createdAt}, ${link.createdBy}
      )
    `.pipe(Effect.mapError(storage));
    return { link, credential } satisfies ReviewLinkMintResponse;
  });

  const access = Effect.fn("EphemeralReviewLinkService.access")(function* (
    input: ReviewLinkAccessRequest,
  ) {
    const request = yield* decodeAccessRequest(input).pipe(Effect.mapError(validation));
    const row = yield* requireLiveLink(request.credential);
    if (request.projectId !== undefined && request.projectId !== row.project_id)
      return yield* invalid();
    if (request.threadRef !== undefined && request.threadRef !== row.thread_ref)
      return yield* invalid();
    if (request.action === "comment" && row.scope !== "comment-only") {
      return yield* scopeDenied(row.scope);
    }
    return {
      projectId: ProjectId.make(row.project_id),
      threadRef: ThreadId.make(row.thread_ref),
      scope: row.scope,
    };
  });

  const comment = Effect.fn("EphemeralReviewLinkService.comment")(function* (
    credential: string,
    _body: string,
  ) {
    const row = yield* requireLiveLink(credential);
    if (row.scope !== "comment-only") return yield* scopeDenied(row.scope);
  });

  const prepareHandoff = Effect.fn("EphemeralReviewLinkService.prepareHandoff")(function* (
    input: ReviewLinkPackRequest,
  ) {
    const request = yield* decodePackRequest(input).pipe(Effect.mapError(validation));
    const row = yield* requireLiveLink(request.credential);
    return {
      linkId: EphemeralReviewLinkId.make(row.link_id),
      projectId: ProjectId.make(row.project_id),
      threadRef: ThreadId.make(row.thread_ref),
      scope: row.scope,
      pack: scrubReviewHandoff(request.pack),
    } satisfies ReviewLinkPackResponse;
  });

  const permissionsFor = Effect.fn("EphemeralReviewLinkService.permissionsFor")(function* (
    credential: string,
  ) {
    const row = yield* requireLiveLink(credential);
    return permissionsForReviewLinkScope(row.scope);
  });

  return EphemeralReviewLinkService.of({
    mint,
    access,
    comment,
    prepareHandoff,
    permissionsFor,
  });
});

export const layer = Layer.effect(EphemeralReviewLinkService, make);
