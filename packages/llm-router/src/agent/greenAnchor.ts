// @effect-diagnostics globalDate:off -- Pure latch state defaults to wall-clock only when callers omit explicit nowMs.
export type AnchorStatus = "unknown" | "green" | "red";

export interface FailureDiagnostic {
  readonly file?: string | undefined;
  readonly line?: number | undefined;
  readonly code?: string | undefined;
  readonly message: string;
}

export interface GreenAnchorSnapshot {
  readonly turn: number;
  readonly label: string;
  readonly summary: string;
  readonly filesChanged: ReadonlyArray<string>;
  readonly timestampMs: number;
}

export interface GreenAnchorState {
  readonly status: AnchorStatus;
  readonly lastGreenAnchor: GreenAnchorSnapshot | null;
  readonly consecutiveRedTurns: number;
  readonly totalChecks: number;
  readonly lastCheckTurn: number | null;
  readonly lastFailureSummary: string | null;
}

export type TierShiftDirection = "upshift" | "downshift" | "hold";

export interface TierEscalationOptions {
  readonly currentEscalations?: number | undefined;
  readonly maxEscalations?: number | undefined;
  readonly redThreshold?: number | undefined;
}

export interface TierEscalationDecision {
  readonly direction: TierShiftDirection;
  readonly tierDelta: number;
  readonly nextEscalations: number;
  readonly shouldShift: boolean;
  readonly reason: string;
}

export function evaluateTierEscalation(
  state: GreenAnchorState,
  options?: TierEscalationOptions,
): TierEscalationDecision {
  const currentEscalations = Math.max(0, options?.currentEscalations ?? 0);
  const maxEscalations = Math.max(0, options?.maxEscalations ?? 2);
  const redThreshold = Math.max(1, options?.redThreshold ?? 2);

  if (state.status === "green") {
    if (currentEscalations > 0) {
      return {
        direction: "downshift",
        tierDelta: -currentEscalations,
        nextEscalations: 0,
        shouldShift: true,
        reason: "Verification returned green; downshift back to baseline tier.",
      };
    }
    return {
      direction: "hold",
      tierDelta: 0,
      nextEscalations: 0,
      shouldShift: false,
      reason: "Verification is green at baseline tier.",
    };
  }

  if (state.status === "red" && state.consecutiveRedTurns >= redThreshold) {
    const desiredLevel = Math.min(maxEscalations, state.consecutiveRedTurns - redThreshold + 1);
    if (desiredLevel > currentEscalations) {
      const tierDelta = desiredLevel - currentEscalations;
      return {
        direction: "upshift",
        tierDelta,
        nextEscalations: desiredLevel,
        shouldShift: true,
        reason: `Consecutive red turns (${state.consecutiveRedTurns}) reached threshold; upshift by +${tierDelta}.`,
      };
    }
    return {
      direction: "hold",
      tierDelta: 0,
      nextEscalations: currentEscalations,
      shouldShift: false,
      reason: `Already at maximum tier escalation (${currentEscalations}/${maxEscalations}).`,
    };
  }

  return {
    direction: "hold",
    tierDelta: 0,
    nextEscalations: currentEscalations,
    shouldShift: false,
    reason: "Escalation threshold not reached.",
  };
}

export interface GreenAnchorLatch {
  readonly recordCheckResult: (input: {
    readonly turn: number;
    readonly label: string;
    readonly passed: boolean;
    readonly summary?: string | undefined;
    readonly filesChanged?: ReadonlyArray<string> | undefined;
    readonly nowMs?: number | undefined;
  }) => GreenAnchorState;
  readonly getState: () => GreenAnchorState;
  readonly shouldRollbackToGreenAnchor: (maxRedTurns?: number) => boolean;
  readonly evaluateTierEscalation: (options?: TierEscalationOptions) => TierEscalationDecision;
  readonly reset: () => void;
}

