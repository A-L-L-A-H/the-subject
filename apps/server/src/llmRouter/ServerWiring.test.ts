import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  AuthOrchestrationReadScope,
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  WS_METHODS,
  WsRpcGroup,
} from "@thesubject/contracts";
import {
  SubjectAgentRouterPort,
  SubjectAgentSessionPort,
} from "@thesubject/provider-subject-agent/server";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as RpcTest from "effect/rpc/RpcTest";
import { McpSchema, McpServer } from "effect/ai";
import { FetchHttpClient } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import { disallowedDriverReason, knownDriverLabels } from "../policy/managedProviders.ts";
import { BUILT_IN_DRIVERS } from "../provider/builtInDrivers.ts";
import * as SubjectAgentSessionStore from "../provider/SubjectAgentSessionStore.ts";
import Migration0126 from "../persistence/Migrations/126_LlmRouter.ts";
import Migration0127 from "../persistence/Migrations/127_BuiltInAgentSessions.ts";
import * as LlmRouterCredentials from "./LlmRouterCredentials.ts";
import * as LlmRouterLoopbackServer from "./LlmRouterLoopbackServer.ts";
import * as LlmRouterOAuthService from "./LlmRouterOAuthService.ts";
import * as LlmRouterService from "./LlmRouterService.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";
import * as SubjectAgentRouterPortLive from "./SubjectAgentRouterPortLive.ts";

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

function makeWiringLayer() {
  const sqliteLayer = Layer.effectDiscard(
    Effect.all([Migration0126, Migration0127], { concurrency: 1 }),
  ).pipe(Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })));

  const storeLayer = LlmRouterStore.layer.pipe(Layer.provideMerge(sqliteLayer));
  const sessionStoreLayer = SubjectAgentSessionStore.layer.pipe(Layer.provideMerge(sqliteLayer));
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
  const portsLayer = SubjectAgentRouterPortLive.layer.pipe(
    Layer.provideMerge(routerLayer),
    Layer.provideMerge(sessionStoreLayer),
  );
  const loopbackLayer = LlmRouterLoopbackServer.layer.pipe(
    Layer.provideMerge(routerLayer),
    Layer.provideMerge(storeLayer),
  );

  return Layer.mergeAll(portsLayer, loopbackLayer, NodeServices.layer, NodeCrypto.layer);
}

it("registers SubjectAgentDriver in BUILT_IN_DRIVERS and managedProviders", () => {
  const kind = ProviderDriverKind.make("subjectAgent");
  expect(BUILT_IN_DRIVERS.some((driver) => driver.driverKind === kind)).toBe(true);
  expect(knownDriverLabels().some((entry) => entry.driver === kind)).toBe(true);
  expect(
    disallowedDriverReason(
      {
        organization: "Example",
        lockedSettings: [],
        limits: { providers: { allowedDrivers: [ProviderDriverKind.make("codex")] } },
      },
      kind,
    ),
  ).toContain("The Subject Agent");
});

it.effect("SubjectAgentRouterPortLive bridges LlmRouterService and SubjectAgentSessionStore", () =>
  Effect.gen(function* () {
    const routerPort = yield* SubjectAgentRouterPort;
    const sessionPort = yield* SubjectAgentSessionPort;
    const router = yield* LlmRouterService.LlmRouterService;

    const models = yield* routerPort.listModels({ includeDisabled: false });
    expect(models.some((m) => m.id === "auto/coding")).toBe(true);

    yield* routerPort.recordExecutionTruth({
      providerModelKey: "openai:gpt-5",
      repoKey: "repo-1",
      language: "typescript",
      taskKind: "coding",
      passed: true,
      checkName: "typecheck",
    });

    const metrics = yield* router.getMetrics({});
    expect(metrics.banditStats.length).toBe(1);
    expect(metrics.banditStats[0]?.successCount).toBe(1);

    const thread = yield* sessionPort.ensureThread({
      providerThreadId: "pth-1",
      appThreadId: "th-1",
      providerInstanceId: ProviderInstanceId.make("subjectAgent"),
      cwd: "/tmp/repo",
      modelId: "auto/coding",
    });
    expect(thread.providerThreadId).toBe("pth-1");

    yield* sessionPort.appendMessages({
      providerThreadId: "pth-1",
      turnOrdinal: 1,
      messages: [{ role: "user", contentJson: JSON.stringify({ role: "user", content: "hi" }) }],
    });

    const read = yield* sessionPort.readMessages({ providerThreadId: "pth-1" });
    expect(read.messages.length).toBe(1);

    const forked = yield* sessionPort.forkThread({
      sourceProviderThreadId: "pth-1",
      targetProviderThreadId: "pth-2",
      upToTurnOrdinal: 1,
    });
    expect(forked.forkedFromThreadId).toBe("pth-1");
    expect((yield* sessionPort.readMessages({ providerThreadId: "pth-2" })).messages.length).toBe(
      1,
    );
  }).pipe(Effect.provide(makeWiringLayer())),
);

