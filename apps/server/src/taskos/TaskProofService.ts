/**
 * TaskProofService - 14-step proof verification envelope with SHA-256 Merkle chain.
 *
 * Uses Effect-native `Context.Service` + `Layer.effect`, `Effect.fn`, `DateTime`,
 * and WebCrypto (via effect `Digest`) for SHA-256 hashing.
 */
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

export const PROOF_STEP_IDS = [
  "step_01_spec_alignment",
  "step_02_contracts_valid",
  "step_03_types_compile",
  "step_04_unit_tests_pass",
  "step_05_integration_tests_pass",
  "step_06_lint_clean",
  "step_07_security_scan_pass",
  "step_08_performance_baseline",
  "step_09_docs_updated",
  "step_10_migration_valid",
  "step_11_rollback_tested",
  "step_12_canary_deployed",
  "step_13_smoke_tests_pass",
  "step_14_signoff_recorded",
] as const;

export type ProofStepId = (typeof PROOF_STEP_IDS)[number];
export type StepResult = "pass" | "fail" | "skip" | "pending";

export class TaskProofError extends Schema.TaggedError<
  TaskProofError,
  { readonly brand: unique symbol }
>()("TaskProofError", {
  operation: Schema.String,
  reason: Schema.String,
  proofId: Schema.optional(Schema.String),
  stepId: Schema.optional(Schema.String),
}) {}

export interface ProofStepInput {
  readonly stepId: ProofStepId;
  readonly result: StepResult;
  readonly evidence?: unknown;
  readonly error?: string;
}