export function createGreenAnchorLatch(): GreenAnchorLatch {
  let status: AnchorStatus = "unknown";
  let lastGreenAnchor: GreenAnchorSnapshot | null = null;
  let consecutiveRedTurns = 0;
  let totalChecks = 0;
  let lastCheckTurn: number | null = null;
  let lastFailureSummary: string | null = null;

  const getState = (): GreenAnchorState => ({
    status,
    lastGreenAnchor,
    consecutiveRedTurns,
    totalChecks,
    lastCheckTurn,
    lastFailureSummary,
  });

  return {
    recordCheckResult(input) {
      totalChecks += 1;
      lastCheckTurn = input.turn;
      if (input.passed) {
        status = "green";
        consecutiveRedTurns = 0;
        lastFailureSummary = null;
        lastGreenAnchor = {
          turn: input.turn,
          label: input.label,
          summary: input.summary ?? "all checks passed",
          filesChanged: [...(input.filesChanged ?? [])],
          timestampMs: input.nowMs ?? Date.now(),
        };
      } else {
        status = "red";
        consecutiveRedTurns += 1;
        lastFailureSummary = input.summary ?? `${input.label} failed`;
      }
      return getState();
    },
    getState,
    shouldRollbackToGreenAnchor(maxRedTurns = 3) {
      return lastGreenAnchor !== null && consecutiveRedTurns >= maxRedTurns;
    },
    evaluateTierEscalation(options) {
      return evaluateTierEscalation(getState(), options);
    },
    reset() {
      status = "unknown";
      lastGreenAnchor = null;
      consecutiveRedTurns = 0;
      totalChecks = 0;
      lastCheckTurn = null;
      lastFailureSummary = null;
    },
  };
}

export type EarlyStopReason =
  | "verified_complete"
  | "repeated_tool_loop"
  | "repeated_error_stall"
  | "max_turns_reached"
  | "continue";

export interface EarlyStopDecision {
  readonly shouldStop: boolean;
  readonly reason: EarlyStopReason;
  readonly confidence: number;
  readonly message: string;
}

export function evaluateEarlyStop(input: {
  readonly turn: number;
  readonly maxTurns: number;
  readonly recentToolSignatures: ReadonlyArray<string>;
  readonly recentErrors: ReadonlyArray<string>;
  readonly greenAnchorState: GreenAnchorState;
  readonly verificationPassed: boolean;
  readonly pendingWorkCount?: number | undefined;
}): EarlyStopDecision {
  const pendingWork = input.pendingWorkCount ?? 0;

  if (input.verificationPassed && input.greenAnchorState.status === "green" && pendingWork === 0) {
    return {
      shouldStop: true,
      reason: "verified_complete",
      confidence: 0.98,
      message:
        "Verification is green with zero pending work; stop immediately to prevent termination lag.",
    };
  }

  if (input.turn >= input.maxTurns) {
    return {
      shouldStop: true,
      reason: "max_turns_reached",
      confidence: 1,
      message: `Turn budget reached (${input.turn}/${input.maxTurns}).`,
    };
  }

  if (input.recentToolSignatures.length >= 3) {
    const tail = input.recentToolSignatures.slice(-3);
    if (tail[0] !== undefined && tail[0] === tail[1] && tail[1] === tail[2]) {
      return {
        shouldStop: true,
        reason: "repeated_tool_loop",
        confidence: 0.9,
        message: `Detected 3 consecutive identical tool calls (${tail[0]}).`,
      };
    }
  }

  if (input.recentErrors.length >= 3) {
    const tail = input.recentErrors.slice(-3);
    if (tail[0] !== undefined && tail[0] === tail[1] && tail[1] === tail[2]) {
      return {
        shouldStop: true,
        reason: "repeated_error_stall",
        confidence: 0.88,
        message: `Detected 3 consecutive identical failures (${tail[0].slice(0, 80)}).`,
      };
    }
  }

  return {
    shouldStop: false,
    reason: "continue",
    confidence: 0.8,
    message: "Continue execution.",
  };
}

export interface PdrFailureDigest {
  readonly problem: string;
  readonly diagnostics: ReadonlyArray<FailureDiagnostic>;
  readonly remediationHint: string;
  readonly anchorNote: string;
  readonly formatted: string;
}

const TS_DIAGNOSTIC_REGEX = /^(.+?)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)$/;
const COLON_DIAGNOSTIC_REGEX = /^(.+?):(\d+):(\d+)\s*[-:]\s*(?:error\s+)?([A-Z]+\d+)?[:\s]*(.+)$/;
const FAIL_LINE_REGEX = /(?:FAIL|AssertionError|Error):\s*(.+)$/;

