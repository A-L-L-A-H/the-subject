import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { ProsecutorReviewVerdict } from "./review.ts";
import { WorkflowRunsSubscribeInput, WorkflowRunsUpdate, WorkflowStep } from "./workflow.ts";

const decodeUpdate = Schema.decodeUnknownSync(WorkflowRunsUpdate);
const encodeInput = Schema.encodeSync(WorkflowRunsSubscribeInput);
const decodeWorkflowStep = Schema.decodeUnknownSync(WorkflowStep);
const decodeProsecutorVerdict = Schema.decodeUnknownSync(ProsecutorReviewVerdict);
// The input of a server from before `changes`.
const decodeOlderInput = Schema.decodeUnknownSync(Schema.Struct({}));

describe("workflows.subscribe across versions", () => {
  it("reads a whole list from a server that does not send changes", () => {
    const list = { workflows: [], runs: [], questions: [] };
    expect(decodeUpdate(list)).toEqual(list);
  });

  it("asks for changes in a way an older server ignores", () => {
    expect(() => decodeOlderInput(encodeInput({ changes: true }))).not.toThrow();
  });
});

describe("prosecutor_review workflow step and verdict contracts", () => {
  it("decodes a prosecutor_review WorkflowStep with optional review config", () => {
    const step = decodeWorkflowStep({
      name: "adversarial-audit",
      kind: "prosecutor_review",
      status: "completed",
      attempts: 1,
      detail: null,
      threadId: "thread-1",
      environmentId: null,
      result: { verdict: "UNBROKEN" },
      said: null,
      crossFamilyAudit: true,
      maxRounds: 2,
      focus: "auth and hygiene",
      startedAt: "2026-12-02T10:00:00.000Z",
      endedAt: "2026-12-02T10:01:00.000Z",
    });

    expect(step.kind).toBe("prosecutor_review");
    expect(step.crossFamilyAudit).toBe(true);
    expect(step.maxRounds).toBe(2);
    expect(step.focus).toBe("auth and hygiene");
  });

  it("remains backward compatible with existing workflow step kinds without prosecutor fields", () => {
    const step = decodeWorkflowStep({
      name: "run-tests",
      kind: "step",
      status: "completed",
      attempts: 1,
      detail: null,
      threadId: null,
      environmentId: null,
      result: null,
      said: null,
      startedAt: "2026-12-02T10:00:00.000Z",
      endedAt: "2026-12-02T10:00:05.000Z",
    });

    expect(step.crossFamilyAudit).toBeUndefined();
    expect(step.maxRounds).toBeUndefined();
    expect(step.focus).toBeUndefined();
  });

  it("decodes UNBROKEN and REJECT ProsecutorReviewVerdict payloads", () => {
    const unbroken = decodeProsecutorVerdict({
      verdict: "UNBROKEN",
      attackVectors: ["path traversal", "timeout abort", "schema compat"],
      blockers: [],
    });
    expect(unbroken.verdict).toBe("UNBROKEN");
    expect(unbroken.blockers).toHaveLength(0);

    const rejected = decodeProsecutorVerdict({
      verdict: "REJECT",
      attackVectors: ["env leak"],
      blockers: [
        {
          file: "apps/server/src/git/GitHygieneGuard.ts",
          line: 42,
          severity: "critical",
          scenario: ".env.local bypassed suffix check",
          fix: "Match /.env(\\..+)?$/ excluding .env.example and .env.sample",
        },
      ],
    });
    expect(rejected.verdict).toBe("REJECT");
    expect(rejected.blockers[0]?.line).toBe(42);

    expect(() =>
      decodeProsecutorVerdict({
        verdict: "MAYBE",
        attackVectors: [],
        blockers: [],
      }),
    ).toThrow();
  });
});
