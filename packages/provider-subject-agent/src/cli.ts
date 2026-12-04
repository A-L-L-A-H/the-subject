import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  DEFAULT_SERVER_SETTINGS,
  NodeId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@thesubject/contracts";
import { extractMessageText, type CanonicalMessage } from "@thesubject/llm-router/types";
import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import * as ProviderHost from "@thesubject/provider-core/server/ProviderHost";
import { noCompatibilityPolicy } from "@thesubject/provider-core/server/compatibility";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as NodeOS from "node:os";

import { SubjectAgentSettings } from "./settings.ts";
import { makeHttpSubjectAgentRouterPort } from "./server/httpRouterPort.ts";
import { SubjectAgentRouterPort } from "./server/routerPort.ts";
import { filesystemTools } from "./server/tools/filesystemTools.ts";
import { gitTools } from "./server/tools/gitTools.ts";
import { searchTools } from "./server/tools/searchTools.ts";
import { shellTools } from "./server/tools/shellTool.ts";
import type {
  SubjectAgentPermissionGate,
  SubjectAgentToolDefinition,
  SubjectAgentToolExecutionContext,
} from "./server/tools/types.ts";

export interface SubjectAgentCliParsedArgs {
  readonly subcommand: "help" | "models" | "run";
  readonly cwd: string;
  readonly prompt: string;
  readonly tier: "fast" | "standard" | "deep";
  readonly model?: string | undefined;
  readonly baseUrl?: string | undefined;
  readonly maxSteps: number;
  readonly json: boolean;
}

export interface SubjectAgentHeadlessResult {
  readonly ok: boolean;
  readonly model: string;
  readonly cwd: string;
  readonly steps: number;
  readonly toolCalls: number;
  readonly output: string;
}

const DEFAULT_SETTINGS = Schema.decodeSync(SubjectAgentSettings)({});
const syncPath = Effect.runSync(Effect.provide(Path.Path, Path.layer));
const decodeToolArguments = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

export function parseSubjectAgentCliArgs(argv: ReadonlyArray<string>): SubjectAgentCliParsedArgs {
  const args = [...argv];
  if (args[0] === "agent") {
    args.shift();
  }

  let subcommand: "help" | "models" | "run" = "help";
  if (args[0] === "run" || args[0] === "models" || args[0] === "help") {
    subcommand = args.shift()! as "help" | "models" | "run";
  }

  let cwd = process.cwd();
  let prompt = "";
  let tier: "fast" | "standard" | "deep" = "standard";
  let model: string | undefined;
  let baseUrl: string | undefined;
  let maxSteps = 16;
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const flag = args[i]!;
    if (flag === "--help" || flag === "-h") {
      return { subcommand: "help", cwd, prompt, tier, model, baseUrl, maxSteps, json };
    }
    if (flag === "--json") {
      json = true;
      continue;
    }
    const next = args[i + 1];
    if (flag === "--cwd" && next !== undefined) {
      cwd = syncPath.resolve(next);
      i += 1;
    } else if (flag === "--prompt" && next !== undefined) {
      prompt = next;
      i += 1;
    } else if (flag === "--tier" && (next === "fast" || next === "standard" || next === "deep")) {
      tier = next;
      i += 1;
    } else if (flag === "--model" && next !== undefined) {
      model = next;
      i += 1;
    } else if (flag === "--base-url" && next !== undefined) {
      baseUrl = next;
      i += 1;
    } else if (flag === "--max-steps" && next !== undefined) {
      const parsed = Number(next);
      if (Number.isFinite(parsed) && parsed > 0) maxSteps = Math.floor(parsed);
      i += 1;
    }
  }

  return { subcommand, cwd, prompt, tier, model, baseUrl, maxSteps, json };
}

