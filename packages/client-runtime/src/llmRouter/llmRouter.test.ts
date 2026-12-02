import {
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  CLIENT_GUARDED_RPC_SCOPES,
  EnvironmentAuthorizationError,
  EnvironmentId,
  ProviderDriverKind,
  type AuthEnvironmentScope,
  type AuthSessionState,
  type LlmRouterGetMetricsResult,
  type LlmRouterListLogsResult,
  type LlmRouterListModelsResult,
  type LlmRouterSettingsSnapshot,
  type ServerConfig,
  WS_METHODS,
} from "@thesubject/contracts";
import { describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";

import {
  AVAILABLE_CONNECTION_STATE,
  PrimaryConnectionTarget,
  type SupervisorConnectionState,
} from "../connection/model.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import { providerClients } from "../providerClients.ts";
import type { WsRpcProtocolClient } from "../rpc/protocol.ts";
import type { RpcSession } from "../rpc/session.ts";
import { runAtomCommand } from "../state/runtime.ts";
import { createLlmRouterAtoms } from "./llmRouterAtoms.ts";
import { LLM_ROUTER_RPC_TAGS } from "./llmRouterCommands.ts";

const sessionAtoms = Atom.family((_id: EnvironmentId) =>
  Atom.make<AsyncResult.AsyncResult<AuthSessionState, string>>(AsyncResult.initial()),
);

vi.mock("../state/session.ts", () => ({
  createEnvironmentSessionAtoms: () => ({ sessionStateAtom: sessionAtoms }),
}));

const ENV_ID = EnvironmentId.make("env-llm-router-test");

const TARGET = new PrimaryConnectionTarget({
  environmentId: ENV_ID,
  label: "Router Test Host",
  httpBaseUrl: "http://127.0.0.1:3773",
  wsBaseUrl: "ws://127.0.0.1:3773",
});

const INITIAL_CONFIG = {
  availableEditors: [],
  issues: [],
  keybindings: {},
  keybindingsConfigPath: null,
  observability: { relayTracingAllowed: false },
  providers: [],
  settings: {},
  environment: { capabilities: {} },
} as unknown as ServerConfig;

function makeSnapshot(gatewayEnabled = false): LlmRouterSettingsSnapshot {
  return {
    providers: [
      {
        id: "prov-1",
        name: "Local Ollama",
        protocol: "ollama",
        baseUrl: "http://127.0.0.1:11434",
        locality: "local",
        enabled: true,
        defaultHeaders: {},
        customModels: ["llama3.3:70b"],
        pricingOverrides: {},
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    accounts: [],
    combos: [],
    virtualKeys: [],
    autoPolicy: {
      cacheAffinityWeight: 0.35,
      truthBanditWeight: 0.25,
      latencyWeight: 0.15,
      costWeight: 0.15,
      reliabilityWeight: 0.1,
      routingMode: "hybrid",
    },
    guardrails: {
      secretMaskingMode: "redact",
      reversibleRedaction: true,
      promptInjectionMode: "warn",
      customRedactionPatterns: [],
    },
    cache: {
      enabled: true,
      ttlSeconds: 300,
      maxEntries: 500,
      maxBytes: 10_000_000,
      idempotencyTtlSeconds: 60,
    },
    compression: {
      defaultPreset: "balanced",
      toolOutputMaxChars: 8_000,
      deduplicateFileReads: true,
      rollingSummaryThresholdRatio: 0.75,
    },
    gatewayPort: 20128,
    gatewayEnabled,
  };
}

function makeAuthState(scopes: ReadonlyArray<AuthEnvironmentScope>): AuthSessionState {
  return {
    authenticated: true,
    auth: {
      policy: "loopback",
      bootstrapMethods: [],
      sessionMethods: [],
      sessionCookieName: "test",
    },
    scopes: [...scopes],
    permissions: [...scopes],
  } as unknown as AuthSessionState;
}

function makeTestHarness(initialScopes: ReadonlyArray<AuthEnvironmentScope>) {
  let currentScopes = [...initialScopes];
  let gatewayEnabled = false;
  let cacheEntries = 12;
  const calls: Array<string> = [];

  const rpcClient = {
    subscribeAuthAccess: () =>
      Stream.succeed({
        version: 1,
        type: "snapshot",
        session: makeAuthState(currentScopes),
      }),
    [WS_METHODS.llmRouterGetSnapshot]: () =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterGetSnapshot);
        return makeSnapshot(gatewayEnabled);
      }),
    [WS_METHODS.llmRouterListModels]: () =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterListModels);
        return {
          models: [
            {
              id: "auto/coding",
              providerId: "auto",
              providerName: "Verity Auto-Router",
              protocol: "openai-compatible",
              locality: "remote",
              contextWindow: null,
              maxOutputTokens: null,
              isAutoAlias: true,
              isCombo: false,
            },
          ],
        } satisfies LlmRouterListModelsResult;
      }),
    [WS_METHODS.llmRouterListLogs]: () =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterListLogs);
        return { logs: [] } satisfies LlmRouterListLogsResult;
      }),
    [WS_METHODS.llmRouterGetMetrics]: () =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterGetMetrics);
        return {
          summary: {
            windowStart: "2026-12-01T00:00:00.000Z",
            windowEnd: "2026-12-02T00:00:00.000Z",
            totalRequests: 4,
            successfulRequests: 3,
            failedRequests: 0,
            cachedRequests: 1,
            blockedRequests: 0,
            totalInputTokens: 1_200,
            totalOutputTokens: 300,
            totalCachedTokens: 400,
            totalTokensSavedByCompression: 250,
            totalEstimatedCostUsd: 0.02,
            averageLatencyMs: 120,
            p95LatencyMs: 240,
            cacheEntries,
            cacheBytes: cacheEntries * 1024,
            activeCircuitBreakersOpen: 0,
          },
          banditStats: [],
        } satisfies LlmRouterGetMetricsResult;
      }),
    [WS_METHODS.llmRouterTestConnection]: () =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterTestConnection);
        return {
          ok: true,
          latencyMs: 22,
          httpStatus: 200,
          errorCategory: null,
          message: null,
          discoveredModels: ["llama3.3:70b"],
        };
      }),
    [WS_METHODS.llmRouterUpdateSettings]: (input: { readonly gatewayEnabled?: boolean }) =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterUpdateSettings);
        if (input.gatewayEnabled !== undefined) {
          gatewayEnabled = input.gatewayEnabled;
        }
        return makeSnapshot(gatewayEnabled);
      }),
    [WS_METHODS.llmRouterClearCache]: () =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterClearCache);
        const cleared = cacheEntries;
        cacheEntries = 0;
        return { clearedEntries: cleared };
      }),
    [WS_METHODS.llmRouterUpsertProvider]: (input: { readonly name: string }) =>
      Effect.sync(() => {
        calls.push(WS_METHODS.llmRouterUpsertProvider);
        return {
          ...makeSnapshot(gatewayEnabled).providers[0]!,
          name: input.name,
        };
      }),
  } as unknown as WsRpcProtocolClient;

  const session: RpcSession = {
    client: rpcClient,
    initialConfig: Effect.succeed(INITIAL_CONFIG),
    subscribeServerConfig: () => Stream.empty,
    ready: Effect.void,
    probe: Effect.void,
    inboundFrames: Effect.succeed(0),
    awaitingReply: Effect.succeed(false),
    closed: Effect.never,
  };

  const layer = Effect.gen(function* () {
    const state = yield* SubscriptionRef.make<SupervisorConnectionState>({
      ...AVAILABLE_CONNECTION_STATE,
      desired: true,
      network: "online",
      phase: "connected",
      attempt: 1,
      generation: 1,
      lastFailure: null,
    });
    const sessionRef = yield* SubscriptionRef.make<Option.Option<RpcSession>>(Option.some(session));

    const supervisor = EnvironmentSupervisor.EnvironmentSupervisor.of({
      target: TARGET,
      state,
      session: sessionRef,
      generation: Effect.succeed(1),
      connect: Effect.void,
      disconnect: Effect.void,
      reconnect: Effect.void,
    } as unknown as EnvironmentSupervisor.EnvironmentSupervisor["Service"]);

    const registryService = EnvironmentRegistry.EnvironmentRegistry.of({
      run: <A, E, R>(_id: EnvironmentId, effect: Effect.Effect<A, E, R>) =>
        effect.pipe(Effect.provideService(EnvironmentSupervisor.EnvironmentSupervisor, supervisor)),
      followStream: <A, E, R>(_id: EnvironmentId, stream: Stream.Stream<A, E, R>) =>
        Stream.provideService(stream, EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
      stateChanges: () => SubscriptionRef.changes(state),
    } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]);

    return Layer.succeed(EnvironmentRegistry.EnvironmentRegistry, registryService as never);
  });

  return {
    calls,
    setScopes: (next: ReadonlyArray<AuthEnvironmentScope>) => {
      currentScopes = [...next];
    },
    layerEffect: layer,
  };
}

