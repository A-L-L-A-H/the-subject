import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

class SummarizerError extends Schema.TaggedError<SummarizerError>()("SummarizerError", {
  message: Schema.String,
}) {}

export const CiLogLocation = Schema.Struct({
  file: Schema.String,
  line: Schema.Number,
  column: Schema.optional(Schema.Number),
});
export type CiLogLocation = typeof CiLogLocation.Type;

export const CiTriageSummary = Schema.Struct({
  failingStep: Schema.NullOr(Schema.String),
  rootCause: Schema.String,
  minimalFix: Schema.String,
  rerunCmd: Schema.NullOr(Schema.String),
  locations: Schema.Array(CiLogLocation),
  compressedLog: Schema.String,
  source: Schema.Literals(["llm", "deterministic"]),
  originalLineCount: Schema.Number,
  compressedLineCount: Schema.Number,
});
export type CiTriageSummary = typeof CiTriageSummary.Type;

export interface CiTriageInput {
  readonly rawLog: string;
  readonly maxCompressedChars?: number;
  readonly stepHint?: string;
}

export interface CiTriageSummarizerInput {
  readonly compressedLog: string;
  readonly failingStep: string | null;
  readonly locations: ReadonlyArray<CiLogLocation>;
  readonly rerunCmd: string | null;
}

export interface CiTriageSummarizerOutput {
  readonly failingStep?: string | null;
  readonly rootCause: string;
  readonly minimalFix: string;
  readonly rerunCmd?: string | null;
}

export type CiTriageSummarizer = (
  input: CiTriageSummarizerInput,
) => Effect.Effect<CiTriageSummarizerOutput, Error> | Promise<CiTriageSummarizerOutput>;

const DEFAULT_MAX_COMPRESSED_CHARS = 8_000;
const MAX_LOCATIONS = 20;

// Strip ANSI CSI and OSC escape codes.
const ANSI_PATTERN = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\))/g;
const ISO_PREFIX_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s+/;

const RUNNER_NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  /^##\[(?:debug|notice|endgroup)\]/i,
  /^Run actions\/(?:checkout|setup-node|cache|upload-artifact|download-artifact)@/i,
  /^(?:Downloading|Extracting|Unpacking|Resolving|Fetching|Progress:|Packages:\s*[+-])/i,
  /^(?:npm warn|pnpm warn|WARN\s+Deprecated)/i,
  /^\s*(?:\|\s*)?Done in \d+(?:\.\d+)?m?s\s*$/i,
];

