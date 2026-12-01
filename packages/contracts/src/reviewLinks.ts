import * as Schema from "effect/Schema";

import { IsoDateTime, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const REVIEW_LINK_DEFAULT_TTL_MS = 15 * 60 * 1000;
export const REVIEW_LINK_MAX_TTL_MS = 60 * 60 * 1000;
export const REVIEW_LINK_MAX_PACK_BYTES = 1_048_576;

export const EphemeralReviewLinkId = TrimmedNonEmptyString.pipe(
  Schema.brand("EphemeralReviewLinkId"),
);
export type EphemeralReviewLinkId = typeof EphemeralReviewLinkId.Type;

export const ReviewLinkScope = Schema.Literals(["read-only", "comment-only"]);
export type ReviewLinkScope = typeof ReviewLinkScope.Type;

export const ReviewLinkPermission = Schema.Literals(["review:view", "review:comment"]);
export type ReviewLinkPermission = typeof ReviewLinkPermission.Type;

export const ReviewLinkAction = Schema.Literals(["view", "comment"]);
export type ReviewLinkAction = typeof ReviewLinkAction.Type;

/**
 * A single-purpose guest credential. It authorizes one action on one thread in one project until
 * `expiresAt`; it never grants an environment or project role.
 */
export const EphemeralReviewLink = Schema.Struct({
  id: EphemeralReviewLinkId,
  projectId: ProjectId,
  threadRef: ThreadId,
  scope: ReviewLinkScope,
  expiresAt: IsoDateTime,
  createdAt: IsoDateTime,
  createdBy: TrimmedNonEmptyString,
});
export type EphemeralReviewLink = typeof EphemeralReviewLink.Type;

/** The text a reviewer receives, with credentials removed before it leaves the server. */
export const ReviewHandoffPack = Schema.Struct({
  title: TrimmedNonEmptyString,
  content: Schema.String,
});
export type ReviewHandoffPack = typeof ReviewHandoffPack.Type;

export const ReviewLinkMintRequest = Schema.Struct({
  projectId: ProjectId,
  threadRef: ThreadId,
  scope: ReviewLinkScope,
  createdBy: TrimmedNonEmptyString,
  ttlMs: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: REVIEW_LINK_MAX_TTL_MS })),
  ),
});
export type ReviewLinkMintRequest = typeof ReviewLinkMintRequest.Type;

export const ReviewLinkMintResponse = Schema.Struct({
  link: EphemeralReviewLink,
  credential: TrimmedNonEmptyString,
});
export type ReviewLinkMintResponse = typeof ReviewLinkMintResponse.Type;

/**
 * `projectId` and `threadRef` are optional checks on the caller's intended target. A credential
 * used against any other project or thread is refused, so it cannot widen its scope.
 */
export const ReviewLinkAccessRequest = Schema.Struct({
  credential: TrimmedNonEmptyString,
  action: ReviewLinkAction,
  projectId: Schema.optionalKey(ProjectId),
  threadRef: Schema.optionalKey(ThreadId),
});
export type ReviewLinkAccessRequest = typeof ReviewLinkAccessRequest.Type;

export const ReviewLinkPackRequest = Schema.Struct({
  credential: TrimmedNonEmptyString,
  pack: ReviewHandoffPack,
});
export type ReviewLinkPackRequest = typeof ReviewLinkPackRequest.Type;

export const ReviewLinkPackResponse = Schema.Struct({
  linkId: EphemeralReviewLinkId,
  projectId: ProjectId,
  threadRef: ThreadId,
  scope: ReviewLinkScope,
  pack: ReviewHandoffPack,
});
export type ReviewLinkPackResponse = typeof ReviewLinkPackResponse.Type;

export const ReviewLinkErrorCode = Schema.Literals([
  "invalid",
  "expired",
  "scope_denied",
  "validation",
  "storage",
]);
export type ReviewLinkErrorCode = typeof ReviewLinkErrorCode.Type;

/** A stale or unscoped credential is always 403, never a project or environment permission. */
export const REVIEW_LINK_ERROR_STATUS: Record<ReviewLinkErrorCode, 400 | 403 | 500> = {
  invalid: 403,
  expired: 403,
  scope_denied: 403,
  validation: 400,
  storage: 500,
};

export const permissionsForReviewLinkScope = (
  scope: ReviewLinkScope,
): ReadonlyArray<ReviewLinkPermission> =>
  scope === "comment-only" ? ["review:view", "review:comment"] : ["review:view"];

export class ReviewLinkError extends Schema.TaggedError<ReviewLinkError>()("ReviewLinkError", {
  code: ReviewLinkErrorCode,
  scope: Schema.optionalKey(ReviewLinkScope),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    switch (this.code) {
      case "invalid":
        return "This review link is not valid.";
      case "expired":
        return "This review link has expired.";
      case "scope_denied":
        return "This review link does not allow that action.";
      case "validation":
        return "The review link request is invalid.";
      case "storage":
        return "Failed to store the review link.";
    }
  }

  get status(): 400 | 403 | 500 {
    return REVIEW_LINK_ERROR_STATUS[this.code];
  }
}

export const ReviewLinkErrorResponse = Schema.TaggedStruct("ReviewLinkError", {
  code: ReviewLinkErrorCode,
  message: Schema.String,
});
export type ReviewLinkErrorResponse = typeof ReviewLinkErrorResponse.Type;