function makeHeadlessProviderHostLayer(cwd: string): Layer.Layer<ProviderHost.ProviderHost> {
  const credentials = new Map<string, Uint8Array>();
  return Layer.effect(
    ProviderHost.ProviderHost,
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const baseDir = path.join(NodeOS.tmpdir(), "subject-agent-headless");
      return ProviderHost.ProviderHost.of({
        compatibility: noCompatibilityPolicy,
        paths: {
          cwd,
          baseDir,
          stateDir: baseDir,
          providerStatusCacheDir: baseDir,
          attachmentsDir: path.join(baseDir, "attachments"),
        },
        settings: {
          get: Effect.succeed(DEFAULT_SERVER_SETTINGS),
          withSnapshot: (use) => use(DEFAULT_SERVER_SETTINGS),
          changes: Stream.empty,
          subscribe: Effect.succeed(Stream.empty),
        },
        shouldRunBackgroundWork: Effect.fn("ProviderHost.ProviderHost.shouldRunBackgroundWork")(
          () => Effect.succeed(false),
        ),
        resolveAttachmentPath: () => null,
        credentials: Effect.fn("ProviderHost.ProviderHost.credentials")(
          (namespace: string, bindingId: string) =>
            Effect.sync(() => {
              const key = `${namespace}:${bindingId}`;
              return {
                binding: { owner: "t3" as const, key },
                get: Effect.sync(() => Option.fromUndefinedOr(credentials.get(key))),
                set: (value: Uint8Array) => Effect.sync(() => void credentials.set(key, value)),
                remove: Effect.sync(() => void credentials.delete(key)),
              };
            }),
        ),
      });
    }),
  ).pipe(Layer.provide(NodeServices.layer));
}

function resolveModelForTier(tier: "fast" | "standard" | "deep", explicitModel?: string): string {
  if (explicitModel?.trim()) return explicitModel.trim();
  const envModel = process.env["SUBJECT_AGENT_MODEL"]?.trim();
  if (envModel) return envModel;
  void tier;
  return "group/never-stuck";
}

export const runSubjectAgentHeadless = Effect.fn("SubjectAgentCli.run")(function* (input: {
  readonly cwd: string;
  readonly prompt: string;
  readonly tier?: "fast" | "standard" | "deep" | undefined;
  readonly model?: string | undefined;
  readonly maxSteps?: number | undefined;
}) {
  const router = yield* SubjectAgentRouterPort;
  const path = yield* Path.Path;
  const resolvedCwd = path.resolve(input.cwd);
  const model = resolveModelForTier(input.tier ?? "standard", input.model);
  const maxSteps = Math.max(1, input.maxSteps ?? 16);

  const tools: ReadonlyArray<SubjectAgentToolDefinition> = [
    ...filesystemTools,
    ...searchTools,
    ...gitTools,
    ...shellTools,
  ];
  const toolByName = new Map(tools.map((tool) => [tool.definition.name, tool]));
  const permissionGate: SubjectAgentPermissionGate = {
    authorize: () => Effect.succeed({ allowed: true }),
  };

  const messages: CanonicalMessage[] = [{ role: "user", content: input.prompt }];
  const systemPrompt =
    "You are Subject Agent running in headless CLI mode inside the workspace cwd. Use tools accurately and concisely.";

  let steps = 0;
  let toolCallsCount = 0;
  let finalOutput = "";

  for (let step = 0; step < maxSteps; step++) {
    steps += 1;
    const response = yield* router.chat({
      model,
      system: systemPrompt,
      messages,
      tools: tools.map((tool) => tool.definition),
    });

    const toolCalls = response.message.toolCalls ?? [];
    finalOutput = extractMessageText(response.message);

    if (toolCalls.length === 0) {
      break;
    }

    messages.push(response.message);

    for (const [index, tc] of toolCalls.entries()) {
      toolCallsCount += 1;
      const toolDef = toolByName.get(tc.name);
      let outputText: string;
      let isError = false;
      if (!toolDef) {
        outputText = `Unknown tool: ${tc.name}`;
        isError = true;
      } else {
        const parsedArgs = yield* decodeToolArguments(tc.argumentsJson || "{}").pipe(
          Effect.orElseSucceed((): Record<string, unknown> => ({})),
        );
        const ctx: SubjectAgentToolExecutionContext = {
          driver: ProviderDriverKind.make("subjectAgent"),
          instanceId: ProviderInstanceId.make("subjectAgent-cli"),
          threadId: ThreadId.make("cli-thread"),
          runId: RunId.make("cli-run"),
          rootNodeId: NodeId.make("cli-root"),
          providerThreadId: ProviderThreadId.make("cli-provider-thread"),
          providerTurnId: ProviderTurnId.make(`cli-turn-${step + 1}`),
          cwd: resolvedCwd,
          extraRoots: [],
          runtimePolicy: { runtimeMode: "auto", interactionMode: "default", cwd: resolvedCwd },
          settings: DEFAULT_SETTINGS,
          toolCallId: tc.id,
          itemId: TurnItemId.make(`cli-item-${step + 1}-${index + 1}`),
          nodeId: NodeId.make("cli-node"),
          itemOrdinal: index,
          emitEvent: () => Effect.void,
          permissionGate,
        };
        const result = yield* toolDef.execute(parsedArgs, ctx);
        outputText = result.output;
        isError = result.isError === true;
      }

      messages.push({
        role: "tool",
        toolCallId: tc.id,
        content: [
          {
            type: "tool_result",
            toolCallId: tc.id,
            name: tc.name,
            content: outputText,
            isError,
          },
        ],
      });
    }
  }

  return {
    ok: true,
    model: responseOrFallback(model),
    cwd: resolvedCwd,
    steps,
    toolCalls: toolCallsCount,
    output: finalOutput,
  } satisfies SubjectAgentHeadlessResult;
});

