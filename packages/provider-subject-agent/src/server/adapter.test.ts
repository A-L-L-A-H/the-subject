import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  DEFAULT_SERVER_SETTINGS,
  MessageId,
  NodeId,
  ProjectId,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  ThreadId,
  type LlmRouterModelInfo,
  type OrchestrationV2AppThread,
} from "@thesubject/contracts";
import { computeLineHash } from "@thesubject/llm-router/agent/hashline";
import type {
  CanonicalChatRequest,
  CanonicalChatResponse,
  CanonicalFinishReason,
  CanonicalStreamChunk,
} from "@thesubject/llm-router/types";
import * as IdAllocator from "@thesubject/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import type * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import * as TestProviderHost from "@thesubject/provider-testing/TestProviderHost";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { SubjectAgentSettings } from "../settings.ts";
import { SUBJECT_AGENT_PROVIDER, makeSubjectAgentAdapterV2 } from "./adapter.ts";
import { SUBJECT_AGENT_SETUP_PATH, probeSubjectAgentStatus } from "./driver.ts";
import {
  SubjectAgentRouterError,
  SubjectAgentRouterPort,
  SubjectAgentSessionPort,
  inMemorySessionPortLayer,
  type SubjectAgentExecutionTruthInput,
  type SubjectAgentRouterCallOptions,
} from "./routerPort.ts";
import { makeSubjectAgentTextGeneration } from "./textGeneration.ts";

const encoder = new TextEncoder();
const decodeSubjectAgentSettings = Schema.decodeSync(SubjectAgentSettings);
const DEFAULT_SETTINGS = decodeSubjectAgentSettings({});
const VERIFY_SETTINGS = decodeSubjectAgentSettings({ verifyCommand: "bun test" });
const TEST_INSTANCE_ID = ProviderInstanceId.make("subjectAgent-default");

const SAMPLE_MODELS: ReadonlyArray<LlmRouterModelInfo> = [
  {
    id: "claude-sonnet-4-5",
    providerId: "anthropic",
    providerName: "Anthropic",
    protocol: "anthropic",
    locality: "remote",
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    isAutoAlias: false,
    isCombo: false,
  },
  {
    id: "auto/coding",
    providerId: "anthropic",
    providerName: "The Subject Router",
    protocol: "anthropic",
    locality: "remote",
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    isAutoAlias: true,
    isCombo: false,
  },
  {
    id: "auto/reasoning",
    providerId: "anthropic",
    providerName: "The Subject Router",
    protocol: "anthropic",
    locality: "remote",
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    isAutoAlias: true,
    isCombo: false,
  },
  {
    id: "auto/fast",
    providerId: "openai",
    providerName: "The Subject Router",
    protocol: "openai-compatible",
    locality: "remote",
    contextWindow: 128_000,
    maxOutputTokens: 8_192,
    isAutoAlias: true,
    isCombo: false,
  },
];

function toolCallChunks(
  index: number,
  id: string,
  name: string,
  args: Record<string, unknown>,
): ReadonlyArray<CanonicalStreamChunk> {
  return [
    { type: "tool_call_start", index, id, name },
    { type: "tool_call_delta", index, id, argumentsDelta: JSON.stringify(args) },
    { type: "tool_call_end", index, id },
  ];
}

function endChunk(finishReason: CanonicalFinishReason = "stop"): CanonicalStreamChunk {
  return { type: "message_end", finishReason };
}

function makeChatResponse(content: string): CanonicalChatResponse {
  return {
    id: "resp-1",
    model: "auto/fast",
    message: { role: "assistant", content },
    finishReason: "stop",
    usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
  };
}

function makeUserMessage(id: string, text: string): ProviderAdapter.ProviderAdapterV2TurnMessage {
  return {
    messageId: MessageId.make(id),
    text,
    attachments: [],
    createdBy: "user",
    creationSource: "web",
  };
}

function makeAppThread(
  threadId: ThreadId,
  cwd: string,
  now: DateTime.Utc,
  policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy,
): OrchestrationV2AppThread {
  return {
    id: threadId,
    projectId: ProjectId.make("proj-test"),
    title: "Test Thread",
    providerInstanceId: TEST_INSTANCE_ID,
    modelSelection: { instanceId: TEST_INSTANCE_ID, model: "auto/coding" },
    runtimeMode: policy.runtimeMode,
    interactionMode: policy.interactionMode,
    branch: null,
    worktreePath: cwd,
    activeProviderThreadId: null,
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: threadId,
    },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "web",
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    lastVisitedAt: null,
    deletedAt: null,
    settledOverride: null,
    settledAt: null,
  };
}