describe("client-runtime LLM Router & subjectAgentClient", () => {
  it("registers subjectAgentClient in providerClients", () => {
    const client = providerClients.get(ProviderDriverKind.make("subjectAgent"));
    expect(client).toBeDefined();
    expect(client?.label).toBe("The Subject Agent");
    expect(client?.featured).toBe(true);
  });

  it("wraps all 21 llmRouter RPC methods matching CLIENT_GUARDED_RPC_SCOPES", () => {
    const runtime = Atom.runtime(
      Layer.empty as Layer.Layer<EnvironmentRegistry.EnvironmentRegistry>,
    );
    const atoms = createLlmRouterAtoms(runtime);
    const wrappedTags = new Set(LLM_ROUTER_RPC_TAGS);
    const contractTags = Object.keys(CLIENT_GUARDED_RPC_SCOPES).filter((tag) =>
      tag.startsWith("llmRouter."),
    );
    expect(LLM_ROUTER_RPC_TAGS).toHaveLength(21);
    expect(wrappedTags).toEqual(new Set(contractTags));
    expect(Object.keys(atoms.commands)).toHaveLength(21);
  });

  it.effect("enforces permissionAtom scopes and updates reactive queries on mutations", () =>
    Effect.gen(function* () {
      const harness = makeTestHarness([AuthOrchestrationReadScope]);
      const layer = yield* harness.layerEffect;
      const runtime = Atom.runtime(layer);
      const registry = AtomRegistry.make();
      const atoms = createLlmRouterAtoms(runtime);

      registry.mount(sessionAtoms(ENV_ID));
      registry.set(
        sessionAtoms(ENV_ID),
        AsyncResult.success(makeAuthState([AuthOrchestrationReadScope])),
      );

      const readPermAtom = atoms.permissions.canReadAtom(ENV_ID);
      const settingsPermAtom = atoms.permissions.canWriteSettingsAtom(ENV_ID);
      const providersPermAtom = atoms.permissions.canManageProvidersAtom(ENV_ID);
      const snapshotAtom = atoms.snapshot({ environmentId: ENV_ID, input: {} });
      const metricsAtom = atoms.metrics({ environmentId: ENV_ID, input: { windowHours: 24 } });

      registry.mount(readPermAtom);
      registry.mount(settingsPermAtom);
      registry.mount(providersPermAtom);
      registry.mount(snapshotAtom);
      registry.mount(metricsAtom);

      yield* AtomRegistry.getResult(registry, snapshotAtom, { suspendOnWaiting: true });
      yield* AtomRegistry.getResult(registry, metricsAtom, { suspendOnWaiting: true });

      expect(registry.get(readPermAtom)).toBe(true);
      expect(registry.get(settingsPermAtom)).toBe(false);
      expect(registry.get(providersPermAtom)).toBe(false);
      expect(registry.get(atoms.snapshotValueAtom(ENV_ID))?.gatewayEnabled).toBe(false);
      expect(registry.get(atoms.metricsValueAtom(ENV_ID))?.summary.cacheEntries).toBe(12);

      // Mutation denied without settings:write before touching transport.
      const deniedResult = yield* Effect.promise(() =>
        runAtomCommand(
          registry,
          atoms.commands.updateSettings,
          { environmentId: ENV_ID, input: { gatewayEnabled: true } },
          { reportFailure: false, reportDefect: false },
        ),
      );
      expect(deniedResult._tag).toBe("Failure");
      if (deniedResult._tag === "Failure") {
        const failure = Cause.squash(deniedResult.cause);
        expect(failure).toBeInstanceOf(EnvironmentAuthorizationError);
      }
      expect(harness.calls).not.toContain(WS_METHODS.llmRouterUpdateSettings);

      // Elevate to settings:write + providers:manage and verify allowed path + reactive refresh.
      registry.set(
        sessionAtoms(ENV_ID),
        AsyncResult.success(
          makeAuthState([
            AuthOrchestrationReadScope,
            AuthSettingsWriteScope,
            AuthProvidersManageScope,
          ]),
        ),
      );

      expect(registry.get(settingsPermAtom)).toBe(true);
      expect(registry.get(providersPermAtom)).toBe(true);

      const updateRes = yield* Effect.promise(() =>
        runAtomCommand(registry, atoms.commands.updateSettings, {
          environmentId: ENV_ID,
          input: { gatewayEnabled: true },
        }),
      );
      expect(updateRes._tag).toBe("Success");

      const clearRes = yield* Effect.promise(() =>
        runAtomCommand(registry, atoms.commands.clearCache, {
          environmentId: ENV_ID,
          input: {},
        }),
      );
      expect(clearRes._tag).toBe("Success");

      // Refreshing queries after revision bump reflects mutated state.
      yield* AtomRegistry.getResult(registry, snapshotAtom, { suspendOnWaiting: true });
      yield* AtomRegistry.getResult(registry, metricsAtom, { suspendOnWaiting: true });
      expect(registry.get(atoms.snapshotValueAtom(ENV_ID))?.gatewayEnabled).toBe(true);
      expect(registry.get(atoms.metricsValueAtom(ENV_ID))?.summary.cacheEntries).toBe(0);
      expect(AsyncResult.getOrElse(registry.get(snapshotAtom), () => null)?.gatewayEnabled).toBe(
        true,
      );

      registry.dispose();
    }),
  );
});
