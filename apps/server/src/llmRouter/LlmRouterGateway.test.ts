// @effect-diagnostics nodeBuiltinImport:off -- Local mock upstream HTTP server binds on 127.0.0.1:0 for live gateway SSE/HTTP tests.
import * as NodeHttp from "node:http";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { expect, it } from "@effect/vitest";
import {
  AuthAccessReadScope,
  AuthOrchestrationOperateScope,
  AuthSessionId,
  type AuthEnvironmentScope,
} from "@thesubject/contracts";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as NetAddress from "effect/net/NetAddress";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import Migration0126 from "../persistence/Migrations/126_LlmRouter.ts";
import * as LlmRouterCredentials from "./LlmRouterCredentials.ts";
import * as LlmRouterHttp from "./LlmRouterHttp.ts";
import * as LlmRouterLoopbackServer from "./LlmRouterLoopbackServer.ts";
import * as LlmRouterOAuthService from "./LlmRouterOAuthService.ts";
import * as LlmRouterService from "./LlmRouterService.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

const UnknownRecord = Schema.Record(Schema.String, Schema.Unknown);
const decodeUnknownRecord = Schema.decodeUnknownEffect(UnknownRecord);

function makeInMemorySecretStoreLayer() {
  const map = new Map<string, Uint8Array>();
  return Layer.succeed(
    ServerSecretStore.ServerSecretStore,
    ServerSecretStore.ServerSecretStore.of({
      get: (name) => Effect.sync(() => Option.fromUndefinedOr(map.get(name))),
      set: (name, value) =>
        Effect.sync(() => {
          map.set(name, value);
        }),
      create: (name, value) =>
        Effect.sync(() => {
          map.set(name, value);
        }),
      getOrCreateRandom: () => Effect.die("unused"),
      remove: (name) =>
        Effect.sync(() => {
          map.delete(name);
        }),
    }),
  );
}

function buildRouterTestLayers() {
  const sqliteLayer = Layer.effectDiscard(Migration0126).pipe(
    Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
  );
  const storeLayer = LlmRouterStore.layer.pipe(Layer.provideMerge(sqliteLayer));
  const secretStoreLayer = makeInMemorySecretStoreLayer();
  const credentialsLayer = LlmRouterCredentials.layer.pipe(
    Layer.provideMerge(secretStoreLayer),
    Layer.provideMerge(NodeCrypto.layer),
  );
  const oauthLayer = LlmRouterOAuthService.layer.pipe(
    Layer.provideMerge(storeLayer),
    Layer.provideMerge(credentialsLayer),
    Layer.provideMerge(FetchHttpClient.layer),
    Layer.provideMerge(NodeCrypto.layer),
  );
  const routerLayer = LlmRouterService.layer.pipe(
    Layer.provideMerge(storeLayer),
    Layer.provideMerge(credentialsLayer),
    Layer.provideMerge(oauthLayer),
    Layer.provideMerge(FetchHttpClient.layer),
    Layer.provideMerge(NodeCrypto.layer),
  );
  const loopbackLayer = LlmRouterLoopbackServer.layer.pipe(
    Layer.provideMerge(routerLayer),
    Layer.provideMerge(storeLayer),
  );
  return Layer.mergeAll(
    storeLayer,
    credentialsLayer,
    oauthLayer,
    routerLayer,
    loopbackLayer,
    FetchHttpClient.layer,
  );
}

const withMockUpstreamServer = Effect.fn("test.withMockUpstream")(function* (
  handler: (input: {
    readonly path: string;
    readonly headers: Record<string, string | undefined>;
    readonly body: Record<string, unknown>;
  }) => {
    readonly status?: number;
    readonly headers?: Record<string, string>;
    readonly json?: unknown;
    readonly sseChunks?: ReadonlyArray<string>;
  },
) {
  const postRoute = HttpRouter.route(
    "POST",
    "*",
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest;
      const rawBody = yield* req.json.pipe(
        Effect.flatMap(decodeUnknownRecord),
        Effect.orElseSucceed((): Record<string, unknown> => ({})),
      );
      const result = handler({
        path: req.url,
        headers: req.headers as Record<string, string | undefined>,
        body: rawBody,
      });
      if (result.sseChunks) {
        return HttpServerResponse.stream(
          Stream.fromIterable(result.sseChunks).pipe(Stream.encodeText),
          {
            status: result.status ?? 200,
            contentType: "text/event-stream",
            headers: result.headers,
          },
        );
      }
      return HttpServerResponse.jsonUnsafe(result.json ?? {}, {
        status: result.status ?? 200,
        ...(result.headers ? { headers: result.headers } : {}),
      });
    }),
  );

  const modelsRoute = HttpRouter.route(
    "GET",
    "/v1/models",
    Effect.succeed(
      HttpServerResponse.jsonUnsafe({
        object: "list",
        data: [{ id: "mock-model-1" }],
      }),
    ),
  );

  const serverLayer = HttpRouter.serve(HttpRouter.addAll([postRoute, modelsRoute]), {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(
    Layer.provideMerge(
      NodeHttpServer.layer(() => NodeHttp.createServer(), {
        host: "127.0.0.1",
        port: 0,
      }),
    ),
  );
  const built = yield* Layer.build(serverLayer);
  const server = Context.get(built, HttpServer.HttpServer);
  const address = server.address as NetAddress.InetAddress;
  return `http://127.0.0.1:${address.port}`;
});

