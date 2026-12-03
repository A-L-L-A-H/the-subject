import { IsoDateTime, TrimmedNonEmptyString } from "@thesubject/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";

import * as SwarmViolationStore from "../swarm/SwarmViolationStore.ts";

export const HygieneViolationCategory = Schema.Literals([
  "path_traversal",
  "secret_env",
  "private_key",
  "binary_artifact",
  "local_orchestration_state",
  "outside_owner_files",
]);
export type HygieneViolationCategory = typeof HygieneViolationCategory.Type;

export const HygieneViolation = Schema.Struct({
  path: Schema.String,
  normalizedPath: Schema.String,
  category: HygieneViolationCategory,
  reason: Schema.String,
});
export type HygieneViolation = typeof HygieneViolation.Type;

export const HygieneAuditResult = Schema.Struct({
  ok: Schema.Boolean,
  checkedCount: Schema.Number,
  violations: Schema.Array(HygieneViolation),
});
export type HygieneAuditResult = typeof HygieneAuditResult.Type;

export interface GitHygieneAuditInput {
  readonly paths: ReadonlyArray<string>;
  readonly ownerFiles?: ReadonlyArray<string>;
  readonly workerId?: string;
  readonly guardRunId?: string;
  readonly swarmSessionId?: string;
  readonly wave?: string;
  readonly detectedAt?: string;
}

export class GitHygieneViolationError extends Schema.TaggedError<GitHygieneViolationError>()(
  "GitHygieneViolationError",
  {
    violationCount: Schema.Number,
    categories: Schema.Array(HygieneViolationCategory),
    violations: Schema.Array(HygieneViolation),
  },
) {
  override get message(): string {
    return `Git hygiene guard rejected ${this.violationCount} violation(s) (${this.categories.join(", ")}).`;
  }
}

const ALLOWED_ENV_BASENAMES = new Set([".env.example", ".env.sample"]);
const FORBIDDEN_KEY_BASENAMES = new Set(["id_ed25519", "id_rsa"]);