export interface ProofEnvelopeInput {
  readonly proofId: string;
  readonly taskId: string;
  readonly waveId: "W1" | "W2" | "W3";
  readonly steps: ReadonlyArray<ProofStepInput>;
  readonly verifierAgentId?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ProofEnvelope {
  readonly proofId: string;
  readonly taskId: string;
  readonly waveId: string;
  readonly overallResult: "pass" | "fail" | "in_progress";
  readonly startedAt: string;
  readonly completedAt: string | undefined;
  readonly verifierAgentId: string | undefined;
  readonly chain: ReadonlyArray<MerkleStep>;
  readonly merkleRoot: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface MerkleStep {
  readonly ordinal: number;
  readonly stepId: ProofStepId;
  readonly result: StepResult;
  readonly leafHash: string;
  readonly cumulativeHash: string;
}

export interface VerifiedProof {
  readonly envelope: ProofEnvelope;
  readonly valid: boolean;
  readonly errors: ReadonlyArray<string>;
}

export interface TaskProofServiceShape {
  /** Hash a single proof step into a deterministic 64-char SHA-256 leaf. */
  readonly hashStep: (
    step: ProofStepInput,
    ordinal: number,
  ) => Effect.Effect<string, TaskProofError>;
  /** Build the 14 SHA-256 Merkle chain and return its root. */
  readonly buildChain: (
    steps: ReadonlyArray<ProofStepInput>,
  ) => Effect.Effect<ReadonlyArray<MerkleStep>, TaskProofError>;
  /** Validate and normalize a 14-step verification envelope. */
  readonly verify: (input: ProofEnvelopeInput) => Effect.Effect<VerifiedProof, TaskProofError>;
}

export class TaskProofService extends Context.Service<TaskProofService, TaskProofServiceShape>()(
  "thesubject/taskos/TaskProofService",
) {}

export const proofStepKey = (proofId: string, ordinal: number): string =>
  `thesubject/taskos/proof/${encodeURIComponent(proofId)}/step/${ordinal}`;

const sha256 = Effect.fn("TaskProofService.sha256")(function* (value: string) {
  const digest = yield* Digest.Digest;
  const bytes = yield* digest.digest(Digest.sha256, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
});

const fail = (operation: string, reason: string, id?: string, stepId?: string) =>
  new TaskProofError({
    operation,
    reason,
    proofId: id,
    stepId,
  });

const isStepId = (value: string): value is ProofStepId =>
  (PROOF_STEP_IDS as ReadonlyArray<string>).includes(value);

const isResult = (value: string): value is StepResult =>
  value === "pass" || value === "fail" || value === "skip" || value === "pending";

const canonical = (step: ProofStepInput, ordinal: number): string => {
  const evidence = step.evidence === undefined ? "" : JSON.stringify(step.evidence);
  return `${ordinal}|${step.stepId}|${step.result}|${evidence}|${step.error ?? ""}`;
};

export const verifyStepCount = (steps: ReadonlyArray<ProofStepInput>): boolean =>
  steps.length === 14 &&
  PROOF_STEP_IDS.every((id, index) => steps[index]?.stepId === id) &&
  steps.every((step) => isStepId(step.stepId) && isResult(step.result));

const make = Effect.gen(function* () {
  const digest = yield* Digest.Digest;
  const runSha = (value: string) => Effect.provideService(sha256(value), Digest.Digest, digest);

  const hashStep = Effect.fn("TaskProofService.hashStep")(function* (
    step: ProofStepInput,
    ordinal: number,
  ) {
    if (!isStepId(step.stepId) || !isResult(step.result)) {
      return yield* fail("hashStep", "invalid step id or result", undefined, step.stepId);
    }
    return yield* runSha(proofStepKey("envelope", ordinal) + ":" + canonical(step, ordinal));
  });

  const buildChain = Effect.fn("TaskProofService.buildChain")(function* (
    steps: ReadonlyArray<ProofStepInput>,
  ) {
    if (!verifyStepCount(steps)) {
      return yield* fail("buildChain", "expected exactly 14 ordered, valid proof steps");
    }
    const chain: Array<MerkleStep> = [];
    let cumulativeHash = yield* runSha("thesubject/taskos/proof/genesis");
    for (const [index, step] of steps.entries()) {
      const ordinal = index + 1;
      const leafHash = yield* runSha(
        proofStepKey("envelope", ordinal) + ":" + canonical(step, ordinal),
      );
      cumulativeHash = yield* runSha(`${cumulativeHash}|${leafHash}`);
      chain.push({
        ordinal,
        stepId: step.stepId,
        result: step.result,
        leafHash,
        cumulativeHash,
      });
    }
    return chain;
  });

  const verify = Effect.fn("TaskProofService.verify")(function* (input: ProofEnvelopeInput) {
    const errors: Array<string> = [];
    if (!verifyStepCount(input.steps)) {
      errors.push("envelope must contain exactly 14 ordered, valid steps");
    }
    const chain = yield* buildChain(input.steps);
    const hasFail = input.steps.some((step) => step.result === "fail");
    const hasPending = input.steps.some((step) => step.result === "pending");
    const overallResult: "pass" | "fail" | "in_progress" = hasFail
      ? "fail"
      : hasPending
        ? "in_progress"
        : "pass";
    if (overallResult === "pass" && input.steps.some((s) => s.result === "skip")) {
      errors.push("a passing proof may not contain skipped steps");
    }
    const startedAt = DateTime.formatIso(yield* DateTime.now);
    const envelope: ProofEnvelope = {
      proofId: input.proofId,
      taskId: input.taskId,
      waveId: input.waveId,
      overallResult,
      startedAt,
      completedAt: overallResult === "in_progress" ? undefined : startedAt,
      verifierAgentId: input.verifierAgentId,
      chain,
      merkleRoot: chain.at(-1)?.cumulativeHash ?? "",
      metadata: { ...input.metadata },
    };
    return { envelope, valid: errors.length === 0 && !hasFail, errors } satisfies VerifiedProof;
  });

  return { hashStep, buildChain, verify } satisfies TaskProofServiceShape;
});

export const layer: Layer.Layer<TaskProofService, never, Digest.Digest> = Layer.effect(
  TaskProofService,
  make,
);
