import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import {
  ALL_WORLD_IDS,
  type CanonExplorerConfig,
  IntentRouteInput,
  IntentRouteResult,
  UniversalTaskPlan,
  UniversalTaskPlanStep,
  type WorldDefinition,
  WorldHomeModel,
  type WorldId,
  approvalActionForStep,
} from "@thesubject/contracts";

const IntentRouteInputSchema = Schema.decodeUnknownSync(IntentRouteInput);

const CANON_WORLDS = ["crayon", "sin-can", "mythos"] as const;

const canonExplorerConfig = (defaultWorld: (typeof CANON_WORLDS)[number]): CanonExplorerConfig => ({
  defaultWorld,
  availableWorlds: [...CANON_WORLDS],
  defaultLens: "comparative",
  enableCrossWorldComparison: true,
  maxPinnedSources: 20,
});

const section = (
  id: WorldHomeModel["sections"][number]["id"],
  label: string,
  description: string,
  capabilities: WorldDefinition["capabilities"],
): WorldHomeModel["sections"][number] => ({
  id,
  label,
  description,
  capabilities,
});

const knowledgeExplorer = section(
  "knowledge-explorer",
  "Knowledge Explorer",
  "Browse the indexed knowledge of this world.",
  ["knowledge-explorer"],
);
const technologyCenter = section(
  "technology-center",
  "Technology Center",
  "Inspect tools, systems, and technical capabilities.",
  ["technology-center"],
);
const scriptorium = section("scriptorium", "Scriptorium", "Read and annotate the written record.", [
  "scriptorium",
]);
const knowledgeGraph = section(
  "knowledge-graph",
  "Knowledge Graph",
  "Traverse relationships across knowledge.",
  ["knowledge-graph"],
);
const creativeWorkbench = section(
  "creative-workbench",
  "Creative Workbench",
  "Draft and refine creative work.",
  ["creative-workbench"],
);
const canonExplorer = section(
  "canon-explorer",
  "Canon Explorer",
  "Compare canon across crayon, sin-can, and mythos.",
  ["canon-explorer"],
);
const societyAndJustice = section(
  "society-and-justice",
  "Society & Justice",
  "Examine social and justice concerns.",
  ["society-and-justice"],
);

const allSections = [
  knowledgeExplorer,
  technologyCenter,
  scriptorium,
  knowledgeGraph,
  creativeWorkbench,
  canonExplorer,
  societyAndJustice,
] as const;

export const WORLD_DEFINITIONS: ReadonlyArray<WorldDefinition> = [
  {
    id: "moonwitness",
    name: "Moonwitness",
    description: "Witnessing and lunar knowledge archive.",
    category: "knowledge",
    capabilities: ["knowledge-explorer", "knowledge-graph", "intent-routing"],
    homeSections: allSections,
    requiresApprovalByDefault: false,
  },
  {
    id: "arsy",
    name: "Arsy",
    description: "Technology and systems center.",
    category: "technology",
    capabilities: ["technology-center", "intent-routing"],
    homeSections: allSections,
    requiresApprovalByDefault: false,
  },
  {
    id: "human-pen",
    name: "Human Pen",
    description: "Human-authored writing and reflection.",
    category: "scripture",
    capabilities: ["scriptorium", "creative-workbench", "intent-routing"],
    homeSections: allSections,
    requiresApprovalByDefault: false,
  },
  {
    id: "sidra",
    name: "Sidra",
    description: "Wisdom and relational knowledge graph.",
    category: "wisdom",
    capabilities: ["knowledge-graph", "knowledge-explorer", "intent-routing"],
    homeSections: allSections,
    requiresApprovalByDefault: false,
  },
  {
    id: "rocksoul-dx",
    name: "Rocksoul DX",
    description: "Developer experience and technology systems.",
    category: "technology",
    capabilities: ["technology-center", "universal-task-planning", "intent-routing"],
    homeSections: allSections,
    requiresApprovalByDefault: false,
  },
  {
    id: "crayon",
    name: "Crayon",
    description: "Creative workbench for canon drafting.",
    category: "creative",
    capabilities: ["creative-workbench", "canon-explorer", "intent-routing"],
    homeSections: allSections,
    canonExplorer: canonExplorerConfig("crayon"),
    requiresApprovalByDefault: false,
  },
  {
    id: "sin-can",
    name: "Sin-Can",
    description: "Canon record and surgical review.",
    category: "canon",
    capabilities: ["canon-explorer", "scriptorium", "intent-routing"],
    homeSections: allSections,
    canonExplorer: canonExplorerConfig("sin-can"),
    requiresApprovalByDefault: true,
  },
  {
    id: "mythos",
    name: "Mythos",
    description: "Mythic canon and narrative synthesis.",
    category: "canon",
    capabilities: ["canon-explorer", "creative-workbench", "intent-routing"],
    homeSections: allSections,
    canonExplorer: canonExplorerConfig("mythos"),
    requiresApprovalByDefault: false,
  },
  {
    id: "angel-with-shotgun",
    name: "Angel with Shotgun",
    description: "Society and justice intervention desk.",
    category: "society",
    capabilities: ["society-and-justice", "approval-gate", "intent-routing"],
    homeSections: allSections,
    requiresApprovalByDefault: true,
  },
];