const normalizeRepoPath = (
  rawPath: string,
): { readonly normalized: string; readonly escapedRoot: boolean } => {
  const trimmed = rawPath.trim().replaceAll("\\", "/");
  if (trimmed.length === 0) {
    return { normalized: "", escapedRoot: true };
  }
  if (trimmed.startsWith("/") || /^[a-zA-Z]:\//.test(trimmed)) {
    return { normalized: trimmed, escapedRoot: true };
  }

  const stack: Array<string> = [];
  for (const segment of trimmed.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (stack.length === 0) {
        return { normalized: trimmed, escapedRoot: true };
      }
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  if (stack.length === 0) {
    return { normalized: ".", escapedRoot: true };
  }
  return { normalized: stack.join("/"), escapedRoot: false };
};

const compileOwnerPattern = (pattern: string): RegExp => {
  const normalizedPattern = pattern.trim().replaceAll("\\", "/").replace(/^\.\//, "");
  let regexSource = "^";
  for (let i = 0; i < normalizedPattern.length; i++) {
    const ch = normalizedPattern[i]!;
    if (ch === "*") {
      if (normalizedPattern[i + 1] === "*") {
        if (normalizedPattern[i + 2] === "/") {
          regexSource += "(?:.*/)?";
          i += 2;
        } else {
          regexSource += ".*";
          i += 1;
        }
      } else {
        regexSource += "[^/]*";
      }
    } else if (ch === "?") {
      regexSource += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(ch)) {
      regexSource += `\\${ch}`;
    } else {
      regexSource += ch;
    }
  }
  regexSource += "$";
  return new RegExp(regexSource);
};

const checkForbiddenPath = (rawPath: string, normalizedPath: string): HygieneViolation | null => {
  const segments = normalizedPath.split("/");
  const lowerSegments = segments.map((segment) => segment.toLowerCase());
  const lowerBase = lowerSegments[lowerSegments.length - 1] ?? "";

  if (
    (lowerBase === ".env" || lowerBase.startsWith(".env.")) &&
    !ALLOWED_ENV_BASENAMES.has(lowerBase)
  ) {
    return {
      path: rawPath,
      normalizedPath,
      category: "secret_env",
      reason:
        "Environment secret files (.env*) must not be committed; only .env.example and .env.sample are allowed.",
    };
  }

  if (
    lowerBase.endsWith(".pem") ||
    lowerBase.endsWith(".key") ||
    FORBIDDEN_KEY_BASENAMES.has(lowerBase)
  ) {
    return {
      path: rawPath,
      normalizedPath,
      category: "private_key",
      reason:
        "Private keys and certificate files (*.pem, *.key, id_ed25519, id_rsa) must not be committed.",
    };
  }

  if (
    lowerSegments.slice(0, -1).includes(".bin") ||
    lowerBase === ".bin" ||
    lowerBase.endsWith(".exe") ||
    lowerBase.endsWith(".dll")
  ) {
    return {
      path: rawPath,
      normalizedPath,
      category: "binary_artifact",
      reason: "Binary artifacts (.bin/, *.exe, *.dll) must not be committed.",
    };
  }

  for (let i = 0; i < lowerSegments.length - 1; i++) {
    if (lowerSegments[i] === ".plan" && lowerSegments[i + 1] === ".brain") {
      return {
        path: rawPath,
        normalizedPath,
        category: "local_orchestration_state",
        reason: "Local TaskOS brain state (.plan/.brain/) must not be committed.",
      };
    }
  }

  if (lowerBase === ".leases.local.json") {
    return {
      path: rawPath,
      normalizedPath,
      category: "local_orchestration_state",
      reason: "Local lease state (.leases.local.json) must not be committed.",
    };
  }

  return null;
};

export const auditCandidatePaths = (input: GitHygieneAuditInput): HygieneAuditResult => {
  const ownerMatchers =
    input.ownerFiles !== undefined ? input.ownerFiles.map(compileOwnerPattern) : null;
  const violations: Array<HygieneViolation> = [];

  for (const rawPath of input.paths) {
    const { normalized, escapedRoot } = normalizeRepoPath(rawPath);
    if (escapedRoot) {
      violations.push({
        path: rawPath,
        normalizedPath: normalized,
        category: "path_traversal",
        reason: "Candidate path must stay relative within the repository root.",
      });
      continue;
    }

    const forbidden = checkForbiddenPath(rawPath, normalized);
    if (forbidden !== null) {
      violations.push(forbidden);
    }

    if (ownerMatchers !== null && !ownerMatchers.some((matcher) => matcher.test(normalized))) {
      violations.push({
        path: rawPath,
        normalizedPath: normalized,
        category: "outside_owner_files",
        reason: "Candidate path is outside the allowed ownerFiles write-ownership scope.",
      });
    }
  }

  return {
    ok: violations.length === 0,
    checkedCount: input.paths.length,
    violations,
  };
};

export class GitHygieneGuard extends Context.Service<
  GitHygieneGuard,
  {
    readonly audit: (input: GitHygieneAuditInput) => Effect.Effect<HygieneAuditResult>;
    readonly assertClean: (
      input: GitHygieneAuditInput,
    ) => Effect.Effect<HygieneAuditResult, GitHygieneViolationError>;
  }
>()("thesubject/git/GitHygieneGuard") {}

const recordScopeViolations = Effect.fnUntraced(function* (
  input: GitHygieneAuditInput,
  result: HygieneAuditResult,
) {
  const rawWorkerId = input.workerId?.trim();
  if (!rawWorkerId) return;

  const scopeViolations = result.violations.filter(
    (violation) => violation.category === "outside_owner_files",
  );
  if (scopeViolations.length === 0) return;

  const maybeStore = yield* Effect.serviceOption(SwarmViolationStore.SwarmViolationStore);
  if (Option.isNone(maybeStore)) return;

  const workerId = TrimmedNonEmptyString.make(rawWorkerId);
  const now = yield* DateTime.now;
  const explicitGuardRunId = input.guardRunId?.trim();
  const guardRunIdValue = explicitGuardRunId
    ? explicitGuardRunId
    : Option.match(yield* Effect.serviceOption(SecureRandom.SecureRandom), {
        onSome: (random) => random.uuidV4(),
        onNone: () =>
          Effect.map(
            Random.nextIntBetween(0, 0x7fffffff),
            (entropy) => `${DateTime.toEpochMillis(now)}-${entropy.toString(36)}`,
          ),
      });
  const guardRunId = TrimmedNonEmptyString.make(
    typeof guardRunIdValue === "string" ? guardRunIdValue : yield* guardRunIdValue,
  );
  const detectedAt = IsoDateTime.make(input.detectedAt ?? DateTime.formatIso(now));
  const swarmSessionId = input.swarmSessionId?.trim();
  const wave = input.wave?.trim();
  const ownerFiles = [...(input.ownerFiles ?? [])];

  yield* Effect.forEach(
    scopeViolations,
    (violation) =>
      maybeStore.value.upsert({
        workerId,
        filePath: TrimmedNonEmptyString.make(violation.normalizedPath || violation.path),
        ownerFiles,
        violationType: "outside_owner_files",
        detectedAt,
        guardRunId,
        ...(swarmSessionId ? { swarmSessionId: TrimmedNonEmptyString.make(swarmSessionId) } : {}),
        ...(wave ? { wave } : {}),
      }),
    { discard: true },
  ).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("Failed to persist swarm scope violation from GitHygieneGuard", cause),
    ),
  );
});

const audit: GitHygieneGuard["Service"]["audit"] = Effect.fn("GitHygieneGuard.audit")(
  function* (input) {
    const result = auditCandidatePaths(input);
    yield* recordScopeViolations(input, result);
    return result;
  },
);

const assertClean: GitHygieneGuard["Service"]["assertClean"] = Effect.fn(
  "GitHygieneGuard.assertClean",
)(function* (input) {
  const result = auditCandidatePaths(input);
  yield* recordScopeViolations(input, result);
  if (!result.ok) {
    const categories = [...new Set(result.violations.map((violation) => violation.category))];
    return yield* new GitHygieneViolationError({
      violationCount: result.violations.length,
      categories,
      violations: result.violations,
    });
  }
  return result;
});

export const layer = Layer.succeed(GitHygieneGuard, GitHygieneGuard.of({ audit, assertClean }));
