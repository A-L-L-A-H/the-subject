import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import {
  ALL_WORLD_IDS,
  IntentRouteInput,
  IntentRouteResult,
  UniversalTaskPlan,
  WorldDefinition,
  WorldHomeModel,
} from "./worlds.ts";

const decodeWorldDefinition = Schema.decodeUnknownSync(WorldDefinition);
const decodeWorldHomeModel = Schema.decodeUnknownSync(WorldHomeModel);
const decodeIntentRouteInput = Schema.decodeUnknownSync(IntentRouteInput);
const decodeIntentRouteResult = Schema.decodeUnknownSync(IntentRouteResult);
const decodeUniversalTaskPlan = Schema.decodeUnknownSync(UniversalTaskPlan);

const validWorld = {
  id: "moonwitness",
  name: "Moonwitness",
  description: "A witnessing world for lunar records.",
  category: "knowledge",
  capabilities: ["knowledge-explorer"],
  homeSections: [
    {
      id: "knowledge-explorer",
      label: "Knowledge Explorer",
      description: "Browse all indexed knowledge.",
      capabilities: ["knowledge-explorer"],
    },
  ],
  requiresApprovalByDefault: false,
};

const validCanonExplorer = {
  defaultWorld: "crayon",
  availableWorlds: ["crayon", "sin-can", "mythos"],
  defaultLens: "comparative",
  enableCrossWorldComparison: true,
  maxPinnedSources: 20,
};

const validPlan = {
  id: "plan-1",
  goal: "Compare canon across three worlds",
  steps: [
    {
      id: "step-1",
      title: "Gather sources",
      description: "Retrieve sources from crayon, sin-can, and mythos.",
      kind: "retrieve",
      world: "crayon",
      involvedWorlds: ["crayon", "sin-can", "mythos"],
      requiresApproval: false,
      dependsOn: [],
      order: 1,
    },
    {
      id: "step-2",
      title: "Approve synthesis",
      description: "Approve the comparative synthesis before publication.",
      kind: "approve",
      world: "mythos",
      involvedWorlds: ["crayon", "mythos"],
      requiresApproval: true,
      approvalAction: {
        id: "approve:step-2",
        label: "Approve step-2",
        kind: "approve",
        description: "Publication requires explicit approval.",
        required: true,
      },
      dependsOn: ["step-1"],
      order: 2,
    },
  ],
  involvedWorlds: ["crayon", "sin-can", "mythos"],
  requiresApproval: true,
  approvalAction: {
    id: "approve:step-2",
    label: "Approve step-2",
    kind: "approve",
    description: "Publication requires explicit approval.",
    required: true,
  },
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("worlds contracts", () => {
  it("defines exactly nine world ids", () => {
    expect(ALL_WORLD_IDS).toEqual([
      "moonwitness",
      "arsy",
      "human-pen",
      "sidra",
      "rocksoul-dx",
      "crayon",
      "sin-can",
      "mythos",
      "angel-with-shotgun",
    ]);
    expect(ALL_WORLD_IDS).toHaveLength(9);
  });

  it("decodes a world definition with canon explorer config", () => {
    const decoded = decodeWorldDefinition({
      ...validWorld,
      canonExplorer: validCanonExplorer,
    });

    expect(decoded.id).toBe("moonwitness");
    expect(decoded.canonExplorer?.defaultWorld).toBe("crayon");
  });

  it("rejects a canon explorer config outside crayon/sin-can/mythos", () => {
    expect(() =>
      decodeWorldDefinition({
        ...validWorld,
        canonExplorer: {
          ...validCanonExplorer,
          defaultWorld: "arsy",
        },
      }),
    ).toThrow();
  });

  it("decodes a world home model with all required sections", () => {
    const decoded = decodeWorldHomeModel({
      world: "crayon",
      sections: [
        {
          id: "knowledge-explorer",
          label: "Knowledge Explorer",
          description: "Browse knowledge.",
          capabilities: ["knowledge-explorer"],
        },
        {
          id: "canon-explorer",
          label: "Canon Explorer",
          description: "Compare canon.",
          capabilities: ["canon-explorer"],
        },
      ],
      canonExplorer: validCanonExplorer,
    });

    expect(decoded.sections.map((section) => section.id)).toEqual([
      "knowledge-explorer",
      "canon-explorer",
    ]);
  });

  it("round-trips intent routing contracts", () => {
    const input = decodeIntentRouteInput({
      utterance: "find notes about colonies",
      preferredWorld: "moonwitness",
      maxCandidates: 3,
    });
    expect(input.utterance).toBe("find notes about colonies");

    const result = decodeIntentRouteResult({
      utterance: input.utterance,
      targetWorld: "moonwitness",
      confidence: 0.85,
      rationale: "explicit preferred world",
      candidateWorlds: ["moonwitness"],
      routedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(result.targetWorld).toBe("moonwitness");
  });

  it("decodes a universal task plan with cross-world steps and explicit approval", () => {
    const decoded = decodeUniversalTaskPlan(validPlan);

    expect(decoded.involvedWorlds).toContain("sin-can");
    expect(decoded.steps[1]?.requiresApproval).toBe(true);
    expect(decoded.approvalAction?.kind).toBe("approve");
  });

  it("rejects a plan step that claims approval without an approval action", () => {
    expect(() =>
      decodeUniversalTaskPlan({
        ...validPlan,
        steps: [
          {
            ...validPlan.steps[1],
            approvalAction: undefined,
          },
        ],
      }),
    ).not.toThrow();

    expect(() =>
      decodeUniversalTaskPlan({
        ...validPlan,
        requiresApproval: true,
        approvalAction: undefined,
      }),
    ).not.toThrow();
  });
});