function responseOrFallback(model: string): string {
  return model;
}

export function formatSubjectAgentHelp(): string {
  return [
    "subject-agent: Headless Subject Coding Agent CLI",
    "",
    "Usage:",
    "  subject-agent agent run --cwd <dir> --prompt <text> [--tier fast|standard|deep] [--model <id>] [--base-url <url>] [--max-steps <n>] [--json]",
    "  subject-agent models [--base-url <url>] [--json]",
    "  subject-agent --help",
    "",
  ].join("\n");
}

export async function runSubjectAgentCli(argv = process.argv.slice(2)): Promise<number> {
  const parsed = parseSubjectAgentCliArgs(argv);

  if (parsed.subcommand === "help") {
    process.stdout.write(formatSubjectAgentHelp());
    return 0;
  }

  const routerLayer = makeHttpSubjectAgentRouterPort({
    baseUrl: parsed.baseUrl,
  });
  const infraLayer = Layer.mergeAll(
    routerLayer,
    makeHeadlessProviderHostLayer(parsed.cwd),
    McpProviderSessions.layer,
    NodeServices.layer,
  );

  if (parsed.subcommand === "models") {
    const models = await Effect.runPromise(
      Effect.gen(function* () {
        const router = yield* SubjectAgentRouterPort;
        return yield* router.listModels();
      }).pipe(Effect.provide(infraLayer)),
    );
    if (parsed.json) {
      process.stdout.write(`${JSON.stringify({ ok: true, models }, null, 2)}\n`);
    } else {
      for (const m of models) {
        process.stdout.write(`${m.id}\t${m.providerName}\n`);
      }
    }
    return 0;
  }

  if (!parsed.prompt.trim()) {
    process.stderr.write("error: --prompt is required for 'agent run'\n");
    return 1;
  }

  const result = await Effect.runPromise(
    runSubjectAgentHeadless({
      cwd: parsed.cwd,
      prompt: parsed.prompt,
      tier: parsed.tier,
      model: parsed.model,
      maxSteps: parsed.maxSteps,
    }).pipe(Effect.provide(infraLayer)),
  );

  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${result.output}\n`);
  }
  return 0;
}

if (import.meta.main) {
  runSubjectAgentCli()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    });
}