export function buildPdrFailureDigest(input: {
  readonly checkName: string;
  readonly command?: string | undefined;
  readonly exitCode?: number | undefined;
  readonly rawOutput: string;
  readonly lastGreenAnchor?: GreenAnchorSnapshot | null | undefined;
  readonly maxChars?: number | undefined;
}): PdrFailureDigest {
  const maxChars = Math.max(400, input.maxChars ?? 2000);
  const lines = input.rawOutput.replace(/\r\n/g, "\n").split("\n");
  const diagnostics: FailureDiagnostic[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const tsMatch = TS_DIAGNOSTIC_REGEX.exec(line);
    if (tsMatch?.[1] && tsMatch[2] && tsMatch[4] && tsMatch[5]) {
      const key = `${tsMatch[1]}:${tsMatch[2]}:${tsMatch[4]}:${tsMatch[5]}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push({
          file: tsMatch[1],
          line: Number(tsMatch[2]),
          code: tsMatch[4],
          message: tsMatch[5],
        });
      }
      continue;
    }

    const colonMatch = COLON_DIAGNOSTIC_REGEX.exec(line);
    if (colonMatch?.[1] && colonMatch[2] && colonMatch[5]) {
      const key = `${colonMatch[1]}:${colonMatch[2]}:${colonMatch[4] ?? ""}:${colonMatch[5]}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push({
          file: colonMatch[1],
          line: Number(colonMatch[2]),
          ...(colonMatch[4] ? { code: colonMatch[4] } : {}),
          message: colonMatch[5],
        });
      }
      continue;
    }

    const failMatch = FAIL_LINE_REGEX.exec(line);
    if (failMatch?.[1]) {
      const key = failMatch[1];
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push({ message: failMatch[1] });
      }
    }
  }

  if (diagnostics.length === 0) {
    const fallbackLines = lines
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .slice(-5);
    if (fallbackLines.length > 0) {
      diagnostics.push({ message: fallbackLines.join(" | ").slice(0, 300) });
    }
  }

  const boundedDiagnostics = diagnostics.slice(0, 8);
  const exitSuffix = input.exitCode !== undefined ? ` (exit ${input.exitCode})` : "";
  const cmdSuffix = input.command ? ` via \`${input.command}\`` : "";
  const problem = `${input.checkName} failed${exitSuffix}${cmdSuffix} with ${diagnostics.length} diagnostic(s).`;

  const remediationHint = boundedDiagnostics.some((d) => d.code?.startsWith("TS"))
    ? "Fix the reported TypeScript type errors at the listed file/line locations and re-run typecheck."
    : "Inspect the top failing assertion/diagnostic, apply a minimal targeted fix, and re-verify before proceeding.";

  const anchorNote = input.lastGreenAnchor
    ? `Last green anchor: turn ${input.lastGreenAnchor.turn} (${input.lastGreenAnchor.label}: ${input.lastGreenAnchor.summary}).`
    : "No prior green anchor recorded.";

  const diagLines = boundedDiagnostics.map((d) => {
    const loc = d.file ? `${d.file}${d.line !== undefined ? `:${d.line}` : ""}` : "output";
    const code = d.code ? `[${d.code}] ` : "";
    return `- ${loc}: ${code}${d.message}`;
  });

  const sections = [
    `## Problem\n${problem}`,
    `## Diagnostics\n${diagLines.join("\n")}`,
    `## Remediation\n${remediationHint}`,
    `## Green Anchor\n${anchorNote}`,
  ];

  let formatted = sections.join("\n\n");
  if (formatted.length > maxChars) {
    formatted = `${formatted.slice(0, maxChars - 16)}\n... [truncated]`;
  }

  return {
    problem,
    diagnostics: boundedDiagnostics,
    remediationHint,
    anchorNote,
    formatted,
  };
}

export type CiTriageStatus = "passed" | "failed" | "unknown";

export interface CiTriageLocation {
  readonly file: string;
  readonly line?: number | undefined;
  readonly code?: string | undefined;
}

export interface CiTriageDigest {
  readonly status: CiTriageStatus;
  readonly failingStep: string | null;
  readonly locations: ReadonlyArray<CiTriageLocation>;
  readonly rootCause: string;
  readonly remediationHint: string;
}

const ANSI_ESCAPE_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const CI_TIMESTAMP_PREFIX_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s+/;
const CI_GROUP_STEP_REGEX = /^##\[group\](.+)$/;
const CI_RUN_STEP_REGEX = /^Run\s+(.+)$/;
const CI_ERROR_ANNOTATION_REGEX = /^##\[error\](.+)$/;
const STACK_LOCATION_REGEX = /(?:at\s+.+?\(|❯\s+)([^\s():]+\.[a-zA-Z0-9]+):(\d+):\d+\)?/;
const VITEST_FAIL_STEP_REGEX = /^FAIL\s+(.+)$/;

