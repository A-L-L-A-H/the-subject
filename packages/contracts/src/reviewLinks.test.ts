import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import {
  EphemeralReviewLink,
  permissionsForReviewLinkScope,
  REVIEW_LINK_DEFAULT_TTL_MS,
  REVIEW_LINK_ERROR_STATUS,
  REVIEW_LINK_MAX_TTL_MS,
  ReviewLinkAccessRequest,
  ReviewLinkError,
  ReviewLinkMintRequest,
  ReviewLinkPackRequest,
  ReviewLinkScope,
} from "./reviewLinks.ts";

const link = {
  id: "link-1",
  projectId: "project-1",
  threadRef: "thread-1",
  scope: "read-only",
  createdAt: "2026-12-02T00:00:00.000Z",
  expiresAt: "2026-12-02T00:15:00.000Z",
  createdBy: "owner",
};

const decodeScope = Schema.decodeSync(ReviewLinkScope);
const decodeUnknownScope = Schema.decodeUnknownSync(ReviewLinkScope);
const decodeUnknownLink = Schema.decodeUnknownSync(EphemeralReviewLink);
const decodeUnknownAccess = Schema.decodeUnknownSync(ReviewLinkAccessRequest);
const decodeUnknownPack = Schema.decodeUnknownSync(ReviewLinkPackRequest);

describe("review link contracts", () => {
  it("accepts the two review scopes and rejects other permissions", () => {
    expect(decodeScope("read-only")).toBe("read-only");
    expect(decodeScope("comment-only")).toBe("comment-only");
    expect(() => decodeUnknownScope("write")).toThrow();
    expect(decodeUnknownLink(link)).toEqual(link);
    expect(permissionsForReviewLinkScope("read-only")).toEqual(["review:view"]);
    expect(permissionsForReviewLinkScope("comment-only")).toEqual([
      "review:view",
      "review:comment",
    ]);
  });

  it("validates TTL and request bounds", () => {
    const decodeMint = Schema.decodeUnknownSync(ReviewLinkMintRequest);
    const request = decodeMint({
      projectId: "project-1",
      threadRef: "thread-1",
      scope: "read-only",
      createdBy: "owner",
      ttlMs: REVIEW_LINK_DEFAULT_TTL_MS,
    });
    expect(request.ttlMs).toBe(REVIEW_LINK_DEFAULT_TTL_MS);
    expect(() =>
      decodeMint({
        projectId: "project-1",
        threadRef: "thread-1",
        scope: "read-only",
        createdBy: "owner",
        ttlMs: REVIEW_LINK_MAX_TTL_MS + 1,
      }),
    ).toThrow();
    expect(() => decodeUnknownAccess({ credential: "token", action: "write" })).toThrow();
    expect(() => decodeUnknownPack({ credential: "token", pack: {} })).toThrow();
  });

  it("maps every failure to a guest-safe status", () => {
    const denied = new ReviewLinkError({ code: "scope_denied", scope: "read-only" });
    expect(denied._tag).toBe("ReviewLinkError");
    expect(denied.status).toBe(403);
    expect(denied.message).toContain("does not allow");
    expect(REVIEW_LINK_ERROR_STATUS).toEqual({
      invalid: 403,
      expired: 403,
      scope_denied: 403,
      validation: 400,
      storage: 500,
    });
  });
});
