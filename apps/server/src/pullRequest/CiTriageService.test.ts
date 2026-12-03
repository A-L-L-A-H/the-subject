import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as CiTriageService from "./CiTriageService.ts";

class SummarizerError extends Schema.TaggedError<SummarizerError>()("SummarizerError", {
  message: Schema.String,
}) {}

const VITEST_FAILURE_LOG = [
  "2026-12-02T10:15:01.1234567Z ##[group]Run actions/checkout@v4",
  "2026-12-02T10:15:02.0000000Z Downloading artifacts...",
  "2026-12-02T10:15:03.0000000Z ##[endgroup]",
  "2026-12-02T10:15:04.0000000Z ##[group]Run unit tests",
  "2026-12-02T10:15:04.1000000Z ##[command]vp test run apps/server/src/git/GitHygieneGuard.test.ts",
  "2026-12-02T10:15:05.0000000Z \u001b[31mFAIL\u001b[0m apps/server/src/git/GitHygieneGuard.test.ts > blocks forbidden env secrets",
  "2026-12-02T10:15:05.0100000Z AssertionError: expected true to be false",
  "2026-12-02T10:15:05.0200000Z  ❯ apps/server/src/git/GitHygieneGuard.test.ts:42:18",
  "2026-12-02T10:15:05.0300000Z  ❯ node_modules/vitest/dist/runner.js:120:5",
  "2026-12-02T10:15:05.0400000Z ##[error]Process completed with exit code 1.",
].join("\n");

const TYPECHECK_FAILURE_LOG = [
  "2026-12-02T10:20:00.000Z ##[group]Typecheck",
  "2026-12-02T10:20:01.000Z packages/contracts/src/workflow.ts(64,12): error TS2322: Type '\"prosecutor\"' is not assignable to type 'WorkflowStepKind'.",
  "2026-12-02T10:20:01.500Z ##[error]Process completed with exit code 2.",
].join("\n");

describe("CiTriageService", () => {
  it.effect(
    "strips runner noise and extracts structured vitest failure details deterministically",
    () =>
      Effect.gen(function* () {
        const triageService = yield* CiTriageService.CiTriageService;
        const summary = yield* triageService.triage({ rawLog: VITEST_FAILURE_LOG });

        expect(summary.source).toBe("deterministic");
        expect(summary.failingStep).toBe("test: apps/server/src/git/GitHygieneGuard.test.ts");
        expect(summary.rerunCmd).toBe("vp test run apps/server/src/git/GitHygieneGuard.test.ts");
        expect(summary.rootCause).toContain("AssertionError: expected true to be false");
        expect(summary.minimalFix).toContain("apps/server/src/git/GitHygieneGuard.test.ts:42");
        expect(summary.locations).toEqual([
          { file: "apps/server/src/git/GitHygieneGuard.test.ts", line: 42, column: 18 },
        ]);
        expect(summary.compressedLog).not.toContain("\u001b[");
        expect(summary.compressedLog).not.toContain("Downloading artifacts");
        expect(summary.compressedLineCount).toBeLessThan(summary.originalLineCount);
      }).pipe(Effect.provide(CiTriageService.layer)),
  );

  it.effect("parses TypeScript compiler error locations and suggests typecheck rerun", () =>
    Effect.gen(function* () {
      const triageService = yield* CiTriageService.CiTriageService;
      const summary = yield* triageService.triage({ rawLog: TYPECHECK_FAILURE_LOG });

      expect(summary.source).toBe("deterministic");
      expect(summary.failingStep).toBe("typecheck");
      expect(summary.rerunCmd).toBe("vp run typecheck");
      expect(summary.locations).toEqual([
        { file: "packages/contracts/src/workflow.ts", line: 64, column: 12 },
      ]);
      expect(summary.rootCause).toContain("error TS2322");
    }).pipe(Effect.provide(CiTriageService.layer)),
  );

  it.effect(
    "uses pluggable LLM summarizer when provided and falls back deterministically on failure",
    () =>
      Effect.gen(function* () {
        const llmLayer = CiTriageService.makeLayer({
          summarizer: async (input) => ({
            rootCause: `LLM diagnosed failure in ${input.locations[0]?.file ?? "unknown"}`,
            minimalFix: "Update .env matcher to block .env.local.",
          }),
        });
        const llmSummary = yield* Effect.gen(function* () {
          const service = yield* CiTriageService.CiTriageService;
          return yield* service.triage({ rawLog: VITEST_FAILURE_LOG });
        }).pipe(Effect.provide(llmLayer));

        expect(llmSummary.source).toBe("llm");
        expect(llmSummary.rootCause).toBe(
          "LLM diagnosed failure in apps/server/src/git/GitHygieneGuard.test.ts",
        );
        expect(llmSummary.minimalFix).toBe("Update .env matcher to block .env.local.");
        expect(llmSummary.rerunCmd).toBe("vp test run apps/server/src/git/GitHygieneGuard.test.ts");

        const failingLayer = CiTriageService.makeLayer({
          summarizer: () =>
            Effect.fail(new SummarizerError({ message: "local router unavailable" })),
        });
        const fallbackSummary = yield* Effect.gen(function* () {
          const service = yield* CiTriageService.CiTriageService;
          return yield* service.triage({ rawLog: VITEST_FAILURE_LOG });
        }).pipe(Effect.provide(failingLayer));

        expect(fallbackSummary.source).toBe("deterministic");
        expect(fallbackSummary.rootCause).toContain("AssertionError");
      }),
  );
});
