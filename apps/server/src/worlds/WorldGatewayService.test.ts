import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import * as Layer from "effect/Layer";

import {
  ApprovalRequiredError,
  InvalidIntentInputError,
  WORLD_DEFINITIONS,
  WorldGatewayService,
  WorldNotFoundError,
  layer,
} from "./WorldGatewayService.ts";

const testLayer = Layer.mergeAll(layer, TestClock.layer());

describe("WorldGatewayService", () => {
  it.effect("registers all nine worlds and exposes their home models", () =>
    Effect.gen(function* () {
      const service = yield* WorldGatewayService;
      const worlds = yield* service.listWorlds;

      assert.strictEqual(worlds.length, 9);
      assert.deepStrictEqual(
        worlds.map((world) => world.id),
        [
          "moonwitness",
          "arsy",
          "human-pen",
          "sidra",
          "rocksoul-dx",
          "crayon",
          "sin-can",
          "mythos",
          "angel-with-shotgun",
        ],
      );

      const home = yield* service.getWorldHome("crayon");
      assert.strictEqual(home.world, "crayon");
      assert.strictEqual(home.sections.length, 7);
      assert.isDefined(home.canonExplorer);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("returns a typed not-found error for an unknown world", () =>
    Effect.gen(function* () {
      const service = yield* WorldGatewayService;
      const error = yield* Effect.flip(service.getWorld("unknown" as never));

      assert.instanceOf(error, WorldNotFoundError);
      assert.strictEqual(error._tag, "WorldNotFoundError");
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("routes an intent using a preferred world", () =>
    Effect.gen(function* () {
      const service = yield* WorldGatewayService;
      const result = yield* service.routeIntent({
        utterance: "help me compare canon sources",
        preferredWorld: "mythos",
        maxCandidates: 2,
      });

      assert.strictEqual(result.targetWorld, "mythos");
      assert.strictEqual(result.confidence, 1);
      assert.match(result.routedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.isAtMost(result.candidateWorlds.length, 2);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("routes an intent by keyword", () =>
    Effect.gen(function* () {
      const service = yield* WorldGatewayService;
      const result = yield* service.routeIntent({
        utterance: "show me the knowledge graph",
      });

      assert.strictEqual(result.targetWorld, "sidra");
      assert.strictEqual(result.rationale, "keyword match in utterance");
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("creates a cross-world universal task plan with an approval gate", () =>
    Effect.gen(function* () {
      const service = yield* WorldGatewayService;
      const steps = [
        {
          id: "collect",
          title: "Collect sources",
          description: "Retrieve sources from three canon worlds.",
          kind: "retrieve" as const,
          world: "crayon" as const,
          involvedWorlds: ["sin-can", "mythos"] as const,
        },
        {
          id: "publish",
          title: "Publish synthesis",
          description: "Publish after approval.",
          kind: "commit" as const,
          world: "mythos" as const,
          involvedWorlds: ["crayon", "mythos"] as const,
          requiresApproval: true,
          dependsOn: ["collect"],
        },
      ];

      const error = yield* Effect.flip(
        service.planUniversalTask({ goal: "canon synthesis", steps }),
      );
      assert.instanceOf(error, ApprovalRequiredError);
      assert.strictEqual(error._tag, "ApprovalRequiredError");

      const plan = yield* service.planUniversalTask({
        goal: "canon synthesis",
        steps,
        approvedActionIds: [error.actionId],
      });

      assert.strictEqual(plan.steps.length, 2);
      assert.match(plan.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.strictEqual(plan.requiresApproval, true);
      assert.isDefined(plan.approvalAction);
      assert.deepStrictEqual(plan.involvedWorlds, ["crayon", "sin-can", "mythos"]);
      assert.strictEqual(plan.steps[1]?.approvalAction?.id, plan.approvalAction?.id);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects a plan with no steps", () =>
    Effect.gen(function* () {
      const service = yield* WorldGatewayService;
      const error = yield* Effect.flip(service.planUniversalTask({ goal: "nothing", steps: [] }));

      assert.instanceOf(error, InvalidIntentInputError);
      assert.strictEqual(error.reason, "empty plan");
    }).pipe(Effect.provide(testLayer)),
  );

  it("shares canon explorer config across crayon, sin-can, and mythos", () => {
    const canonWorlds = WORLD_DEFINITIONS.filter((world) => world.canonExplorer !== undefined);

    assert.deepStrictEqual(
      canonWorlds.map((world) => world.id),
      ["crayon", "sin-can", "mythos"],
    );
    assert.deepStrictEqual(
      canonWorlds.map((world) => world.canonExplorer?.defaultWorld),
      ["crayon", "sin-can", "mythos"],
    );
  });
});
