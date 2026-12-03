import { describe, expect, it } from "vite-plus/test";
import {
  applyHashlineEdits,
  computeLineHash,
  formatHashlines,
  parseHashlineRef,
  validateEditPreflight,
} from "./hashline.ts";
import { createContextKernel } from "./contextKernel.ts";
import {
  buildCiTriageDigest,
  buildPdrFailureDigest,
  createGreenAnchorLatch,
  evaluateEarlyStop,
  evaluateTierEscalation,
} from "./greenAnchor.ts";

const FIXED_NOW = 1_700_000_000_000;

describe("hashline primitives", () => {
  it("formats hashlines, verifies anchored edits, supports search-replace fallback, and validates syntax", () => {
    const source = [
      "export function add(a: number, b: number): number {",
      "  return a + b;",
      "}",
    ].join("\n");

    const formatted = formatHashlines(source);
    const lines = formatted.split("\n");
    expect(lines[0]).toMatch(/^1:[0-9a-f]{2}\|export function add/);

    const ref2 = `${2}:${computeLineHash("  return a + b;")}`;
    expect(parseHashlineRef(ref2)).toEqual({ line: 2, hash: computeLineHash("  return a + b;") });

    // Stale hash fails closed
    const badResult = applyHashlineEdits(source, [
      { kind: "replace_range", startRef: "2:00", replacement: "  return a - b;" },
    ]);
    expect(badResult.ok).toBe(false);

    // Valid anchored replace + insert_after
    const okResult = applyHashlineEdits(source, [
      { kind: "replace_range", startRef: ref2, replacement: "  const sum = a + b;\n  return sum;" },
    ]);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.content).toContain("const sum = a + b;");
      expect(validateEditPreflight(okResult.content, "ts").valid).toBe(true);
    }

    // Exact search-replace fallback rejects ambiguous match and succeeds on unique match
    const ambiguous = applyHashlineEdits("a\na", [
      { kind: "search_replace", search: "a", replace: "b" },
    ]);
    expect(ambiguous.ok).toBe(false);

    const unique = applyHashlineEdits(source, [
      { kind: "search_replace", search: "return a + b;", replace: "return (a + b);" },
    ]);
    expect(unique.ok).toBe(true);

    // Pre-flight validator catches unbalanced brackets and invalid JSON
    expect(validateEditPreflight("function x() { return [1, 2; }", "ts").valid).toBe(false);
    expect(validateEditPreflight('{"ok": true}', "json").valid).toBe(true);
    expect(validateEditPreflight('{"ok": }', "json").valid).toBe(false);
  });
});

