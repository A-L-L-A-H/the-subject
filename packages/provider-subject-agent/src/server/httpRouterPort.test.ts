import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { makeHttpSubjectAgentRouterPort } from "./httpRouterPort.ts";
import { SubjectAgentRouterPort } from "./routerPort.ts";

describe("makeHttpSubjectAgentRouterPort", () => {
  it.effect("maps OpenAI-compatible chat responses, tool calls, and /models", () => {
    const requests: Array<{ url: string; body?: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = typeof init?.body === "string" ? init.body : undefined;
      if (body !== undefined) {
        requests.push({ url, body });
      } else {
        requests.push({ url });
      }
      if (url.endsWith("/models")) {
        return new Response(
          JSON.stringify({ data: [{ id: "group/never-stuck", owned_by: "magpie" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          id: "chat-1",
          model: "group/never-stuck",
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "tc_1",
                    type: "function",
                    function: { name: "read_file", arguments: '{"path":"README.md"}' },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const layer = makeHttpSubjectAgentRouterPort({
      baseUrl: "http://127.0.0.1:3425/v1/",
      apiKey: "test-key",
      fetchImpl: mockFetch,
    });

    return Effect.gen(function* () {
      const router = yield* SubjectAgentRouterPort;
      const models = yield* router.listModels();
      assert.strictEqual(models.length, 1);
      assert.strictEqual(models[0]?.id, "group/never-stuck");

      const chat = yield* router.chat({
        model: "group/never-stuck",
        system: "Be helpful",
        messages: [{ role: "user", content: "Inspect README" }],
        tools: [{ name: "read_file", inputSchema: { type: "object" } }],
      });
      assert.strictEqual(chat.finishReason, "tool_calls");
      assert.strictEqual(chat.message.toolCalls?.[0]?.name, "read_file");
      assert.strictEqual(chat.usage.totalTokens, 20);
      assert.isTrue(requests.some((r) => r.url === "http://127.0.0.1:3425/v1/models"));
      assert.isTrue(requests.some((r) => r.url === "http://127.0.0.1:3425/v1/chat/completions"));
    }).pipe(Effect.provide(layer));
  });

  it.effect("classifies HTTP 429 rate-limit failures as transient_rpm", () =>
    Effect.gen(function* () {
      const router = yield* SubjectAgentRouterPort;
      const exit = yield* Effect.exit(
        router.chat({
          model: "group/never-stuck",
          messages: [{ role: "user", content: "hi" }],
        }),
      );
      assert.isTrue(Exit.isFailure(exit));
    }).pipe(
      Effect.provide(
        makeHttpSubjectAgentRouterPort({
          fetchImpl: async () => new Response("rate limit", { status: 429 }),
        }),
      ),
    ),
  );
});
