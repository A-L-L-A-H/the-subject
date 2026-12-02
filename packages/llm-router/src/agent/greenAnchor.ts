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
