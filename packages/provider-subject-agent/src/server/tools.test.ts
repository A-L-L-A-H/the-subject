import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  EnvironmentId,
  NodeId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@thesubject/contracts";
import { computeLineHash } from "@thesubject/llm-router/agent/hashline";
import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import type * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import * as ProviderHost from "@thesubject/provider-core/server/ProviderHost";
import * as TestProviderHost from "@thesubject/provider-testing/TestProviderHost";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { SubjectAgentSettings } from "../settings.ts";
import {
  editFileTool,
  multiEditTool,
  readFileTool,
  writeFileTool,
} from "./tools/filesystemTools.ts";
import { gitDiffTool, gitLogTool, gitStatusTool } from "./tools/gitTools.ts";
import { loadMcpBridgeTools, type McpFetchLike } from "./tools/mcpBridgeTool.ts";
import { submitPlanTool } from "./tools/planTool.ts";
import { buildRepoSkeleton, globFilesTool, grepSearchTool } from "./tools/searchTools.ts";
import { pruneShellOutputTail, runCommandTool } from "./tools/shellTool.ts";
import type { SubjectAgentToolExecutionContext } from "./tools/types.ts";

const encoder = new TextEncoder();
const DEFAULT_SETTINGS = Schema.decodeSync(SubjectAgentSettings)({});
const TEST_INSTANCE_ID = ProviderInstanceId.make("subjectAgent-default");

const baseLayer = Layer.mergeAll(
  TestProviderHost.layer({ runBackgroundWork: false }),
  McpProviderSessions.layer,
).pipe(Layer.provideMerge(NodeServices.layer));

function makeMockSpawner(
  handler: (command: ChildProcess.StandardCommand) => {
    readonly stdout?: ReadonlyArray<string>;
    readonly stderr?: ReadonlyArray<string>;
    readonly exitCode?: number;
  },
) {
  return ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      assert.isTrue(ChildProcess.isStandardCommand(command));
      if (!ChildProcess.isStandardCommand(command)) {
        return yield* Effect.die("Expected StandardCommand");
      }
      const outcome = handler(command);
      const stdoutChunks = (outcome.stdout ?? []).map((chunk) => encoder.encode(chunk));
      const stderrChunks = (outcome.stderr ?? []).map((chunk) => encoder.encode(chunk));
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(999_999_999),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(outcome.exitCode ?? 0)),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.fromIterable(stdoutChunks),
        stderr: Stream.fromIterable(stderrChunks),
        all: Stream.fromIterable([...stdoutChunks, ...stderrChunks]),
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      });
    }),
  );
}

function makeToolContext(
  cwd: string,
  events: Array<ProviderAdapter.ProviderAdapterV2Event>,
  overrides: Partial<SubjectAgentToolExecutionContext> = {},
): SubjectAgentToolExecutionContext {
  return {
    driver: ProviderDriverKind.make("subjectAgent"),
    instanceId: TEST_INSTANCE_ID,
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    rootNodeId: NodeId.make("node-root-1"),
    providerThreadId: ProviderThreadId.make("pthread-1"),
    providerTurnId: ProviderTurnId.make("pturn-1"),
    cwd,
    extraRoots: [],
    runtimePolicy: {
      cwd,
      runtimeMode: "full-access",
      interactionMode: "default",
    },
    settings: DEFAULT_SETTINGS,
    toolCallId: "call-1",
    itemId: TurnItemId.make("item-1"),
    nodeId: NodeId.make("node-1"),
    itemOrdinal: 1,
    emitEvent: (event) =>
      Effect.sync(() => {
        events.push(event);
      }),
    permissionGate: {
      authorize: () => Effect.succeed({ allowed: true as const }),
    },
    ...overrides,
  };
}

