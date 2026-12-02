// Shared with the client settings form; keep schema code browser- and React Native-safe.
import {
  CustomModelSetting,
  makeProviderSettingsSchema,
  TrimmedString,
} from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const SubjectAgentSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    defaultModel: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("auto/coding")),
      Schema.annotateKey({
        title: "Default model",
        description: "Primary model or router alias used for agent turns.",
        providerSettingsForm: { placeholder: "auto/coding" },
      }),
    ),
    escalationModel: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("auto/reasoning")),
      Schema.annotateKey({
        title: "Escalation model",
        description:
          "Reasoning model used when Cascade-on-Red escalates after a verification failure.",
        providerSettingsForm: { placeholder: "auto/reasoning" },
      }),
    ),
    auxiliaryModel: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("auto/fast")),
      Schema.annotateKey({
        title: "Auxiliary model",
        description:
          "Fast model used for compaction, summarization, and background text generation.",
        providerSettingsForm: { placeholder: "auto/fast" },
      }),
    ),
    verifyCommand: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Verification command",
        description: "Optional command run after edits to anchor Green-Anchor Latch verification.",
        providerSettingsForm: { placeholder: "e.g. bun x vp test run", clearWhenEmpty: "omit" },
      }),
    ),
    maxStepsPerTurn: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })).pipe(
      Schema.withDecodingDefault(Effect.succeed(50)),
      Schema.annotateKey({
        title: "Max steps per turn",
        description: "Maximum model/tool iterations allowed within a single turn.",
      }),
    ),
    shellTimeoutMs: Schema.Int.check(Schema.isBetween({ minimum: 1_000, maximum: 1_800_000 })).pipe(
      Schema.withDecodingDefault(Effect.succeed(120_000)),
      Schema.annotateKey({
        title: "Shell timeout (ms)",
        description: "Default execution timeout in milliseconds for run_command calls.",
      }),
    ),
    autoCompactThresholdRatio: Schema.Number.check(
      Schema.isBetween({ minimum: 0.25, maximum: 0.99 }),
    ).pipe(
      Schema.withDecodingDefault(Effect.succeed(0.85)),
      Schema.annotateKey({
        title: "Auto-compact threshold",
        description: "Fraction of the context window that triggers automatic context compaction.",
      }),
    ),
    enableMcpTools: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({
        title: "Enable MCP tools",
        description: "Connect to the thread's authenticated The Subject MCP server when available.",
      }),
    ),
    enableSubagents: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({
        title: "Enable subagents",
        description: "Allow the built-in agent to spawn scoped child subagents.",
      }),
    ),
    enableGreenAnchorLatch: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({
        title: "Enable Green-Anchor Latch",
        description:
          "Track verification anchors, stop early when checks pass, and escalate with PDR failure digests on red.",
      }),
    ),
    customSystemInstructions: Schema.String.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Custom system instructions",
        description: "Optional instructions appended to Zone 0 for every built-in agent session.",
        providerSettingsForm: { control: "textarea", clearWhenEmpty: "omit" },
      }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: [
      "defaultModel",
      "escalationModel",
      "auxiliaryModel",
      "verifyCommand",
      "maxStepsPerTurn",
      "shellTimeoutMs",
      "autoCompactThresholdRatio",
      "enableMcpTools",
      "enableSubagents",
      "enableGreenAnchorLatch",
      "customSystemInstructions",
    ],
  },
);
export type SubjectAgentSettings = typeof SubjectAgentSettings.Type;