export class WorldNotFoundError extends Schema.TaggedError<WorldNotFoundError>()(
  "WorldNotFoundError",
  {
    world: Schema.String,
    message: Schema.String,
  },
) {}

export class InvalidIntentInputError extends Schema.TaggedError<InvalidIntentInputError>()(
  "InvalidIntentInputError",
  {
    reason: Schema.String,
    message: Schema.String,
  },
) {}

export class ApprovalRequiredError extends Schema.TaggedError<ApprovalRequiredError>()(
  "ApprovalRequiredError",
  {
    planId: Schema.String,
    stepId: Schema.String,
    actionId: Schema.String,
    message: Schema.String,
  },
) {}

export interface WorldGatewayServiceShape {
  readonly listWorlds: Effect.Effect<ReadonlyArray<WorldDefinition>>;
  readonly getWorld: (world: WorldId) => Effect.Effect<WorldDefinition, WorldNotFoundError>;
  readonly getWorldHome: (world: WorldId) => Effect.Effect<WorldHomeModel, WorldNotFoundError>;
  readonly routeIntent: (
    input: IntentRouteInput,
  ) => Effect.Effect<IntentRouteResult, InvalidIntentInputError>;
  readonly planUniversalTask: (input: {
    goal: string;
    steps: ReadonlyArray<{
      id: string;
      title: string;
      description: string;
      kind: UniversalTaskPlanStep["kind"];
      world: WorldId;
      involvedWorlds: ReadonlyArray<WorldId>;
      requiresApproval?: boolean;
      dependsOn?: ReadonlyArray<string>;
    }>;
    approvedActionIds?: ReadonlyArray<string>;
  }) => Effect.Effect<UniversalTaskPlan, InvalidIntentInputError | ApprovalRequiredError>;
}

/** WorldGatewayService context tag using modern Context.Service class pattern */
export class WorldGatewayService extends Context.Service<
  WorldGatewayService,
  WorldGatewayServiceShape
>()("thesubject/worlds/WorldGatewayService") {}

const worldById = new Map<WorldId, WorldDefinition>(
  WORLD_DEFINITIONS.map((definition) => [definition.id, definition]),
);

const keywordHints: Partial<Record<WorldId, ReadonlyArray<string>>> = {
  moonwitness: ["moon", "witness", "lunar"],
  arsy: ["technology", "system", "tool"],
  "human-pen": ["write", "writing", "author", "pen"],
  sidra: ["graph", "wisdom", "relation"],
  "rocksoul-dx": ["developer", "dx", "debug"],
  crayon: ["draw", "creative", "canon draft"],
  "sin-can": ["canon", "review", "record"],
  mythos: ["myth", "story", "narrative"],
  "angel-with-shotgun": ["justice", "society", "intervention"],
};

const isWorldId = (value: string): value is WorldId =>
  (ALL_WORLD_IDS as ReadonlyArray<string>).includes(value);

const uniqueWorlds = (worlds: ReadonlyArray<WorldId>): Array<WorldId> => [...new Set(worlds)];