function executeHttp(client: HttpClient.HttpClient, req: HttpClientRequest.HttpClientRequest) {
  return client.execute(req).pipe(
    Effect.flatMap((res) =>
      res.text.pipe(
        Effect.map((text) => ({
          status: res.status,
          headers: res.headers,
          text,
        })),
      ),
    ),
  );
}

it.live(
  "serves /v1/models, /v1/chat/completions, /v1/responses, /v1/embeddings, /v1/messages (JSON + SSE) with reversible secret masking",
  () =>
    Effect.gen(function* () {
      const seenUpstreamBodies: Array<Record<string, unknown>> = [];
      const upstreamUrl = yield* withMockUpstreamServer(({ path, body }) => {
        seenUpstreamBodies.push({ path, body });
        if (path.endsWith("/v1/embeddings")) {
          return {
            json: {
              object: "list",
              model: String(body.model ?? "embed-1"),
              data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2, 0.3] }],
              usage: { prompt_tokens: 4, total_tokens: 4 },
            },
          };
        }
        if (path.endsWith("/v1/responses")) {
          if (body.stream === true) {
            return {
              sseChunks: [
                'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_1","model":"gpt-mock","status":"in_progress"}}\n\n',
                'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Resp "}\n\n',
                'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"stream"}\n\n',
                'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_1","model":"gpt-mock","status":"completed","usage":{"input_tokens":5,"output_tokens":2}}}\n\n',
              ],
            };
          }
          return {
            json: {
              id: "resp_1",
              object: "response",
              model: String(body.model ?? "gpt-mock"),
              status: "completed",
              output_text: "Responses API ok",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [{ type: "output_text", text: "Responses API ok" }],
                },
              ],
              usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8 },
            },
          };
        }

        const firstContent = JSON.stringify(body.messages ?? "");
        if (body.stream === true) {
          return {
            sseChunks: [
              'data: {"id":"cmpl_s1","object":"chat.completion.chunk","model":"gpt-mock","choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}\n\n',
              'data: {"id":"cmpl_s1","object":"chat.completion.chunk","model":"gpt-mock","choices":[{"index":0,"delta":{"content":"Key is «SUBJ_"}, "finish_reason":null}]}\n\n',
              'data: {"id":"cmpl_s1","object":"chat.completion.chunk","model":"gpt-mock","choices":[{"index":0,"delta":{"content":"SEC_1»!"}, "finish_reason":null}]}\n\n',
              'data: {"id":"cmpl_s1","object":"chat.completion.chunk","model":"gpt-mock","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":4}}\n\n',
              "data: [DONE]\n\n",
            ],
          };
        }

        const echoed = firstContent.includes("«SUBJ_SEC_1»") ? "Echo «SUBJ_SEC_1»" : "Hello world";
        return {
          json: {
            id: "cmpl_1",
            object: "chat.completion",
            model: String(body.model ?? "gpt-mock"),
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: echoed },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
          },
        };
      });

      const router = yield* LlmRouterService.LlmRouterService;
      const loopback = yield* LlmRouterLoopbackServer.LlmRouterLoopbackServer;
      const client = yield* HttpClient.HttpClient;

      const provider = yield* router.upsertProvider({
        id: "prov-mock",
        name: "Mock OpenAI",
        protocol: "openai-compatible",
        baseUrl: upstreamUrl,
        locality: "local",
        enabled: true,
        customModels: ["gpt-mock"],
      });
      yield* router.upsertAccount({
        providerId: provider.id,
        label: "Mock Key",
        authType: "api-key",
        weight: 1,
        priority: 1,
        enabled: true,
        apiKey: "upstream-secret-key",
      });

      const vk = yield* router.createVirtualKey({
        name: "Test VK",
        allowedModels: ["gpt-mock", "auto/coding"],
      });

      const status = yield* loopback.start(0);
      expect(status.running).toBe(true);
      expect(status.host).toBe("127.0.0.1");
      expect(status.port).toBeGreaterThan(0);

      const base = `http://${status.host}:${status.port}`;

      const unauthRes = yield* executeHttp(client, HttpClientRequest.get(`${base}/v1/models`));
      expect(unauthRes.status).toBe(401);

      const modelsRes = yield* executeHttp(
        client,
        HttpClientRequest.get(`${base}/v1/models`).pipe(HttpClientRequest.bearerToken(vk.rawKey)),
      );
      expect(modelsRes.status).toBe(200);
      const modelsJson = JSON.parse(modelsRes.text) as { data: Array<{ id: string }> };
      expect(modelsJson.data.some((m) => m.id === "gpt-mock")).toBe(true);

      const singleModelRes = yield* executeHttp(
        client,
        HttpClientRequest.get(`${base}/v1/models/gpt-mock`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
        ),
      );
      expect(singleModelRes.status).toBe(200);

      // Secret masking + restoration over JSON chat completions.
      const secret = "AKIAIOSFODNN7EXAMPLE";
      const chatRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/chat/completions`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
          HttpClientRequest.setHeader("idempotency-key", "idem-1"),
          HttpClientRequest.bodyJsonUnsafe({
            model: "gpt-mock",
            temperature: 0,
            messages: [{ role: "user", content: `Use key ${secret}` }],
          }),
        ),
      );
      expect(chatRes.status).toBe(200);
      const chatJson = JSON.parse(chatRes.text) as {
        choices: Array<{ message: { content: string } }>;
      };
      expect(chatJson.choices[0]?.message.content).toBe(`Echo ${secret}`);
      expect(JSON.stringify(seenUpstreamBodies[0])).not.toContain(secret);
      expect(JSON.stringify(seenUpstreamBodies[0])).toContain("«SUBJ_SEC_1»");

      // Idempotency-Key conflict with different payload returns 409.
      const conflictRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/chat/completions`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
          HttpClientRequest.setHeader("idempotency-key", "idem-1"),
          HttpClientRequest.bodyJsonUnsafe({
            model: "gpt-mock",
            temperature: 0,
            messages: [{ role: "user", content: "Different prompt" }],
          }),
        ),
      );
      expect(conflictRes.status).toBe(409);

      // SSE streaming with chunk-split placeholder restoration on /v1/chat/completions.
      const sseRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/chat/completions`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
          HttpClientRequest.bodyJsonUnsafe({
            model: "gpt-mock",
            stream: true,
            messages: [{ role: "user", content: `Stream ${secret}` }],
          }),
        ),
      );
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers["content-type"]).toContain("text/event-stream");
      expect(sseRes.text).toContain(secret);
      expect(sseRes.text).toContain("data: [DONE]");

      // /v1/responses JSON & SSE.
      const respJsonRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/responses`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
          HttpClientRequest.bodyJsonUnsafe({ model: "gpt-mock", input: "Hi responses" }),
        ),
      );
      expect(respJsonRes.status).toBe(200);
      const respJson = JSON.parse(respJsonRes.text) as { output_text: string };
      expect(respJson.output_text).toBe("Responses API ok");

      const respSseRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/responses`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
          HttpClientRequest.bodyJsonUnsafe({
            model: "gpt-mock",
            input: "Stream resp",
            stream: true,
          }),
        ),
      );
      expect(respSseRes.status).toBe(200);
      expect(respSseRes.text).toContain("response.output_text.delta");
      expect(respSseRes.text).toContain("Resp ");

      // /v1/embeddings.
      const embRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/embeddings`).pipe(
          HttpClientRequest.bearerToken(vk.rawKey),
          HttpClientRequest.bodyJsonUnsafe({ model: "gpt-mock", input: "hello" }),
        ),
      );
      expect(embRes.status).toBe(200);
      const embJson = JSON.parse(embRes.text) as { data: Array<{ embedding: number[] }> };
      expect(embJson.data[0]?.embedding).toEqual([0.1, 0.2, 0.3]);

      // /v1/messages Anthropic ingress (JSON + SSE via x-api-key).
      const antJsonRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/messages`).pipe(
          HttpClientRequest.setHeader("x-api-key", vk.rawKey),
          HttpClientRequest.bodyJsonUnsafe({
            model: "gpt-mock",
            max_tokens: 64,
            messages: [{ role: "user", content: "Hello Anthropic ingress" }],
          }),
        ),
      );
      expect(antJsonRes.status).toBe(200);
      const antJson = JSON.parse(antJsonRes.text) as {
        type: string;
        content: Array<{ type: string; text: string }>;
      };
      expect(antJson.type).toBe("message");
      expect(antJson.content[0]?.text).toBe("Hello world");

      const antSseRes = yield* executeHttp(
        client,
        HttpClientRequest.post(`${base}/v1/messages`).pipe(
          HttpClientRequest.setHeader("x-api-key", vk.rawKey),
          HttpClientRequest.bodyJsonUnsafe({
            model: "gpt-mock",
            max_tokens: 64,
            stream: true,
            messages: [{ role: "user", content: `Anthropic stream ${secret}` }],
          }),
        ),
      );
      expect(antSseRes.status).toBe(200);
      expect(antSseRes.text).toContain("event: message_start");
      expect(antSseRes.text).toContain(secret);

      // Revoking Virtual Key blocks subsequent requests with 401.
      yield* router.revokeVirtualKey({ id: vk.id });
      const revokedRes = yield* executeHttp(
        client,
        HttpClientRequest.get(`${base}/v1/models`).pipe(HttpClientRequest.bearerToken(vk.rawKey)),
      );
      expect(revokedRes.status).toBe(401);

      yield* loopback.stop;
    }).pipe(Effect.provide(buildRouterTestLayers())),
);

it.live(
  "handles semantic 429 fallback, circuit trip/skip, KV-cache affinity pin, truth bandit, and VK budgets",
  () =>
    Effect.gen(function* () {
      let primaryHits = 0;
      let secondaryHits = 0;

      const primaryUrl = yield* withMockUpstreamServer(() => {
        primaryHits += 1;
        return {
          status: 429,
          headers: { "retry-after": "60" },
          json: { error: { message: "Rate limit exceeded", code: "rate_limit_exceeded" } },
        };
      });

      const secondaryUrl = yield* withMockUpstreamServer(({ body }) => {
        secondaryHits += 1;
        return {
          json: {
            id: `sec_${secondaryHits}`,
            object: "chat.completion",
            model: String(body.model ?? "gpt-4o"),
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Served by secondary" },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
          },
        };
      });

      const router = yield* LlmRouterService.LlmRouterService;

      const p1 = yield* router.upsertProvider({
        id: "prov-primary",
        name: "Primary",
        protocol: "openai-compatible",
        baseUrl: primaryUrl,
        locality: "remote",
        enabled: true,
        customModels: ["gpt-4o"],
      });
      const a1 = yield* router.upsertAccount({
        id: "acct-primary",
        providerId: p1.id,
        label: "Primary Acct",
        authType: "api-key",
        weight: 1,
        priority: 1,
        enabled: true,
        apiKey: "k1",
      });

      const p2 = yield* router.upsertProvider({
        id: "prov-secondary",
        name: "Secondary",
        protocol: "openai-compatible",
        baseUrl: secondaryUrl,
        locality: "remote",
        enabled: true,
        customModels: ["gpt-4o"],
      });
      yield* router.upsertAccount({
        id: "acct-secondary",
        providerId: p2.id,
        label: "Secondary Acct",
        authType: "api-key",
        weight: 1,
        priority: 2,
        enabled: true,
        apiKey: "k2",
      });

      yield* router.upsertCombo({
        id: "combo-failover",
        name: "Failover Combo",
        strategy: "priority-fallback",
        compressionPreset: "off",
        fallbackOn: ["transient_rpm", "server_error"],
        steps: [
          { providerId: p1.id, accountId: a1.id, modelId: "gpt-4o" },
          { providerId: p2.id, modelId: "gpt-4o" },
        ],
        enabled: true,
      });

      // First call hits primary (429 -> trips circuit), falls back to secondary.
      const r1 = yield* router.chatCompletion({
        request: {
          model: "combo-failover",
          messages: [{ role: "user", content: "First" }],
        },
        context: { sessionId: "sticky-sess-1" },
      });
      expect(r1.message.content).toBe("Served by secondary");
      expect(primaryHits).toBe(1);
      expect(secondaryHits).toBe(1);

      // Second call skips primary because circuit is open!
      const r2 = yield* router.chatCompletion({
        request: {
          model: "combo-failover",
          messages: [{ role: "user", content: "Second" }],
        },
        context: { sessionId: "sticky-sess-1" },
      });
      expect(r2.message.content).toBe("Served by secondary");
      expect(primaryHits).toBe(1);
      expect(secondaryHits).toBe(2);

      // Snapshot reflects open circuit breaker on primary account.
      const snap = yield* router.getSnapshot({});
      const primaryMeta = snap.accounts.find((a) => a.id === a1.id);
      expect(primaryMeta?.circuitState).toBe("open");
      expect(primaryMeta?.lastErrorCategory).toBe("transient_rpm");

      // Resetting circuit breaker closes it again.
      const resetMeta = yield* router.resetCircuitBreaker({ accountId: a1.id });
      expect(resetMeta.circuitState).toBe("closed");

      // KV-cache affinity pin + TruthBandit feedback on auto/cheap & auto/coding.
      const truthStats = yield* router.recordExecutionTruth({
        repoKey: "the-subject",
        language: "typescript",
        taskKind: "coding",
        providerModelKey: "prov-secondary:gpt-4o",
        signal: "test_pass",
        latencyMs: 85,
      });
      expect(truthStats.successCount).toBe(1);

      const autoRes1 = yield* router.chatCompletion({
        request: {
          model: "auto/cheap",
          messages: [{ role: "user", content: "Sticky turn 1" }],
        },
        context: { sessionId: "sticky-auto-session", repoKey: "the-subject" },
      });
      const autoRes2 = yield* router.chatCompletion({
        request: {
          model: "auto/cheap",
          messages: [{ role: "user", content: "Sticky turn 2" }],
        },
        context: { sessionId: "sticky-auto-session", repoKey: "the-subject" },
      });
      expect(autoRes1.model).toBe("gpt-4o");
      expect(autoRes2.model).toBe("gpt-4o");

      // Virtual key USD budget enforcement.
      const budgetVk = yield* router.createVirtualKey({
        name: "Tight Budget Key",
        dailyBudgetUsd: 0.001,
      });
      // First call spends ~$0.0075 (> 0.001) on secondary.
      yield* router.chatCompletion({
        request: {
          model: "combo-failover",
          messages: [{ role: "user", content: "Spend budget" }],
        },
        context: { virtualKey: budgetVk },
      });
      // Second call is rejected with budget_exceeded (402).
      const overBudget = yield* router
        .chatCompletion({
          request: {
            model: "combo-failover",
            messages: [{ role: "user", content: "Over budget" }],
          },
          context: { virtualKey: budgetVk },
        })
        .pipe(Effect.flip);
      expect(LlmRouterService.isLlmRouterGatewayError(overBudget)).toBe(true);
      if (LlmRouterService.isLlmRouterGatewayError(overBudget)) {
        expect(overBudget.code).toBe("budget_exceeded");
        expect(overBudget.httpStatus).toBe(402);
      }

      yield* router.flushLogs;
      const metrics = yield* router.getMetrics({});
      expect(metrics.summary.totalRequests).toBeGreaterThanOrEqual(5);
      expect(metrics.banditStats.length).toBeGreaterThanOrEqual(1);
    }).pipe(Effect.provide(buildRouterTestLayers())),
);

it.live(
  "enforces EnvironmentAuth AuthOrchestrationOperateScope when no virtual key is presented",
  () =>
    Effect.gen(function* () {
      let activeScopes: ReadonlyArray<AuthEnvironmentScope> = [AuthAccessReadScope];
      const mockEnvAuth = EnvironmentAuth.EnvironmentAuth.of({
        authenticateHttpRequest: () =>
          Effect.succeed({
            sessionId: AuthSessionId.make("sess-env-1"),
            subject: "env-user",
            method: "bearer-access-token",
            scopes: activeScopes,
          }),
      } as unknown as EnvironmentAuth.EnvironmentAuth["Service"]);

      const baseLayer = buildRouterTestLayers();
      const envLayer = Layer.succeed(EnvironmentAuth.EnvironmentAuth, mockEnvAuth);
      const httpServerLayer = HttpRouter.serve(LlmRouterHttp.layer, {
        disableLogger: true,
        disableListenLog: true,
      }).pipe(
        Layer.provideMerge(baseLayer),
        Layer.provideMerge(envLayer),
        Layer.provideMerge(
          NodeHttpServer.layer(() => NodeHttp.createServer(), {
            host: "127.0.0.1",
            port: 0,
          }),
        ),
      );

      const built = yield* Layer.build(httpServerLayer);
      const server = Context.get(built, HttpServer.HttpServer);
      const address = server.address as NetAddress.InetAddress;
      const client = yield* Effect.provide(HttpClient.HttpClient, FetchHttpClient.layer);

      const url = `http://127.0.0.1:${address.port}/v1/models`;
      const forbidden = yield* executeHttp(client, HttpClientRequest.get(url));
      expect(forbidden.status).toBe(403);

      activeScopes = [AuthOrchestrationOperateScope];
      const allowed = yield* executeHttp(client, HttpClientRequest.get(url));
      expect(allowed.status).toBe(200);
    }),
);
