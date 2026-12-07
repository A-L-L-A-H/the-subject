import {
  type PolicyEvaluationInput,
  type PolicyEvaluationResult,
  type PolicyRiskTier,
  RepoPolicyDocument,
} from "@thesubject/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as AuditSinkService from "./AuditSinkService.ts";
import * as ManagedPolicy from "./ManagedPolicy.ts";

const decodeRepoPolicyJson = Schema.decodeUnknownEffect(Schema.fromJsonString(RepoPolicyDocument));

const normalizeForMatch = (value: string): string => value.replace(/\\/g, "/").toLowerCase();

const CRITICAL_SHELL_PATTERNS: ReadonlyArray<RegExp> = [
  /\brm\s+-[a-z]*rf\b/i,
  /\bgit\s+push\b/i,
  /\bcurl\b.*\|\s*(sh|bash|zsh)\b/i,
  /\bmkfs\b|\bdd\s+if=/i,
];

const classifyDefaultRisk = (
  toolKind: PolicyEvaluationInput["toolKind"],
  target: string,
): PolicyRiskTier => {
  if (toolKind === "git_push") return "critical";
  if (toolKind === "shell" && CRITICAL_SHELL_PATTERNS.some((pattern) => pattern.test(target))) {
    return "critical";
  }
  if (toolKind === "shell" || toolKind === "mcp") return "high";
  if (toolKind === "fs_write") return "medium";
  return "low";
};

export class PolicyEngineV2 extends Context.Service<
  PolicyEngineV2,
  {
    readonly evaluate: (input: PolicyEvaluationInput) => Effect.Effect<PolicyEvaluationResult>;
    readonly evaluateAndAudit: (
      input: PolicyEvaluationInput,
    ) => Effect.Effect<PolicyEvaluationResult, AuditSinkService.AuditSinkError>;
  }
>()("thesubject/policy/PolicyEngineV2") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const managedPolicy = yield* ManagedPolicy.ManagedPolicy;
  const auditSink = yield* AuditSinkService.AuditSinkService;

  const auditRootNorm = normalizeForMatch(path.resolve(config.stateDir, "audit"));

  const isProtectedPathTarget = (target: string): boolean => {
    const norm = normalizeForMatch(target);
    if (norm.includes(auditRootNorm)) return true;
    if (norm.includes(".t3/userdata") || norm.includes(".subject/userdata")) return true;
    return false;
  };

  const evaluate = Effect.fn("PolicyEngineV2.evaluate")(function* (input: PolicyEvaluationInput) {
    // Protected paths never yield to repo policies or session grants.
    if (isProtectedPathTarget(input.target)) {
      return {
        decision: "deny",
        riskTier: "critical",
        matchedRule: "protected_path_guard",
        reason:
          "Access to protected external audit or live legacy userdata directories is unconditionally denied.",
      } satisfies PolicyEvaluationResult;
    }

    if (
      managedPolicy.document?.limits?.worktreeLayoutCommands === false &&
      input.toolKind === "shell"
    ) {
      return {
        decision: "deny",
        riskTier: "high",
        matchedRule: "managed_policy_hard_deny",
        reason: "Blocked by machine-wide ManagedPolicy restriction.",
      } satisfies PolicyEvaluationResult;
    }

    const repoPolicyPath =
      input.repoPolicyPath ??
      (input.workspaceRoot !== undefined
        ? path.join(input.workspaceRoot, ".thesubject", "policy.json")
        : undefined);

    const repoPolicyExists =
      repoPolicyPath !== undefined &&
      (yield* fs.exists(repoPolicyPath).pipe(Effect.orElseSucceed(() => false)));
    if (repoPolicyPath !== undefined && repoPolicyExists) {
      const parsedRepo = yield* fs
        .readFileString(repoPolicyPath)
        .pipe(Effect.flatMap(decodeRepoPolicyJson), Effect.result);
      if (Result.isFailure(parsedRepo)) {
        return {
          decision: "escalate",
          riskTier: "high",
          matchedRule: "malformed_repo_policy_fallback",
          reason:
            "Repository .thesubject/policy.json is malformed; failing safe to human approval.",
        } satisfies PolicyEvaluationResult;
      }

      const targetNorm = normalizeForMatch(input.target);
      for (const rule of parsedRepo.success.rules) {
        if (rule.toolKind !== input.toolKind) continue;
        if (targetNorm.includes(normalizeForMatch(rule.pattern))) {
          return {
            decision: rule.decision,
            riskTier: rule.riskTier ?? classifyDefaultRisk(input.toolKind, input.target),
            matchedRule: rule.id,
            reason: rule.reason ?? `Matched repository rule ${rule.id}.`,
          } satisfies PolicyEvaluationResult;
        }
      }
    }

    if (
      input.sessionGrants?.some((grant) =>
        normalizeForMatch(input.target).includes(normalizeForMatch(grant)),
      )
    ) {
      return {
        decision: "allow",
        riskTier: classifyDefaultRisk(input.toolKind, input.target),
        matchedRule: "session_grant",
        reason: "Permitted by explicit active session grant.",
      } satisfies PolicyEvaluationResult;
    }

    const defaultRisk = classifyDefaultRisk(input.toolKind, input.target);
    return {
      decision: defaultRisk === "low" ? "allow" : "escalate",
      riskTier: defaultRisk,
      matchedRule: `default_${defaultRisk}`,
      reason:
        defaultRisk === "low"
          ? "Low-risk read operation permitted by default policy."
          : `System-2 human approval required for ${defaultRisk}-risk ${input.toolKind} operation.`,
    } satisfies PolicyEvaluationResult;
  });

  const evaluateAndAudit = Effect.fn("PolicyEngineV2.evaluateAndAudit")(function* (
    input: PolicyEvaluationInput,
  ) {
    const result = yield* evaluate(input);
    yield* auditSink.append({
      actorId: input.actorId,
      threadId: input.threadId ?? null,
      toolKind: input.toolKind,
      decision: result.decision,
      riskTier: result.riskTier,
      target: input.target,
    });
    return result;
  });

  return PolicyEngineV2.of({ evaluate, evaluateAndAudit });
});

export const layer = Layer.effect(PolicyEngineV2, make);