const make = Effect.gen(function* () {
  const nowIso = DateTime.formatIso(yield* DateTime.now);

  const findWorld: (world: WorldId) => Effect.Effect<WorldDefinition, WorldNotFoundError> =
    Effect.fn("WorldGatewayService.findWorld")(function* (world) {
      const definition = worldById.get(world);
      if (definition === undefined) {
        return yield* new WorldNotFoundError({
          world,
          message: `Unknown world: ${world}`,
        });
      }
      return definition;
    });

  const routeIntent: WorldGatewayServiceShape["routeIntent"] = Effect.fn("routeIntent")(
    function* (input) {
      const decoded = yield* Effect.try({
        try: () => IntentRouteInputSchema(input),
        catch: (error) =>
          new InvalidIntentInputError({
            reason: "invalid input",
            message: String(error),
          }),
      });

      const utterance = decoded.utterance.toLowerCase();
      const scores = ALL_WORLD_IDS.map((world) => {
        const hints = keywordHints[world] ?? [];
        const score = hints.filter((hint) => utterance.includes(hint)).length;
        return { world, score };
      }).sort((a, b) => b.score - a.score);

      const targetWorld =
        decoded.preferredWorld !== undefined
          ? decoded.preferredWorld
          : (scores[0]?.score ?? 0) > 0
            ? (scores[0]?.world ?? "moonwitness")
            : "moonwitness";
      const fallback = scores.find((candidate) => candidate.score > 0)?.world;
      const candidateWorlds = uniqueWorlds([
        targetWorld,
        ...(fallback !== undefined ? [fallback] : []),
        ...(decoded.preferredWorld !== undefined ? [decoded.preferredWorld] : []),
      ]).slice(0, decoded.maxCandidates ?? 3);

      return yield* Effect.succeed(
        IntentRouteResult.make({
          utterance: decoded.utterance,
          targetWorld,
          confidence:
            decoded.preferredWorld !== undefined ? 1 : (scores[0]?.score ?? 0) > 0 ? 0.7 : 0.25,
          rationale:
            decoded.preferredWorld !== undefined
              ? "preferred world supplied by caller"
              : (scores[0]?.score ?? 0) > 0
                ? "keyword match in utterance"
                : "default world fallback",
          candidateWorlds,
          routedAt: nowIso,
        }),
      );
    },
  );

  const planUniversalTask: WorldGatewayServiceShape["planUniversalTask"] = Effect.fn(
    "planUniversalTask",
  )(function* (input) {
    if (input.steps.length === 0) {
      return yield* new InvalidIntentInputError({
        reason: "empty plan",
        message: "A universal task plan requires at least one step.",
      });
    }
    const [firstStep, ...remainingSteps] = input.steps as [
      (typeof input.steps)[number],
      ...typeof input.steps,
    ];
    for (const step of [firstStep, ...remainingSteps]) {
      if (!isWorldId(step.world)) {
        return yield* new InvalidIntentInputError({
          reason: "invalid world",
          message: `Unknown step world: ${step.world}`,
        });
      }
      for (const involved of step.involvedWorlds) {
        if (!isWorldId(involved)) {
          return yield* new InvalidIntentInputError({
            reason: "invalid world",
            message: `Unknown involved world: ${involved}`,
          });
        }
      }
    }

    const steps = [firstStep, ...remainingSteps].map((step, index) => {
      const requiresApproval = step.requiresApproval ?? false;
      const stepData = {
        id: step.id,
        title: step.title,
        description: step.description,
        kind: step.kind,
        world: step.world,
        involvedWorlds: uniqueWorlds([step.world, ...step.involvedWorlds]) as [
          WorldId,
          ...WorldId[],
        ],
        requiresApproval,
        ...(requiresApproval
          ? {
              approvalAction: approvalActionForStep(step.id, `Approval gate for ${step.title}`),
            }
          : {}),
        dependsOn: [...(step.dependsOn ?? [])],
        order: index + 1,
      } satisfies Schema.Schema.Type<typeof UniversalTaskPlanStep>;
      return UniversalTaskPlanStep.make(stepData);
    }) as [UniversalTaskPlanStep, ...UniversalTaskPlanStep[]];

    const involvedWorlds = uniqueWorlds(steps.flatMap((step) => step.involvedWorlds)) as [
      WorldId,
      ...WorldId[],
    ];
    const requiresApproval = steps.some((step) => step.requiresApproval);
    const approvalAction = requiresApproval
      ? approvalActionForStep(
          steps.find((step) => step.requiresApproval)?.id ?? "plan",
          "Cross-world task requires explicit approval.",
        )
      : undefined;
    const approved = new Set(input.approvedActionIds ?? []);

    if (requiresApproval && approvalAction !== undefined && !approved.has(approvalAction.id)) {
      return yield* new ApprovalRequiredError({
        planId: `plan-${input.goal.length}-${steps.length}`,
        stepId: steps.find((step) => step.requiresApproval)?.id ?? "unknown",
        actionId: approvalAction.id,
        message: "Explicit approval action has not been supplied.",
      });
    }

    return yield* Effect.succeed(
      UniversalTaskPlan.make({
        id: `plan-${input.goal.length}-${steps.length}`,
        goal: input.goal,
        steps,
        involvedWorlds,
        requiresApproval,
        ...(approvalAction !== undefined ? { approvalAction } : {}),
        createdAt: nowIso,
      }),
    );
  });

  return {
    listWorlds: Effect.succeed(WORLD_DEFINITIONS),
    getWorld: findWorld,
    getWorldHome: Effect.fn("WorldGatewayService.getWorldHome")(function* (world) {
      const definition = yield* findWorld(world);
      return WorldHomeModel.make({
        world: definition.id,
        sections: definition.homeSections as [
          WorldHomeModel["sections"][number],
          ...WorldHomeModel["sections"][number][],
        ],
        ...(definition.canonExplorer !== undefined
          ? { canonExplorer: definition.canonExplorer }
          : {}),
      });
    }),
    routeIntent,
    planUniversalTask,
  } satisfies WorldGatewayServiceShape;
});

export const layer = Layer.effect(WorldGatewayService, make);