describe("SubjectAgent Tools", () => {
  it.effect(
    "read_file produces Hashline anchors, blocks workspace escape, and resolves attachments without copying",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const host = yield* ProviderHost.ProviderHost;
        const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-tools-" });
        const filePath = path.join(workspace, "src", "sample.ts");
        yield* fs.makeDirectory(path.dirname(filePath), { recursive: true });
        yield* fs.writeFileString(filePath, "export const alpha = 1;\nexport const beta = 2;\n");

        const attachmentPath = path.join(host.paths.attachmentsDir, "att-note");
        yield* fs.writeFileString(attachmentPath, "attached note line 1\nattached note line 2");

        const events: Array<ProviderAdapter.ProviderAdapterV2Event> = [];
        const ctx = makeToolContext(workspace, events);
        const spawner = makeMockSpawner(() => ({ exitCode: 0 }));

        const readRes = yield* readFileTool
          .execute({ path: "src/sample.ts", startLine: 1, endLine: 2 }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isUndefined(readRes.isError);
        assert.include(
          readRes.output,
          `1:${computeLineHash("export const alpha = 1;")}|export const alpha = 1;`,
        );
        assert.include(
          readRes.output,
          `2:${computeLineHash("export const beta = 2;")}|export const beta = 2;`,
        );

        const escaped = yield* readFileTool
          .execute({ path: "../outside.txt" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isTrue(escaped.isError);

        const attRes = yield* readFileTool
          .execute({ attachmentId: "att-note" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isUndefined(attRes.isError);
        assert.include(attRes.output, "attached note line 1");
        assert.isFalse(yield* fs.exists(path.join(workspace, "att-note")));
      }).pipe(Effect.provide(baseLayer)),
  );

  it.effect(
    "write_file, edit_file, and multi_edit enforce syntax pre-flight, Hashline checks, and atomic multi_edit",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-edit-" });
        const spawner = makeMockSpawner(() => ({ exitCode: 0 }));
        const events: Array<ProviderAdapter.ProviderAdapterV2Event> = [];
        const modified: Array<string> = [];
        const ctx = makeToolContext(workspace, events, {
          onFilesModified: (paths) => modified.push(...paths),
        });

        const badWrite = yield* writeFileTool
          .execute({ path: "broken.ts", content: "export const broken = {" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isTrue(badWrite.isError);
        assert.include(badWrite.output, "pre-flight");
        assert.isFalse(yield* fs.exists(path.join(workspace, "broken.ts")));

        const goodWrite = yield* writeFileTool
          .execute({ path: "a.ts", content: "export const a = 1;\nexport const b = 2;\n" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isUndefined(goodWrite.isError);
        yield* writeFileTool
          .execute({ path: "b.ts", content: "export const c = 3;\n" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));

        const staleHash = yield* editFileTool
          .execute({ path: "a.ts", startRef: "1:ff", replacement: "export const a = 9;" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isTrue(staleHash.isError);

        const line1Ref = `1:${computeLineHash("export const a = 1;")}`;
        const goodEdit = yield* editFileTool
          .execute({ path: "a.ts", startRef: line1Ref, replacement: "export const a = 10;" }, ctx)
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isUndefined(goodEdit.isError);
        const diffStr =
          goodEdit.itemOverride !== undefined && "diffStr" in goodEdit.itemOverride
            ? String(goodEdit.itemOverride.diffStr ?? "")
            : "";
        assert.include(diffStr, "+export const a = 10;");

        const atomicFail = yield* multiEditTool
          .execute(
            {
              edits: [
                { path: "a.ts", oldText: "export const b = 2;", newText: "export const b = 20;" },
                { path: "b.ts", oldText: "export const c = 3;", newText: "export const c = {" },
              ],
            },
            ctx,
          )
          .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
        assert.isTrue(atomicFail.isError);
        const aContent = yield* fs.readFileString(path.join(workspace, "a.ts"));
        assert.include(aContent, "export const b = 2;");
        assert.isAbove(modified.length, 0);
      }).pipe(Effect.provide(baseLayer)),
  );

  it.effect("glob_files, grep_search, and buildRepoSkeleton index workspace symbols", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-search-" });
      yield* fs.makeDirectory(path.join(workspace, "src"), { recursive: true });
      yield* fs.writeFileString(
        path.join(workspace, "src", "engine.ts"),
        "export interface EngineConfig { name: string }\nexport function bootEngine() {\n  return 'ok';\n}\n",
      );
      const spawner = makeMockSpawner(() => ({ exitCode: 0 }));
      const ctx = makeToolContext(workspace, []);

      const globRes = yield* globFilesTool
        .execute({ pattern: "**/*.ts" }, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.include(globRes.output, "src/engine.ts");

      const grepRes = yield* grepSearchTool
        .execute({ pattern: "bootEngine" }, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.include(grepRes.output, "src/engine.ts:2:");

      const skeleton = yield* buildRepoSkeleton({ cwd: workspace });
      assert.isTrue(skeleton.ok);
      if (skeleton.ok) {
        assert.include(skeleton.skeleton, "src/engine.ts");
        assert.include(skeleton.skeleton, "bootEngine");
      }
    }).pipe(Effect.provide(baseLayer)),
  );

  it.effect("run_command streams ONLY via command_output.delta and prunes noisy output tails", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-shell-" });
      const events: Array<ProviderAdapter.ProviderAdapterV2Event> = [];
      let recordedCheckPassed: boolean | undefined;
      const ctx = makeToolContext(workspace, events, {
        onCheckCompleted: (check) => {
          recordedCheckPassed = check.passed;
        },
      });

      const spawner = makeMockSpawner(() => ({
        stdout: ["line 1 stdout\n", "line 2 stdout\n"],
        stderr: ["warn stderr\n"],
        exitCode: 0,
      }));

      const res = yield* runCommandTool
        .execute({ command: "bun test" }, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.isFalse(res.isError);
      assert.isTrue(recordedCheckPassed);

      const deltaEvents = events.filter((e) => e.type === "command_output.delta");
      const itemUpdatedEvents = events.filter((e) => e.type === "turn_item.updated");
      assert.isAtLeast(deltaEvents.length, 3);
      assert.strictEqual(itemUpdatedEvents.length, 0);

      const bigLog = Array.from({ length: 1_500 }, (_, i) => `row ${i + 1}`).join("\n");
      const pruned = pruneShellOutputTail(bigLog, 0);
      assert.include(pruned, "omitted");
      assert.include(pruned, "row 1500");
    }).pipe(Effect.provide(baseLayer)),
  );

  it.effect("git tools and submit_plan emit structured outputs cleanly", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-git-" });
      const events: Array<ProviderAdapter.ProviderAdapterV2Event> = [];
      const ctx = makeToolContext(workspace, events);
      const spawner = makeMockSpawner((cmd) => {
        if (cmd.args[0] === "status") return { stdout: [" M src/index.ts\n"], exitCode: 0 };
        if (cmd.args[0] === "diff") return { stdout: ["+const x = 1;\n"], exitCode: 0 };
        return { stdout: ["abc123 feat: init\n"], exitCode: 0 };
      });

      const statusRes = yield* gitStatusTool
        .execute({}, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.include(statusRes.output, "M src/index.ts");
      const diffRes = yield* gitDiffTool
        .execute({}, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.include(diffRes.output, "+const x = 1;");
      const logRes = yield* gitLogTool
        .execute({ limit: 5 }, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.include(logRes.output, "abc123");

      const planRes = yield* submitPlanTool
        .execute(
          {
            kind: "todo_list",
            explanation: "Implement feature X cleanly",
            steps: [
              { text: "Update handler", status: "running" },
              { text: "Run tests", status: "pending" },
            ],
          },
          ctx,
        )
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.isUndefined(planRes.isError);
      const planEvent = events.find((e) => e.type === "plan.updated");
      assert.isDefined(planEvent);
    }).pipe(Effect.provide(baseLayer)),
  );

  it.effect("MCP bridge discovers tools and degrades gracefully when server is unreachable", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-mcp-" });
      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      const threadId = ThreadId.make("thread-mcp-1");
      const authHeader = "Bearer test-secret-token";
      yield* mcpSessions.set({
        environmentId: EnvironmentId.make("env-1"),
        threadId,
        providerSessionId: "psess-mcp-1",
        providerInstanceId: TEST_INSTANCE_ID,
        endpoint: "http://127.0.0.1:49999/mcp",
        authorizationHeader: authHeader,
        browserToolsAvailable: false,
      });

      const unreachableFetch: McpFetchLike = async () => {
        throw new Error("ECONNREFUSED");
      };

      const unreachable = yield* loadMcpBridgeTools({
        threadId,
        enabled: true,
        fetchImpl: unreachableFetch,
      });
      assert.isFalse(unreachable.connected);
      assert.strictEqual(unreachable.tools.length, 0);
      assert.include(unreachable.warning ?? "", "unreachable");

      let sawApproval = false;
      const reachableFetch: McpFetchLike = async (_url, init) => {
        assert.strictEqual(
          init?.headers && (init.headers as Record<string, string>)["authorization"],
          authHeader,
        );
        const bodyStr = typeof init?.body === "string" ? init.body : "{}";
        const payload = JSON.parse(bodyStr) as { id?: number; method: string };
        if (payload.method === "initialize") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: payload.id,
              result: { protocolVersion: "2025-06-18" },
            }),
            {
              status: 200,
              headers: { "content-type": "application/json", "mcp-session-id": "mcp-1" },
            },
          );
        }
        if (payload.method === "notifications/initialized") {
          return new Response(null, { status: 202 });
        }
        if (payload.method === "tools/list") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: payload.id,
              result: {
                tools: [
                  {
                    name: "list_tasks",
                    description: "Read tasks",
                    inputSchema: { type: "object", properties: {} },
                    annotations: { readOnlyHint: true },
                  },
                  {
                    name: "create_task",
                    description: "Write task",
                    inputSchema: { type: "object", properties: { title: { type: "string" } } },
                    annotations: { readOnlyHint: false },
                  },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: payload.id,
            result: { content: [{ type: "text", text: "mcp ok" }], isError: false },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      };

      const reachable = yield* loadMcpBridgeTools({
        threadId,
        enabled: true,
        fetchImpl: reachableFetch,
      });
      assert.isTrue(reachable.connected);
      assert.strictEqual(reachable.tools.length, 2);

      const spawner = makeMockSpawner(() => ({ exitCode: 0 }));
      const events: Array<ProviderAdapter.ProviderAdapterV2Event> = [];
      const ctx = makeToolContext(workspace, events, {
        permissionGate: {
          authorize: () =>
            Effect.sync(() => {
              sawApproval = true;
              return { allowed: true as const };
            }),
        },
      });

      const readTool = reachable.tools.find(
        (t) => t.definition.name === "mcp__thesubject__list_tasks",
      );
      const writeTool = reachable.tools.find(
        (t) => t.definition.name === "mcp__thesubject__create_task",
      );
      assert.isDefined(readTool);
      assert.isDefined(writeTool);

      const r1 = yield* readTool!
        .execute({}, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.strictEqual(r1.output, "mcp ok");
      assert.isFalse(sawApproval);

      const r2 = yield* writeTool!
        .execute({ title: "Ship" }, ctx)
        .pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
      assert.strictEqual(r2.output, "mcp ok");
      assert.isTrue(sawApproval);
    }).pipe(Effect.provide(baseLayer)),
  );
});