const ERROR_SIGNAL_PATTERN =
  /(?:##\[error\]|\bERROR\b|\bFAIL\b|\bFAILED\b|AssertionError|TypeError|ReferenceError|SyntaxError|error TS\d+|Cannot find module|exit code [1-9]\d*|ELIFECYCLE|✖|× )/i;

const TS_LOCATION_PATTERN = /([A-Za-z0-9_./\\-]+\.(?:tsx?|jsx?|mts|cts))\((\d+),(\d+)\)/g;
const COLON_LOCATION_PATTERN =
  /(?:^|[\s(])([A-Za-z0-9_./\\-]+\.(?:tsx?|jsx?|mts|cts|json|py|rs|go|sh)):(\d+)(?::(\d+))?/g;

const stripNoiseAndNormalizeLines = (
  rawLog: string,
): {
  readonly lines: ReadonlyArray<string>;
  readonly originalLineCount: number;
  readonly lastGroup: string | null;
  readonly lastCommand: string | null;
} => {
  const rawLines = rawLog.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
  const cleaned: Array<string> = [];
  let lastGroup: string | null = null;
  let lastCommand: string | null = null;
  let previousBlank = false;

  for (const rawLine of rawLines) {
    const noAnsi = rawLine.replace(ANSI_PATTERN, "");
    const noTimestamp = noAnsi.replace(ISO_PREFIX_PATTERN, "").trimEnd();

    const groupMatch = /^##\[group\](.+)$/i.exec(noTimestamp);
    if (groupMatch) {
      const groupName = groupMatch[1]?.trim() ?? "";
      if (groupName.length > 0 && !/^Run actions\//i.test(groupName)) {
        lastGroup = groupName;
      }
      continue;
    }

    const commandMatch = /^##\[command\](.+)$/i.exec(noTimestamp);
    if (commandMatch) {
      const cmd = commandMatch[1]?.trim() ?? "";
      if (cmd.length > 0) {
        lastCommand = cmd;
      }
      continue;
    }

    if (RUNNER_NOISE_PATTERNS.some((pattern) => pattern.test(noTimestamp))) {
      continue;
    }

    const isBlank = noTimestamp.trim().length === 0;
    if (isBlank) {
      if (previousBlank) continue;
      previousBlank = true;
      cleaned.push("");
      continue;
    }

    previousBlank = false;
    cleaned.push(noTimestamp);
  }

  return {
    lines: cleaned,
    originalLineCount: rawLines.length,
    lastGroup,
    lastCommand,
  };
};

const extractLocations = (lines: ReadonlyArray<string>): ReadonlyArray<CiLogLocation> => {
  const all: Array<CiLogLocation> = [];
  const seen = new Set<string>();

  const pushLocation = (rawFile: string, lineStr: string, colStr?: string) => {
    const file = rawFile.replaceAll("\\", "/").replace(/^\.\//, "");
    const line = Number.parseInt(lineStr, 10);
    const column = colStr !== undefined ? Number.parseInt(colStr, 10) : undefined;
    if (!Number.isFinite(line) || line <= 0) return;
    const key = `${file}:${line}:${column ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    all.push(
      column !== undefined && Number.isFinite(column) ? { file, line, column } : { file, line },
    );
  };

  for (const line of lines) {
    for (const match of line.matchAll(TS_LOCATION_PATTERN)) {
      if (match[1] && match[2]) {
        pushLocation(match[1], match[2], match[3]);
      }
    }
    for (const match of line.matchAll(COLON_LOCATION_PATTERN)) {
      if (match[1] && match[2]) {
        pushLocation(match[1], match[2], match[3]);
      }
    }
  }

  const userLocations = all.filter(
    (loc) => !loc.file.includes("node_modules/") && !loc.file.startsWith("node:"),
  );
  return (userLocations.length > 0 ? userLocations : all).slice(0, MAX_LOCATIONS);
};

const buildCompressedLog = (lines: ReadonlyArray<string>, maxChars: number): string => {
  const errorIndices: Array<number> = [];
  for (let i = 0; i < lines.length; i++) {
    if (ERROR_SIGNAL_PATTERN.test(lines[i]!)) {
      errorIndices.push(i);
    }
  }

  let selected: Array<string>;
  if (errorIndices.length > 0) {
    const keep = new Set<number>();
    for (const idx of errorIndices) {
      for (let offset = -2; offset <= 3; offset++) {
        const target = idx + offset;
        if (target >= 0 && target < lines.length) {
          keep.add(target);
        }
      }
    }
    const sorted = [...keep].sort((a, b) => a - b);
    selected = sorted.map((idx) => lines[idx]!);
  } else {
    selected = lines.slice(-60);
  }

  const joined = selected.join("\n").trim();
  if (joined.length <= maxChars) return joined;
  return joined.slice(joined.length - maxChars);
};

const inferFailingStep = (
  lines: ReadonlyArray<string>,
  stepHint: string | undefined,
  lastGroup: string | null,
): string | null => {
  if (stepHint && stepHint.trim().length > 0) return stepHint.trim();

  for (const line of lines) {
    const failMatch = /^\s*FAIL\s+([^\s]+)/.exec(line);
    if (failMatch?.[1]) return `test: ${failMatch[1]}`;
  }

  if (lines.some((line) => /error TS\d+:/i.test(line))) {
    return "typecheck";
  }

  if (lastGroup !== null) return lastGroup;

  const ghError = lines.find((line) => line.startsWith("##[error]"));
  if (ghError) return ghError.replace(/^##\[error\]/, "").trim();

  return null;
};

const inferRerunCmd = (
  lines: ReadonlyArray<string>,
  locations: ReadonlyArray<CiLogLocation>,
  lastCommand: string | null,
): string | null => {
  for (const line of lines) {
    const failMatch = /^\s*FAIL\s+([^\s]+\.(?:test|spec)\.[a-z]+)/i.exec(line);
    if (failMatch?.[1]) {
      return `vp test run ${failMatch[1]}`;
    }
  }

  const testLoc = locations.find((loc) => /\.(?:test|spec)\.[a-z]+$/i.test(loc.file));
  if (testLoc) {
    return `vp test run ${testLoc.file}`;
  }

  if (lines.some((line) => /error TS\d+:/i.test(line))) {
    return "vp run typecheck";
  }

  if (lastCommand !== null) {
    return lastCommand;
  }

  return null;
};

const inferRootCauseAndFix = (
  lines: ReadonlyArray<string>,
  locations: ReadonlyArray<CiLogLocation>,
): { readonly rootCause: string; readonly minimalFix: string } => {
  const tsError = lines.find((line) => /error TS\d+:/i.test(line));
  if (tsError) {
    const loc = locations[0];
    return {
      rootCause: tsError.trim(),
      minimalFix: loc
        ? `Fix the TypeScript error at ${loc.file}:${loc.line} and re-run typecheck.`
        : "Resolve the TypeScript type mismatch and re-run typecheck.",
    };
  }

  const assertionError = lines.find((line) =>
    /(?:AssertionError|Expected .*|Received .*|expect\()/i.test(line),
  );
  if (assertionError) {
    const loc = locations[0];
    return {
      rootCause: assertionError.trim(),
      minimalFix: loc
        ? `Inspect failing assertion at ${loc.file}:${loc.line} and align implementation or expectation.`
        : "Inspect the failing test assertion and fix the mismatch.",
    };
  }

  const missingModule = lines.find((line) => /Cannot find module|ERR_MODULE_NOT_FOUND/i.test(line));
  if (missingModule) {
    return {
      rootCause: missingModule.trim(),
      minimalFix: "Check the import specifier/path or missing package dependency.",
    };
  }

  const firstError = lines.find((line) => ERROR_SIGNAL_PATTERN.test(line));
  if (firstError) {
    const loc = locations[0];
    return {
      rootCause: firstError.replace(/^##\[error\]/, "").trim(),
      minimalFix: loc
        ? `Inspect ${loc.file}:${loc.line} and resolve the reported failure.`
        : "Inspect the error line above and apply the minimal fix.",
    };
  }

  return {
    rootCause: "CI command failed without a recognized error signature.",
    minimalFix: "Inspect the compressed log tail and reproduce the failing command locally.",
  };
};

const parseCiLogDeterministic = (input: CiTriageInput): CiTriageSummary => {
  const maxChars = Math.max(256, input.maxCompressedChars ?? DEFAULT_MAX_COMPRESSED_CHARS);
  const { lines, originalLineCount, lastGroup, lastCommand } = stripNoiseAndNormalizeLines(
    input.rawLog,
  );
  const locations = extractLocations(lines);
  const compressedLog = buildCompressedLog(lines, maxChars);
  const failingStep = inferFailingStep(lines, input.stepHint, lastGroup);
  const rerunCmd = inferRerunCmd(lines, locations, lastCommand);
  const { rootCause, minimalFix } = inferRootCauseAndFix(lines, locations);

  return {
    failingStep,
    rootCause,
    minimalFix,
    rerunCmd,
    locations,
    compressedLog,
    source: "deterministic",
    originalLineCount,
    compressedLineCount: compressedLog.length === 0 ? 0 : compressedLog.split("\n").length,
  };
};

export class CiTriageService extends Context.Service<
  CiTriageService,
  {
    readonly triage: (input: CiTriageInput) => Effect.Effect<CiTriageSummary>;
  }
>()("thesubject/pullRequest/CiTriageService") {}

const makeService = (options?: {
  readonly summarizer?: CiTriageSummarizer;
}): CiTriageService["Service"] => {
  const summarizer = options?.summarizer;

  const triage: CiTriageService["Service"]["triage"] = Effect.fn("CiTriageService.triage")(
    function* (input) {
      const deterministic = parseCiLogDeterministic(input);
      if (summarizer === undefined) {
        return deterministic;
      }

      const llmResult = yield* Effect.suspend(() => {
        const output = summarizer({
          compressedLog: deterministic.compressedLog,
          failingStep: deterministic.failingStep,
          locations: deterministic.locations,
          rerunCmd: deterministic.rerunCmd,
        });
        return Effect.isEffect(output)
          ? output.pipe(
              Effect.mapError(() => new SummarizerError({ message: "LLM summarizer failed" })),
            )
          : Effect.tryPromise({
              try: () => output,
              catch: () => new SummarizerError({ message: "LLM summarizer failed" }),
            });
      }).pipe(Effect.orElseSucceed(() => null));

      if (
        llmResult === null ||
        llmResult.rootCause.trim().length === 0 ||
        llmResult.minimalFix.trim().length === 0
      ) {
        return deterministic;
      }

      return {
        ...deterministic,
        failingStep:
          llmResult.failingStep !== undefined ? llmResult.failingStep : deterministic.failingStep,
        rootCause: llmResult.rootCause.trim(),
        minimalFix: llmResult.minimalFix.trim(),
        rerunCmd: llmResult.rerunCmd !== undefined ? llmResult.rerunCmd : deterministic.rerunCmd,
        source: "llm" as const,
      };
    },
  );

  return CiTriageService.of({ triage });
};

export const makeLayer = (options?: { readonly summarizer?: CiTriageSummarizer }) =>
  Layer.sync(CiTriageService, () => makeService(options));

export const layer = makeLayer();