function makeTestInfra(options: {
  readonly routerImpl: (typeof SubjectAgentRouterPort)["Service"];
  readonly commandHandler?: (command: ChildProcess.StandardCommand) => {
    readonly stdout?: ReadonlyArray<string>;
    readonly stderr?: ReadonlyArray<string>;
    readonly exitCode?: number;
  };
}) {
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      assert.isTrue(ChildProcess.isStandardCommand(command));
      if (!ChildProcess.isStandardCommand(command)) {
        return yield* Effect.die("Expected StandardCommand");
      }
      const outcome = options.commandHandler?.(command) ?? { stdout: ["ok\n"], exitCode: 0 };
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

  return Layer.mergeAll(
    TestProviderHost.layer({ settings: DEFAULT_SERVER_SETTINGS, runBackgroundWork: false }),
    IdAllocator.layer,
    McpProviderSessions.layer,
    inMemorySessionPortLayer,
    Layer.succeed(SubjectAgentRouterPort, options.routerImpl),
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
  ).pipe(Layer.provideMerge(NodeServices.layer));
}

function collectEventsUntilTerminal(runtime: ProviderAdapter.ProviderAdapterV2SessionRuntime) {
  return Effect.gen(function* () {
    const queue = yield* Queue.unbounded<ProviderAdapter.ProviderAdapterV2Event>();
    const fiber = yield* Stream.runForEach(runtime.events, (event) =>
      Queue.offer(queue, event),
    ).pipe(Effect.forkChild);

    const waitUntil = Effect.fnUntraced(function* (
      predicate: (event: ProviderAdapter.ProviderAdapterV2Event) => boolean,
    ) {
      const collected: Array<ProviderAdapter.ProviderAdapterV2Event> = [];
      let keepReading = true;
      while (keepReading) {
        const next = yield* Queue.take(queue);
        collected.push(next);
        if (predicate(next) || next.type === "turn.terminal") {
          keepReading = false;
        }
      }
      return collected;
    });

    return {
      awaitTerminal: () => waitUntil((event) => event.type === "turn.terminal"),
      waitUntil,
      fiber,
    };
  });
}