describe("3-zone contextKernel", () => {
  it("keeps Zone 0 immutable, versions Zone 1 independently, and appends volatile tail at the end", () => {
    const kernel = createContextKernel({
      zone0: {
        system: "You are a coding agent.",
        tools: [{ name: "read", inputSchema: { type: "object" } }],
      },
      initialRepoSkeleton: "src/index.ts",
    });

    const c1 = kernel.compileRequest({ model: "claude-sonnet-4-5", temperature: 0 });
    kernel.appendTurn({ role: "user", content: "Turn 1" });
    kernel.setVolatileTail({ cwd: "/repo", gitBranch: "main", turnNumber: 1 });
    const c2 = kernel.compileRequest({ model: "claude-sonnet-4-5", temperature: 0 });

    // Zone 0 & Zone 1 hashes remain identical across turn appends and volatile tail updates
    expect(c2.zone0Hash).toBe(c1.zone0Hash);
    expect(c2.zone1Hash).toBe(c1.zone1Hash);
    expect(c2.prefixHash).toBe(c1.prefixHash);

    // Updating Zone 1 bumps version & zone1Hash without changing zone0Hash
    kernel.updateZone1("src/index.ts\nsrc/router.ts");
    const c3 = kernel.compileRequest({ model: "claude-sonnet-4-5" });
    expect(c3.zone0Hash).toBe(c1.zone0Hash);
    expect(c3.zone1Version).toBe(2);
    expect(c3.zone1Hash).not.toBe(c1.zone1Hash);

    // Last message is volatile tail, first message is frozen Zone 1
    expect(c3.request.messages[0]?.frozen).toBe(true);
    expect(c3.request.messages[c3.request.messages.length - 1]?.content).toContain(
      "<volatile_context>",
    );
  });

  it("records mid-flight swapModel gear shifts while preserving frozen Zone 0 and Zone 1 hashes", () => {
    const kernel = createContextKernel({
      zone0: {
        system: "You are a coding agent.",
        tools: [{ name: "edit", inputSchema: { type: "object" } }],
      },
      initialRepoSkeleton: "packages/llm-router/src/agent/contextKernel.ts",
      initialModel: "claude-sonnet-4-5",
    });

    const before = kernel.compileRequest({ model: "claude-sonnet-4-5" });
    kernel.appendTurn({ role: "user", content: "Fix failing test" });
    kernel.setVolatileTail({ cwd: "/repo", turnNumber: 2 });

    const shift = kernel.swapModel({
      toModel: "claude-opus-4-6",
      reason: "2 consecutive red turns",
      tierDelta: 1,
      nowMs: FIXED_NOW,
    });

    expect(shift).toEqual({
      fromModel: "claude-sonnet-4-5",
      toModel: "claude-opus-4-6",
      reason: "2 consecutive red turns",
      tierDelta: 1,
      turnNumber: 1,
      timestampMs: FIXED_NOW,
    });
    expect(kernel.getActiveModel()).toBe("claude-opus-4-6");
    expect(kernel.listGearShifts()).toHaveLength(1);

    const after = kernel.compileRequest({ model: "claude-opus-4-6" });
    expect(after.zone0Hash).toBe(before.zone0Hash);
    expect(after.zone1Hash).toBe(before.zone1Hash);
    expect(after.prefixHash).toBe(before.prefixHash);
    expect(after.request.messages[after.request.messages.length - 1]?.content).toContain(
      "active_model: claude-opus-4-6",
    );
  });
});

