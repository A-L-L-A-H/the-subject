import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS } from "@thesubject/contracts";
import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import * as TestProviderHost from "@thesubject/provider-testing/TestProviderHost";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import {
  formatSubjectAgentHelp,
  parseSubjectAgentCliArgs,
  runSubjectAgentHeadless,
} from "./cli.ts";
import { makeHttpSubjectAgentRouterPort } from "./server/httpRouterPort.ts";

describe("subject-agent headless CLI", () => {
  it("parses both 'agent run ...' and 'run ...' invocations cleanly", () => {
    const parsed = parseSubjectAgentCliArgs([
      "agent",
      "run",
      "--cwd",
      "/tmp/repo",
      "--prompt",
      "Check status",
      "--tier",
      "deep",
      "--json",
    ]);
    assert.strictEqual(parsed.subcommand, "run");
    assert.strictEqual(parsed.prompt, "Check status");
    assert.strictEqual(parsed.tier, "deep");
    assert.strictEqual(parsed.json, true);
    assert.isTrue(formatSubjectAgentHelp().includes("subject-agent agent run"));
  });

  it.effect("executes a multi-step tool loop reading a workspace file via mocked HTTP router", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tmpDir = yield* fs.makeTempDirectoryScoped({ prefix: "subject-cli-test-" });
      yield* fs.writeFileString(path.join(tmpDir, "hello.txt"), "world-from-file\n");

      let turn = 0;
      const routerLayer = makeHttpSubjectAgentRouterPort({
        fetchImpl: async () => {
          turn += 1;
          if (turn === 1) {
            return new Response(
              JSON.stringify({
                id: "turn-1",
                model: "group/never-stuck",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      role: "assistant",
                      content: "",
                      tool_calls: [
                        {
                          id: "call_read",
                          type: "function",
                          function: { name: "read_file", arguments: '{"path":"hello.txt"}' },
                        },
                      ],
                    },
                  },
                ],
                usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
              }),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify({
              id: "turn-2",
              model: "group/never-stuck",
              choices: [
                {
                  finish_reason: "stop",
                  message: { role: "assistant", content: "Read complete: world-from-file" },
                },
              ],
              usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
            }),
            { status: 200 },
          );
        },
      });

      const layer = Layer.mergeAll(
        routerLayer,
        TestProviderHost.layer({
          cwd: tmpDir,
          settings: DEFAULT_SERVER_SETTINGS,
          runBackgroundWork: false,
        }),
        McpProviderSessions.layer,
      ).pipe(Layer.provideMerge(NodeServices.layer));

      const result = yield* runSubjectAgentHeadless({
        cwd: tmpDir,
        prompt: "Read hello.txt",
        tier: "fast",
      }).pipe(Effect.provide(layer));

      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.steps, 2);
      assert.strictEqual(result.toolCalls, 1);
      assert.strictEqual(result.output, "Read complete: world-from-file");
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