describe("SubjectAgentDriver, TextGeneration & AdapterV2", () => {
  it.effect("passive status probe reports ready vs needs_setup linking /settings/llm-router", () =>
    Effect.gen(function* () {
      const ready = yield* probeSubjectAgentStatus(DEFAULT_SETTINGS).pipe(
        Effect.provideService(SubjectAgentRouterPort, {
          listModels: () => Effect.succeed(SAMPLE_MODELS),
          chat: () => Effect.die("unused"),
          stream: () => Stream.empty,
          recordExecutionTruth: () => Effect.void,
        }),
      );
      assert.strictEqual(ready.probeStatus, "ready");
      assert.isAtLeast(ready.draft.models.length, 4);
      assert.strictEqual(ready.draft.status, "ready");

      const empty = yield* probeSubjectAgentStatus(DEFAULT_SETTINGS).pipe(
        Effect.provideService(SubjectAgentRouterPort, {
          listModels: () => Effect.succeed([]),
          chat: () => Effect.die("unused"),
          stream: () => Stream.empty,
          recordExecutionTruth: () => Effect.void,
        }),
      );
      assert.strictEqual(empty.probeStatus, "needs_setup");
      assert.strictEqual(empty.setupPath, SUBJECT_AGENT_SETUP_PATH);
      assert.strictEqual(empty.draft.setup?.documentationUrl, SUBJECT_AGENT_SETUP_PATH);

      const failed = yield* probeSubjectAgentStatus(DEFAULT_SETTINGS).pipe(
        Effect.provideService(SubjectAgentRouterPort, {
          listModels: () =>
            Effect.fail(
              new SubjectAgentRouterError({
                operation: "listModels",
                message: "no keys configured",
              }),
            ),
          chat: () => Effect.die("unused"),
          stream: () => Stream.empty,
          recordExecutionTruth: () => Effect.void,
        }),
      );
      assert.strictEqual(failed.probeStatus, "needs_setup");
      assert.strictEqual(failed.setupPath, "/settings/llm-router");
    }),
  );

  it.effect("textGeneration routes thread titles, branch names, and commits via auto/fast", () =>
    Effect.gen(function* () {
      const recordedModels: Array<string> = [];
      const textGenLayer = Layer.mergeAll(
        TestProviderHost.layer(),
        Layer.succeed(SubjectAgentRouterPort, {
          listModels: () => Effect.succeed(SAMPLE_MODELS),
          chat: (req) =>
            Effect.sync(() => {
              recordedModels.push(req.model);
              const lastMsg = req.messages[req.messages.length - 1];
              const promptText = typeof lastMsg?.content === "string" ? lastMsg.content : "";
              if (promptText.includes("Return a JSON object with keys: subject")) {
                return makeChatResponse('{"subject":"fix: resolve timeout","body":"Details here"}');
              }
              if (promptText.includes("Return a JSON object with key: branch")) {
                return makeChatResponse('{"branch":"fix/login-timeout"}');
              }
              return makeChatResponse('{"title":"Fix login timeout"}');
            }),
          stream: () => Stream.empty,
          recordExecutionTruth: () => Effect.void,
        }),
      ).pipe(Layer.provideMerge(NodeServices.layer));

      yield* Effect.gen(function* () {
        const textGen = yield* makeSubjectAgentTextGeneration(DEFAULT_SETTINGS);
        const modelSelection = { instanceId: TEST_INSTANCE_ID, model: "auto/coding" };

        const title = yield* textGen.generateThreadTitle({
          cwd: "/tmp/repo",
          message: "Please fix the login timeout bug",
          modelSelection,
        });
        assert.strictEqual(title.title, "Fix login timeout");

        const branch = yield* textGen.generateBranchName({
          cwd: "/tmp/repo",
          message: "Fix login timeout",
          modelSelection,
        });
        assert.strictEqual(branch.branch, "fix/login-timeout");

        const commit = yield* textGen.generateCommitMessage({
          cwd: "/tmp/repo",
          branch: "main",
          stagedSummary: "M src/auth.ts",
          stagedPatch: "+timeout = 5000",
          modelSelection,
        });
        assert.strictEqual(commit.subject, "fix: resolve timeout");
        assert.deepStrictEqual(recordedModels, ["auto/fast", "auto/fast", "auto/fast"]);
      }).pipe(Effect.provide(textGenLayer));
    }),
  );

  it.effect("enforces Plan mode read-only isolation and emits plan.updated via submit_plan", () =>
    Effect.gen(function* () {
      let step = 0;
      const toolResultsObserved: Array<string> = [];
      const infra = makeTestInfra({
        routerImpl: {
          listModels: () => Effect.succeed(SAMPLE_MODELS),
          chat: () => Effect.die("unused"),
          recordExecutionTruth: () => Effect.void,
          stream: (req) => {
            step += 1;
            for (const m of req.messages) {
              if (m.role === "tool" && typeof m.content === "string") {
                toolResultsObserved.push(m.content);
              }
            }
            if (step === 1) {
              return Stream.fromIterable<CanonicalStreamChunk>([
                ...toolCallChunks(0, "tc-write", "write_file", {
                  path: "app.ts",
                  content: "export const x = 2;",
                }),
                ...toolCallChunks(1, "tc-plan", "submit_plan", {
                  kind: "todo_list",
                  explanation: "Refactor safely",
                  steps: [{ text: "Step 1", status: "pending" }],
                }),
                endChunk("tool_calls"),
              ]);
            }
            return Stream.fromIterable<CanonicalStreamChunk>([
              { type: "text_delta", delta: "Plan submitted." },
              endChunk("stop"),
            ]);
          },
        },
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const now = yield* DateTime.now;
          const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-plan-" });
          const target = path.join(workspace, "app.ts");
          yield* fs.writeFileString(target, "export const x = 1;\n");

          const threadId = ThreadId.make("thread-plan");
          const adapter = yield* makeSubjectAgentAdapterV2({
            instanceId: TEST_INSTANCE_ID,
            settings: DEFAULT_SETTINGS,
          });
          const policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy = {
            cwd: workspace,
            runtimeMode: "full-access",
            interactionMode: "plan",
          };
          const modelSelection = { instanceId: TEST_INSTANCE_ID, model: "auto/coding" };
          const runtime = yield* adapter.openSession({
            threadId,
            providerSessionId: ProviderSessionId.make("psess-plan"),
            modelSelection,
            runtimePolicy: policy,
          });
          const collector = yield* collectEventsUntilTerminal(runtime);
          const pthread = yield* runtime.ensureThread({
            threadId,
            modelSelection,
            runtimePolicy: policy,
          });
          yield* runtime.startTurn({
            appThread: makeAppThread(threadId, workspace, now, policy),
            threadId,
            runId: RunId.make("run-plan"),
            runOrdinal: 1,
            attemptId: RunAttemptId.make("att-1"),
            rootNodeId: NodeId.make("node-root"),
            providerThread: pthread,
            providerTurnOrdinal: 1,
            modelSelection,
            runtimePolicy: policy,
            message: makeUserMessage("msg-1", "Make a plan"),
          });
          const events = yield* collector.awaitTerminal();
          const planUpdated = events.find((e) => e.type === "plan.updated");
          assert.isDefined(planUpdated);
          assert.strictEqual(yield* fs.readFileString(target), "export const x = 1;\n");
          assert.isTrue(toolResultsObserved.some((msg) => msg.includes("blocked in Plan mode")));
        }),
      ).pipe(Effect.provide(infra));
    }),
  );

  it.effect(
    "Supervised mode emits declinable runtime_request.updated and honors full-access maxRuntimeMode clamping",
    () =>
      Effect.gen(function* () {
        let step = 0;
        const infra = makeTestInfra({
          routerImpl: {
            listModels: () => Effect.succeed(SAMPLE_MODELS),
            chat: () => Effect.die("unused"),
            recordExecutionTruth: () => Effect.void,
            stream: () => {
              step += 1;
              if (step === 1) {
                return Stream.fromIterable<CanonicalStreamChunk>([
                  ...toolCallChunks(0, "tc-edit-1", "edit_file", {
                    path: "mod.ts",
                    startRef: `1:${computeLineHash("export const v = 1;")}`,
                    replacement: "export const v = 2;",
                  }),
                  endChunk("tool_calls"),
                ]);
              }
              if (step === 2) {
                return Stream.fromIterable<CanonicalStreamChunk>([
                  ...toolCallChunks(0, "tc-edit-2", "edit_file", {
                    path: "mod.ts",
                    startRef: `1:${computeLineHash("export const v = 1;")}`,
                    replacement: "export const v = 3;",
                  }),
                  endChunk("tool_calls"),
                ]);
              }
              return Stream.fromIterable<CanonicalStreamChunk>([
                { type: "text_delta", delta: "Done." },
                endChunk("stop"),
              ]);
            },
          },
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const now = yield* DateTime.now;
            const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-sup-" });
            const target = path.join(workspace, "mod.ts");
            yield* fs.writeFileString(target, "export const v = 1;\n");

            const threadId = ThreadId.make("thread-sup");
            const adapter = yield* makeSubjectAgentAdapterV2({
              instanceId: TEST_INSTANCE_ID,
              settings: DEFAULT_SETTINGS,
            });
            const policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy = {
              cwd: workspace,
              runtimeMode: "full-access",
              maxRuntimeMode: "approval-required",
              interactionMode: "default",
            };
            const modelSelection = { instanceId: TEST_INSTANCE_ID, model: "auto/coding" };
            const runtime = yield* adapter.openSession({
              threadId,
              providerSessionId: ProviderSessionId.make("psess-sup"),
              modelSelection,
              runtimePolicy: policy,
            });
            const collector = yield* collectEventsUntilTerminal(runtime);
            const pthread = yield* runtime.ensureThread({
              threadId,
              modelSelection,
              runtimePolicy: policy,
            });
            yield* runtime.startTurn({
              appThread: makeAppThread(threadId, workspace, now, policy),
              threadId,
              runId: RunId.make("run-sup"),
              runOrdinal: 1,
              attemptId: RunAttemptId.make("att-1"),
              rootNodeId: NodeId.make("node-root"),
              providerThread: pthread,
              providerTurnOrdinal: 1,
              modelSelection,
              runtimePolicy: policy,
              message: makeUserMessage("msg-1", "Update v"),
            });

            const batch1 = yield* collector.waitUntil(
              (e) => e.type === "turn_item.updated" && e.turnItem.type === "approval_request",
            );
            const approvalItem1 = batch1.find(
              (e) => e.type === "turn_item.updated" && e.turnItem.type === "approval_request",
            );
            assert.isDefined(approvalItem1);
            if (
              approvalItem1?.type === "turn_item.updated" &&
              approvalItem1.turnItem.type === "approval_request"
            ) {
              assert.include(approvalItem1.turnItem.prompt ?? "", "+export const v = 2;");
            }
            const req1 = batch1.find(
              (e) => e.type === "runtime_request.updated" && e.runtimeRequest.status === "pending",
            );
            assert.isDefined(req1);
            if (req1?.type === "runtime_request.updated") {
              yield* runtime.respondToRuntimeRequest({
                requestId: req1.runtimeRequest.id,
                decision: "decline",
              });
            }

            const batch2 = yield* collector.waitUntil(
              (e) => e.type === "runtime_request.updated" && e.runtimeRequest.status === "pending",
            );
            const req2 = batch2.find(
              (e) => e.type === "runtime_request.updated" && e.runtimeRequest.status === "pending",
            );
            assert.isDefined(req2);
            if (req2?.type === "runtime_request.updated") {
              yield* runtime.respondToRuntimeRequest({
                requestId: req2.runtimeRequest.id,
                decision: "accept",
              });
            }

            yield* collector.awaitTerminal();
            assert.include(yield* fs.readFileString(target), "export const v = 3;");
          }),
        ).pipe(Effect.provide(infra));
      }),
  );

  it.effect(
    "runs Green-Anchor Latch, Early-Stop Oracle, Cascade-on-Red escalation, and Execution Truth recording",
    () =>
      Effect.gen(function* () {
        const modelsSeen: Array<string> = [];
        const truthReports: Array<SubjectAgentExecutionTruthInput> = [];
        let verifyCalls = 0;
        let step = 0;
        let sawPdrDigest = false;

        const infra = makeTestInfra({
          commandHandler: () => {
            verifyCalls += 1;
            return verifyCalls === 1
              ? { stderr: ["AssertionError: expected 5 got 1\n"], exitCode: 1 }
              : { stdout: ["1 passed\n"], exitCode: 0 };
          },
          routerImpl: {
            listModels: () => Effect.succeed(SAMPLE_MODELS),
            chat: () => Effect.die("unused"),
            recordExecutionTruth: (truth) =>
              Effect.sync(() => {
                truthReports.push(truth);
              }),
            stream: (req) => {
              step += 1;
              modelsSeen.push(req.model);
              if (step === 1) {
                return Stream.fromIterable<CanonicalStreamChunk>([
                  { type: "thinking_delta", delta: "Inspecting and fixing add." },
                  ...toolCallChunks(0, "tc-fix-1", "edit_file", {
                    path: "calc.ts",
                    oldText: "a - b",
                    newText: "a + b",
                  }),
                  endChunk("tool_calls"),
                ]);
              }
              if (step === 2) {
                // Model tries to stop without verifying; Green-Anchor Latch runs verifyCommand (fails)
                // -> records failed truth, injects PDR Failure Digest, and escalates step 3 to auto/reasoning.
                return Stream.fromIterable<CanonicalStreamChunk>([
                  { type: "text_delta", delta: "All done!" },
                  endChunk("stop"),
                ]);
              }
              if (step === 3) {
                sawPdrDigest = req.messages.some(
                  (m) =>
                    typeof m.content === "string" &&
                    m.content.includes("## Diagnostics") &&
                    m.content.includes("## Remediation"),
                );
                return Stream.fromIterable<CanonicalStreamChunk>([
                  ...toolCallChunks(0, "tc-verify-2", "run_command", { command: "bun test" }),
                  endChunk("tool_calls"),
                ]);
              }
              return Stream.fromIterable<CanonicalStreamChunk>([
                { type: "text_delta", delta: "Fixed and verified green." },
                endChunk("stop"),
              ]);
            },
          },
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const now = yield* DateTime.now;
            const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-green-" });
            const target = path.join(workspace, "calc.ts");
            yield* fs.writeFileString(
              target,
              "export const add = (a: number, b: number) => a - b;\n",
            );

            const threadId = ThreadId.make("thread-green");
            const adapter = yield* makeSubjectAgentAdapterV2({
              instanceId: TEST_INSTANCE_ID,
              settings: VERIFY_SETTINGS,
            });
            const policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy = {
              cwd: workspace,
              runtimeMode: "full-access",
              interactionMode: "default",
            };
            const modelSelection = { instanceId: TEST_INSTANCE_ID, model: "auto/coding" };
            const runtime = yield* adapter.openSession({
              threadId,
              providerSessionId: ProviderSessionId.make("psess-green"),
              modelSelection,
              runtimePolicy: policy,
            });
            const collector = yield* collectEventsUntilTerminal(runtime);
            const pthread = yield* runtime.ensureThread({
              threadId,
              modelSelection,
              runtimePolicy: policy,
            });
            yield* runtime.startTurn({
              appThread: makeAppThread(threadId, workspace, now, policy),
              threadId,
              runId: RunId.make("run-green"),
              runOrdinal: 1,
              attemptId: RunAttemptId.make("att-1"),
              rootNodeId: NodeId.make("node-root"),
              providerThread: pthread,
              providerTurnOrdinal: 1,
              modelSelection,
              runtimePolicy: policy,
              message: makeUserMessage("msg-1", "Fix add"),
            });
            const events = yield* collector.awaitTerminal();
            const terminal = events.find((e) => e.type === "turn.terminal");
            assert.strictEqual(
              terminal?.type === "turn.terminal" ? terminal.status : null,
              "completed",
            );
            assert.strictEqual(modelsSeen[0], "auto/coding");
            assert.strictEqual(modelsSeen[2], "auto/reasoning");
            assert.isTrue(sawPdrDigest);
            assert.strictEqual(truthReports.length, 2);
            assert.isFalse(truthReports[0]?.passed);
            assert.strictEqual(truthReports[0]?.providerModelKey, "auto/coding");
            assert.isTrue(truthReports[1]?.passed);
            assert.strictEqual(truthReports[1]?.providerModelKey, "auto/reasoning");
          }),
        ).pipe(Effect.provide(infra));
      }),
  );

  it.effect(
    "supports parallel tools, native /compact, usage_limit classification, forkThread, and rollbackThread",
    () =>
      Effect.gen(function* () {
        const requests: Array<CanonicalChatRequest> = [];
        let turnCall = 0;

        const infra = makeTestInfra({
          routerImpl: {
            listModels: () => Effect.succeed(SAMPLE_MODELS),
            chat: () => Effect.succeed(makeChatResponse("Compacted summary of turn 1.")),
            recordExecutionTruth: () => Effect.void,
            stream: (req, _opts?: SubjectAgentRouterCallOptions) => {
              requests.push(req);
              turnCall += 1;
              if (turnCall === 1) {
                return Stream.fromIterable<CanonicalStreamChunk>([
                  ...toolCallChunks(0, "p1", "read_file", { path: "one.txt" }),
                  ...toolCallChunks(1, "p2", "read_file", { path: "two.txt" }),
                  endChunk("tool_calls"),
                ]);
              }
              if (turnCall === 2) {
                return Stream.fromIterable<CanonicalStreamChunk>([
                  {
                    type: "usage",
                    usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 },
                  },
                  { type: "text_delta", delta: "Read both files." },
                  endChunk("stop"),
                ]);
              }
              if (turnCall === 3) {
                return Stream.fail(
                  new SubjectAgentRouterError({
                    operation: "stream",
                    message: "Daily quota exhausted",
                    category: "daily_quota",
                    httpStatus: 429,
                    resetAt: "2026-12-03T00:00:00.000Z",
                  }),
                );
              }
              return Stream.fromIterable<CanonicalStreamChunk>([
                { type: "text_delta", delta: "Completed." },
                endChunk("stop"),
              ]);
            },
          },
        });

        yield* Effect.scoped(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const now = yield* DateTime.now;
            const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-misc-" });
            yield* fs.writeFileString(path.join(workspace, "one.txt"), "one\n");
            yield* fs.writeFileString(path.join(workspace, "two.txt"), "two\n");

            const threadId = ThreadId.make("thread-misc");
            const adapter = yield* makeSubjectAgentAdapterV2({
              instanceId: TEST_INSTANCE_ID,
              settings: DEFAULT_SETTINGS,
            });
            const sessionPort = yield* SubjectAgentSessionPort;
            const policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy = {
              cwd: workspace,
              runtimeMode: "full-access",
              interactionMode: "default",
            };
            const modelSelection = { instanceId: TEST_INSTANCE_ID, model: "auto/coding" };
            const appThread = makeAppThread(threadId, workspace, now, policy);
            const runtime = yield* adapter.openSession({
              threadId,
              providerSessionId: ProviderSessionId.make("psess-misc"),
              modelSelection,
              runtimePolicy: policy,
            });
            const collector = yield* collectEventsUntilTerminal(runtime);
            const pthread = yield* runtime.ensureThread({
              threadId,
              modelSelection,
              runtimePolicy: policy,
            });

            yield* runtime.startTurn({
              appThread,
              threadId,
              runId: RunId.make("run-1"),
              runOrdinal: 1,
              attemptId: RunAttemptId.make("att-1"),
              rootNodeId: NodeId.make("node-1"),
              providerThread: pthread,
              providerTurnOrdinal: 1,
              modelSelection,
              runtimePolicy: policy,
              message: makeUserMessage("m-1", "Read both"),
            });
            const events1 = yield* collector.awaitTerminal();
            const t1 = events1.find((e) => e.type === "turn.terminal");
            assert.strictEqual(t1?.type === "turn.terminal" ? t1.status : null, "completed");

            const forked = yield* runtime.forkThread({
              sourceProviderThread: pthread,
              targetThreadId: ThreadId.make("thread-fork"),
            });
            const forkedSnap = yield* runtime.readThreadSnapshot({ providerThread: forked });
            assert.isAtLeast(forkedSnap.messages.length, 2);

            assert.isDefined(runtime.compactThread);
            yield* runtime.compactThread!({
              appThread,
              threadId,
              runId: RunId.make("run-compact"),
              runOrdinal: 2,
              attemptId: RunAttemptId.make("att-2"),
              rootNodeId: NodeId.make("node-2"),
              providerThread: pthread,
              providerTurnOrdinal: 2,
              modelSelection,
              runtimePolicy: policy,
              message: makeUserMessage("m-c", "/compact"),
            });
            yield* collector.awaitTerminal();
            const afterCompact = yield* sessionPort.getThread(pthread.id);
            assert.strictEqual(afterCompact?.compactedSummary, "Compacted summary of turn 1.");

            yield* runtime.startTurn({
              appThread,
              threadId,
              runId: RunId.make("run-3"),
              runOrdinal: 3,
              attemptId: RunAttemptId.make("att-3"),
              rootNodeId: NodeId.make("node-3"),
              providerThread: pthread,
              providerTurnOrdinal: 3,
              modelSelection,
              runtimePolicy: policy,
              message: makeUserMessage("m-3", "Trigger quota"),
            });
            const events3 = yield* collector.awaitTerminal();
            const terminal3 = events3.find((e) => e.type === "turn.terminal");
            assert.strictEqual(
              terminal3?.type === "turn.terminal" ? terminal3.status : null,
              "failed",
            );
            assert.strictEqual(
              terminal3?.type === "turn.terminal" ? terminal3.failure?.class : null,
              "usage_limit",
            );
            assert.strictEqual(
              terminal3?.type === "turn.terminal" ? terminal3.failure?.resetAt : null,
              "2026-12-03T00:00:00.000Z",
            );

            const rolled = yield* runtime.rollbackThread({
              providerThread: pthread,
              providerThreadTurns: [],
              target: {
                type: "provider_turn",
                appRunOrdinal: 1,
                providerTurn: {
                  id: ProviderTurnId.make("pturn-rollback-1"),
                  providerThreadId: pthread.id,
                  nodeId: NodeId.make("node-1"),
                  runAttemptId: RunAttemptId.make("att-1"),
                  nativeTurnRef: {
                    driver: SUBJECT_AGENT_PROVIDER,
                    nativeId: "t1",
                    strength: "strong",
                  },
                  ordinal: 1,
                  status: "completed",
                  startedAt: pthread.createdAt,
                  completedAt: pthread.createdAt,
                },
                checkpointId: "cp-1" as never,
              },
            });
            assert.strictEqual(rolled.providerThread.id, pthread.id);
            assert.isAtLeast(requests.length, 3);
          }),
        ).pipe(Effect.provide(infra));
      }),
  );

  it.effect("interrupts active turn + running subagent cleanly and handles steerTurn", () =>
    Effect.gen(function* () {
      const subagentStarted = yield* Deferred.make<void>();
      const gateStream = yield* Deferred.make<void>();
      const steerQueued = yield* Deferred.make<void>();
      let streamCalls = 0;
      const steeredInputs: Array<string> = [];

      const infra = makeTestInfra({
        routerImpl: {
          listModels: () => Effect.succeed(SAMPLE_MODELS),
          recordExecutionTruth: () => Effect.void,
          chat: Effect.fn("TestRouter.chat")(function* () {
            yield* Deferred.succeed(subagentStarted, undefined).pipe(Effect.ignore);
            return yield* Deferred.await(gateStream).pipe(Effect.as(makeChatResponse("sub done")));
          }),
          stream: (req) => {
            streamCalls += 1;
            for (const msg of req.messages) {
              if (typeof msg.content === "string" && msg.content.includes("steer now")) {
                steeredInputs.push(msg.content);
              }
            }
            if (streamCalls === 1) {
              return Stream.fromIterable<CanonicalStreamChunk>([
                ...toolCallChunks(0, "sub-call-1", "spawn_subagent", {
                  title: "Scout",
                  prompt: "Inspect repo",
                }),
                endChunk("tool_calls"),
              ]);
            }
            if (streamCalls === 2) {
              return Stream.fromIterable<CanonicalStreamChunk>([
                ...toolCallChunks(0, "list-1", "list_dir", { path: "." }),
              ]).pipe(
                Stream.concat(
                  Stream.fromEffect(
                    Deferred.await(steerQueued).pipe(Effect.as(endChunk("tool_calls"))),
                  ),
                ),
              );
            }
            return Stream.fromIterable<CanonicalStreamChunk>([
              { type: "text_delta", delta: "Steer observed." },
              endChunk("stop"),
            ]);
          },
        },
      });

      yield* Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const now = yield* DateTime.now;
          const workspace = yield* fs.makeTempDirectoryScoped({ prefix: "sa-int-" });
          const threadId = ThreadId.make("thread-int2");
          const adapter = yield* makeSubjectAgentAdapterV2({
            instanceId: TEST_INSTANCE_ID,
            settings: DEFAULT_SETTINGS,
          });
          const policy: ProviderAdapter.ProviderAdapterV2RuntimePolicy = {
            cwd: workspace,
            runtimeMode: "full-access",
            interactionMode: "default",
          };
          const modelSelection = { instanceId: TEST_INSTANCE_ID, model: "auto/coding" };
          const appThread = makeAppThread(threadId, workspace, now, policy);
          const runtime = yield* adapter.openSession({
            threadId,
            providerSessionId: ProviderSessionId.make("psess-int2"),
            modelSelection,
            runtimePolicy: policy,
          });
          const collector = yield* collectEventsUntilTerminal(runtime);
          const pthread = yield* runtime.ensureThread({
            threadId,
            modelSelection,
            runtimePolicy: policy,
          });

          yield* runtime.startTurn({
            appThread,
            threadId,
            runId: RunId.make("run-int"),
            runOrdinal: 1,
            attemptId: RunAttemptId.make("att-1"),
            rootNodeId: NodeId.make("node-root"),
            providerThread: pthread,
            providerTurnOrdinal: 1,
            modelSelection,
            runtimePolicy: policy,
            message: makeUserMessage("m-int", "Spawn subagent"),
          });

          const eventsBeforeInt = yield* collector.waitUntil(
            (e) => e.type === "provider_turn.updated",
          );
          const turnEvt = eventsBeforeInt.find((e) => e.type === "provider_turn.updated");
          assert.isDefined(turnEvt);
          yield* Deferred.await(subagentStarted);
          if (turnEvt?.type === "provider_turn.updated") {
            yield* runtime.interruptTurn({
              providerThread: pthread,
              providerTurnId: turnEvt.providerTurn.id,
            });
          }
          const finalEvents = yield* collector.awaitTerminal();
          const terminal = finalEvents.find((e) => e.type === "turn.terminal");
          assert.strictEqual(
            terminal?.type === "turn.terminal" ? terminal.status : null,
            "interrupted",
          );

          yield* runtime.startTurn({
            appThread,
            threadId,
            runId: RunId.make("run-steer"),
            runOrdinal: 2,
            attemptId: RunAttemptId.make("att-2"),
            rootNodeId: NodeId.make("node-root-2"),
            providerThread: pthread,
            providerTurnOrdinal: 2,
            modelSelection,
            runtimePolicy: policy,
            message: makeUserMessage("m-steer", "Start steer"),
          });
          const stepEvents = yield* collector.waitUntil((e) => e.type === "provider_turn.updated");
          const steerTurnEvt = stepEvents.find((e) => e.type === "provider_turn.updated");
          if (steerTurnEvt?.type === "provider_turn.updated") {
            yield* runtime.steerTurn({
              threadId,
              runId: RunId.make("run-steer"),
              providerThread: pthread,
              providerTurnId: steerTurnEvt.providerTurn.id,
              message: makeUserMessage("m-steer-msg", "Please steer now"),
            });
          }
          yield* Deferred.succeed(steerQueued, undefined);
          const steerFinal = yield* collector.awaitTerminal();
          const steerTerminal = steerFinal.find((e) => e.type === "turn.terminal");
          assert.strictEqual(
            steerTerminal?.type === "turn.terminal" ? steerTerminal.status : null,
            "completed",
          );
          assert.isAbove(steeredInputs.length, 0);
        }),
      ).pipe(Effect.provide(infra));
    }),
  );
});