describe("greenAnchor latch, early-stop oracle & PDR digest", () => {
  it("latches green anchor across red turns, detects loops/early-stop, and builds bounded PDR digest", () => {
    const latch = createGreenAnchorLatch();
    latch.recordCheckResult({
      turn: 2,
      label: "typecheck+test",
      passed: true,
      summary: "12 tests green",
      filesChanged: ["src/a.ts"],
      nowMs: FIXED_NOW,
    });
    latch.recordCheckResult({
      turn: 3,
      label: "typecheck",
      passed: false,
      summary: "TS2322 error",
      nowMs: FIXED_NOW + 1000,
    });
    latch.recordCheckResult({
      turn: 4,
      label: "typecheck",
      passed: false,
      summary: "TS2322 error",
      nowMs: FIXED_NOW + 2000,
    });

    const state = latch.getState();
    expect(state.status).toBe("red");
    expect(state.consecutiveRedTurns).toBe(2);
    expect(state.lastGreenAnchor?.turn).toBe(2);
    expect(latch.shouldRollbackToGreenAnchor(2)).toBe(true);

    // Early-stop triggers on verified_complete and repeated tool loops
    const stopLoop = evaluateEarlyStop({
      turn: 4,
      maxTurns: 20,
      recentToolSignatures: ["read:a.ts", "read:a.ts", "read:a.ts"],
      recentErrors: [],
      greenAnchorState: state,
      verificationPassed: false,
    });
    expect(stopLoop.shouldStop).toBe(true);
    expect(stopLoop.reason).toBe("repeated_tool_loop");

    const greenLatch = createGreenAnchorLatch();
    const greenState = greenLatch.recordCheckResult({
      turn: 5,
      label: "verify",
      passed: true,
      nowMs: FIXED_NOW + 3000,
    });
    const stopDone = evaluateEarlyStop({
      turn: 5,
      maxTurns: 20,
      recentToolSignatures: ["test"],
      recentErrors: [],
      greenAnchorState: greenState,
      verificationPassed: true,
      pendingWorkCount: 0,
    });
    expect(stopDone.shouldStop).toBe(true);
    expect(stopDone.reason).toBe("verified_complete");

    const digest = buildPdrFailureDigest({
      checkName: "typecheck",
      command: "vp run typecheck",
      exitCode: 1,
      rawOutput:
        "src/foo.ts(12,5): error TS2322: Type 'number' is not assignable to type 'string'.\nsrc/foo.ts(12,5): error TS2322: Type 'number' is not assignable to type 'string'.",
      lastGreenAnchor: state.lastGreenAnchor,
      maxChars: 1200,
    });
    expect(digest.diagnostics).toHaveLength(1);
    expect(digest.diagnostics[0]?.code).toBe("TS2322");
    expect(digest.formatted).toContain("## Problem");
    expect(digest.formatted).toContain("## Diagnostics");
    expect(digest.formatted).toContain("## Remediation");
    expect(digest.formatted).toContain("turn 2");
  });

  it("evaluates tiered upshift after >=2 consecutive red turns up to maxEscalations and downshifts on green", () => {
    const latch = createGreenAnchorLatch();

    // 1 red turn: hold
    latch.recordCheckResult({ turn: 1, label: "test", passed: false, nowMs: FIXED_NOW });
    expect(
      latch.evaluateTierEscalation({ currentEscalations: 0, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "hold",
      tierDelta: 0,
      shouldShift: false,
    });

    // 2 red turns: +1 upshift
    latch.recordCheckResult({ turn: 2, label: "test", passed: false, nowMs: FIXED_NOW + 100 });
    expect(
      latch.evaluateTierEscalation({ currentEscalations: 0, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "upshift",
      tierDelta: 1,
      nextEscalations: 1,
      shouldShift: true,
    });

    // 3 red turns: +2 total from baseline (or +1 from currentEscalations=1), capped at maxEscalations
    latch.recordCheckResult({ turn: 3, label: "test", passed: false, nowMs: FIXED_NOW + 200 });
    expect(
      latch.evaluateTierEscalation({ currentEscalations: 0, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "upshift",
      tierDelta: 2,
      nextEscalations: 2,
      shouldShift: true,
    });
    expect(
      latch.evaluateTierEscalation({ currentEscalations: 1, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "upshift",
      tierDelta: 1,
      nextEscalations: 2,
      shouldShift: true,
    });
    expect(
      latch.evaluateTierEscalation({ currentEscalations: 2, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "hold",
      tierDelta: 0,
      nextEscalations: 2,
      shouldShift: false,
    });

    // Green turn after escalation: downshift back to baseline
    const greenState = latch.recordCheckResult({
      turn: 4,
      label: "test",
      passed: true,
      nowMs: FIXED_NOW + 300,
    });
    expect(
      evaluateTierEscalation(greenState, { currentEscalations: 2, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "downshift",
      tierDelta: -2,
      nextEscalations: 0,
      shouldShift: true,
    });
    expect(
      evaluateTierEscalation(greenState, { currentEscalations: 0, maxEscalations: 2 }),
    ).toMatchObject({
      direction: "hold",
      tierDelta: 0,
      nextEscalations: 0,
      shouldShift: false,
    });
  });

  it("builds structured CI triage digest for failed, passed, and unknown runs", () => {
    const failed = buildCiTriageDigest({
      exitCode: 1,
      rawOutput: [
        "2026-12-02T11:33:20.1234567Z ##[group]Run vp run typecheck",
        "2026-12-02T11:33:21.0000000Z \u001b[31mpackages/llm-router/src/routing/scorer.ts(42,7): error TS2322: Type 'string' is not assignable to type 'number'.\u001b[0m",
        "2026-12-02T11:33:21.0000001Z ##[error]Process completed with exit code 1.",
      ].join("\n"),
    });
    expect(failed.status).toBe("failed");
    expect(failed.failingStep).toBe("Run vp run typecheck");
    expect(failed.locations).toEqual([
      { file: "packages/llm-router/src/routing/scorer.ts", line: 42, code: "TS2322" },
    ]);
    expect(failed.rootCause).toContain("TS2322");
    expect(failed.remediationHint).toContain("TypeScript");

    const passed = buildCiTriageDigest({
      exitCode: 0,
      rawOutput: "Test Files  3 passed (3)",
    });
    expect(passed.status).toBe("passed");
    expect(passed.failingStep).toBeNull();
    expect(passed.locations).toEqual([]);

    const unknown = buildCiTriageDigest({
      rawOutput: "starting runner...",
    });
    expect(unknown.status).toBe("unknown");
  });
});