export function buildCiTriageDigest(input: {
  readonly rawOutput: string;
  readonly exitCode?: number | undefined;
  readonly stepName?: string | undefined;
  readonly maxLocations?: number | undefined;
}): CiTriageDigest {
  const maxLocations = Math.max(1, input.maxLocations ?? 8);
  const cleanedLines = input.rawOutput
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line.replace(ANSI_ESCAPE_REGEX, "").replace(CI_TIMESTAMP_PREFIX_REGEX, "").trim(),
    )
    .filter((line) => line.length > 0);

  let detectedStep: string | null = input.stepName?.trim() || null;
  const locations: CiTriageLocation[] = [];
  const seenLocations = new Set<string>();
  const errorMessages: string[] = [];

  const pushLocation = (loc: CiTriageLocation) => {
    const key = `${loc.file}:${loc.line ?? ""}:${loc.code ?? ""}`;
    if (!seenLocations.has(key) && locations.length < maxLocations) {
      seenLocations.add(key);
      locations.push(loc);
    }
  };

  for (const line of cleanedLines) {
    if (!input.stepName) {
      const groupMatch = CI_GROUP_STEP_REGEX.exec(line);
      if (groupMatch?.[1]) {
        detectedStep = groupMatch[1].trim();
        continue;
      }
      const runMatch = CI_RUN_STEP_REGEX.exec(line);
      if (runMatch?.[1] && !detectedStep) {
        detectedStep = runMatch[1].trim();
        continue;
      }
      const vitestFailMatch = VITEST_FAIL_STEP_REGEX.exec(line);
      if (vitestFailMatch?.[1]) {
        detectedStep = vitestFailMatch[1].trim();
      }
    }

    const annotationMatch = CI_ERROR_ANNOTATION_REGEX.exec(line);
    if (annotationMatch?.[1]) {
      errorMessages.push(annotationMatch[1].trim());
    }

    const tsMatch = TS_DIAGNOSTIC_REGEX.exec(line);
    if (tsMatch?.[1] && tsMatch[2] && tsMatch[4] && tsMatch[5]) {
      pushLocation({ file: tsMatch[1], line: Number(tsMatch[2]), code: tsMatch[4] });
      errorMessages.push(`${tsMatch[4]}: ${tsMatch[5]}`);
      continue;
    }

    const colonMatch = COLON_DIAGNOSTIC_REGEX.exec(line);
    if (colonMatch?.[1] && colonMatch[2] && colonMatch[5]) {
      pushLocation({
        file: colonMatch[1],
        line: Number(colonMatch[2]),
        ...(colonMatch[4] ? { code: colonMatch[4] } : {}),
      });
      errorMessages.push(colonMatch[5]);
      continue;
    }

    const stackMatch = STACK_LOCATION_REGEX.exec(line);
    if (stackMatch?.[1] && stackMatch[2]) {
      pushLocation({ file: stackMatch[1], line: Number(stackMatch[2]) });
    }

    const failMatch = FAIL_LINE_REGEX.exec(line);
    if (failMatch?.[1]) {
      errorMessages.push(failMatch[1].trim());
    }
  }

  let status: CiTriageStatus;
  if (input.exitCode === 0) {
    status = "passed";
  } else if (input.exitCode !== undefined && input.exitCode !== 0) {
    status = "failed";
  } else if (errorMessages.length > 0 || locations.length > 0) {
    status = "failed";
  } else if (cleanedLines.some((line) => /\b(?:passed|0 failed|ok)\b/i.test(line))) {
    status = "passed";
  } else {
    status = "unknown";
  }

  if (status === "passed") {
    return {
      status,
      failingStep: null,
      locations: [],
      rootCause: "All CI checks passed.",
      remediationHint: "No action required.",
    };
  }

  if (status === "unknown") {
    return {
      status,
      failingStep: detectedStep,
      locations: [],
      rootCause: "Unable to determine CI outcome from output.",
      remediationHint: "Inspect the full CI log or pass an explicit exitCode.",
    };
  }

  const rootCause = (
    errorMessages[0] ??
    cleanedLines.slice(-3).join(" | ") ??
    "CI step failed without structured diagnostics."
  ).slice(0, 240);

  const hasTsError =
    locations.some((loc) => loc.code?.startsWith("TS")) || /\bTS\d{4}\b/.test(rootCause);
  const hasTestError =
    /\b(?:AssertionError|expect\(|FAIL)\b/i.test(input.rawOutput) ||
    /\b(?:test|spec)\.(?:ts|tsx|js|jsx)\b/.test(locations[0]?.file ?? "");
  const hasLintError = /\b(?:oxlint|eslint|prettier|lint)\b/i.test(
    `${detectedStep ?? ""} ${rootCause}`,
  );

  let remediationHint: string;
  if (hasTsError) {
    remediationHint =
      "Fix the reported TypeScript type error(s) at the listed location(s) and re-run typecheck.";
  } else if (hasTestError) {
    remediationHint =
      "Inspect the failing test assertion at the listed location(s), fix the underlying behavior, and re-run the targeted test.";
  } else if (hasLintError) {
    remediationHint = "Fix the reported lint/format violation(s) and re-run check:changed.";
  } else {
    remediationHint =
      "Inspect the root cause in the failing step, apply a minimal fix, and re-run the failing command.";
  }

  return {
    status,
    failingStep: detectedStep,
    locations,
    rootCause,
    remediationHint,
  };
}
