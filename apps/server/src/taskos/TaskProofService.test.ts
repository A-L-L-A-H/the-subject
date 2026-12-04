import { assert, describe, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import {
  PROOF_STEP_IDS,
  TaskProofService,
  layer as taskProofLayer,
  proofStepKey,
  verifyStepCount,
  type ProofEnvelopeInput,
  type ProofStepInput,
} from "./TaskProofService.ts";

const steps = (overrides: Partial<Record<string, StepOverride>> = {}): ProofStepInput[] =>
  PROOF_STEP_IDS.map((stepId) => ({
    stepId,
    result: "pass" as const,
    evidence: { ok: true },
    ...overrides[stepId],
  }));

type StepOverride = Partial<ProofStepInput>;

const envelope = (proofSteps: ReadonlyArray<ProofStepInput>): ProofEnvelopeInput => ({
  proofId: "proof-1",
  taskId: "task-1",
  waveId: "W1",
  steps: proofSteps,
  verifierAgentId: "agent-1",
});

const testLayer = Layer.provide(
  taskProofLayer,
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer),
);

describe("TaskProofService", () => {
  it("exposes exactly 14 deterministic step ids and keys", () => {
    assert.equal(PROOF_STEP_IDS.length, 14);
    assert.equal(PROOF_STEP_IDS[0], "step_01_spec_alignment");
    assert.equal(PROOF_STEP_IDS[13], "step_14_signoff_recorded");
    assert.equal(proofStepKey("abc", 1), "thesubject/taskos/proof/abc/step/1");
    assert.equal(verifyStepCount(steps()), true);
    assert.equal(verifyStepCount(steps().slice(0, 13)), false);
  });

  it.effect("builds a deterministic 64-hex SHA-256 Merkle chain", () =>
    Effect.gen(function* () {
      const svc = yield* TaskProofService;
      const proofSteps = steps();
      const chain = yield* svc.buildChain(proofSteps);
      assert.equal(chain.length, 14);
      assert.equal(chain[0]!.ordinal, 1);
      assert.equal(chain[13]!.ordinal, 14);
      assert.match(chain[0]!.leafHash, /^[0-9a-f]{64}$/);
      assert.match(chain[13]!.cumulativeHash, /^[0-9a-f]{64}$/);
      const again = yield* svc.buildChain(proofSteps);
      assert.deepEqual(again, chain);
      const changed = yield* svc.buildChain(
        steps({ step_14_signoff_recorded: { evidence: { ok: false } } }),
      );
      assert.notEqual(changed[13]!.cumulativeHash, chain[13]!.cumulativeHash);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("verifies a complete envelope as valid with a merkle root", () =>
    Effect.gen(function* () {
      const svc = yield* TaskProofService;
      const result = yield* svc.verify(envelope(steps()));
      assert.equal(result.valid, true);
      assert.equal(result.errors.length, 0);
      assert.equal(result.envelope.overallResult, "pass");
      assert.equal(result.envelope.chain.length, 14);
      assert.equal(result.envelope.merkleRoot, result.envelope.chain.at(-1)!.cumulativeHash);
      assert.ok(result.envelope.completedAt);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("flags failed, pending, and skipped proofs", () =>
    Effect.gen(function* () {
      const svc = yield* TaskProofService;
      const failed = yield* svc.verify(
        envelope(steps({ step_04_unit_tests_pass: { result: "fail", error: "red" } })),
      );
      assert.equal(failed.valid, false);
      assert.equal(failed.envelope.overallResult, "fail");
      const pending = yield* svc.verify(
        envelope(steps({ step_14_signoff_recorded: { result: "pending" } })),
      );
      assert.equal(pending.envelope.overallResult, "in_progress");
      assert.equal(pending.envelope.completedAt, undefined);
      const skipped = yield* svc.verify(
        envelope(steps({ step_09_docs_updated: { result: "skip" } })),
      );
      assert.equal(skipped.valid, false);
      assert.ok(skipped.errors.length > 0);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects envelopes that are not 14 ordered steps", () =>
    Effect.gen(function* () {
      const svc = yield* TaskProofService;
      const result = yield* Effect.result(svc.verify(envelope(steps().slice(0, 13))));
      assert.equal(Result.isFailure(result), true);
      if (Result.isFailure(result)) assert.equal(result.failure._tag, "TaskProofError");
    }).pipe(Effect.provide(testLayer)),
  );
});