it.effect("MCP router_list_models and router_health_status return read-only router state", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const invocation: McpInvocationContext.McpInvocationScope = {
      environmentId: EnvironmentId.make("env-1"),
      capabilities: new Set(),
      issuedAt: 0,
      requestNamespace: "client:read-only",
      thread: undefined,
      client: {
        sessionId: "sess-1",
        label: "Test Client",
        access: "read-only",
      },
    };
    const mcpClient = McpSchema.McpServerClient.of({
      clientId: 1,
      clientCapabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
      protocolVersion: "2025-06-18",
      initializePayload: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
      getClient: Effect.die("unused"),
    });

    const modelsResult = yield* server
      .callTool({ name: "router_list_models", arguments: {} })
      .pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.provideService(McpSchema.McpServerClient, mcpClient),
      );
    expect(modelsResult.isError).toBe(false);
    expect(
      (
        modelsResult.structuredContent as {
          readonly models: ReadonlyArray<{ readonly id: string }>;
        }
      ).models.length,
    ).toBeGreaterThan(0);

    const healthResult = yield* server
      .callTool({ name: "router_health_status", arguments: {} })
      .pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.provideService(McpSchema.McpServerClient, mcpClient),
      );
    expect(healthResult.isError).toBe(false);
    expect(healthResult.structuredContent).toMatchObject({
      gatewayEnabled: false,
      loopback: { running: false, host: "127.0.0.1", port: null },
    });
  }).pipe(
    Effect.provide(
      McpHttpServer.layerLlmRouterToolkit.pipe(
        Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
        Layer.provideMerge(makeWiringLayer()),
      ),
    ),
  ),
);

it.effect("llmRouter RPC authorization enforces read vs settings vs provider scopes", () =>
  Effect.gen(function* () {
    const tested = [
      WS_METHODS.llmRouterGetSnapshot,
      WS_METHODS.llmRouterUpdateSettings,
      WS_METHODS.llmRouterUpsertProvider,
    ] as const;
    const group = WsRpcGroup.omit(
      ...[...WsRpcGroup.requests.keys()].filter(
        (
          tag,
        ): tag is Exclude<
          keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES,
          (typeof tested)[number]
        > => !(tested as ReadonlyArray<string>).includes(tag),
      ),
    );
    const router = yield* LlmRouterService.LlmRouterService;
    const handlers = Layer.mergeAll(
      group.toLayerHandler(WS_METHODS.llmRouterGetSnapshot, () => router.getSnapshot({})),
      group.toLayerHandler(WS_METHODS.llmRouterUpdateSettings, (input) =>
        router.updateSettings(input),
      ),
      group.toLayerHandler(WS_METHODS.llmRouterUpsertProvider, (input) =>
        router.upsertProvider(input),
      ),
    );

    const reader = yield* RpcTest.makeClient(group).pipe(
      Effect.provide(Layer.merge(handlers, RpcAuthorization.layer([AuthOrchestrationReadScope]))),
    );
    const snapshot = yield* reader[WS_METHODS.llmRouterGetSnapshot]({});
    expect(snapshot.providers).toEqual([]);

    const deniedSettings = yield* reader[WS_METHODS.llmRouterUpdateSettings]({
      gatewayEnabled: true,
    }).pipe(Effect.flip);
    expect(deniedSettings).toMatchObject({ _tag: "EnvironmentAuthorizationError" });

    const deniedProvider = yield* reader[WS_METHODS.llmRouterUpsertProvider]({
      name: "Test",
      protocol: "openai-compatible",
      baseUrl: "https://api.example.com",
      locality: "remote",
      enabled: true,
    }).pipe(Effect.flip);
    expect(deniedProvider).toMatchObject({ _tag: "EnvironmentAuthorizationError" });
  }).pipe(Effect.scoped, Effect.provide(makeWiringLayer())),
);
