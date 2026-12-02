// @effect-diagnostics nodeBuiltinImport:off -- Loopback listener binds directly to NodeHttp on 127.0.0.1.
import * as NodeHttp from "node:http";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import type * as NetAddress from "effect/net/NetAddress";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { HttpRouter, HttpServer } from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { guardHttpResponseWriteErrors, keepIdleConnections } from "../httpResponseErrorGuard.ts";
import * as LlmRouterHttp from "./LlmRouterHttp.ts";
import * as LlmRouterService from "./LlmRouterService.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

export interface LoopbackServerStatus {
  readonly running: boolean;
  readonly host: "127.0.0.1";
  readonly port: number | null;
}

export class LlmRouterLoopbackServerError extends Schema.TaggedError<
  LlmRouterLoopbackServerError,
  { readonly brand: unique symbol }
>()("LlmRouterLoopbackServerError", {
  operation: Schema.String,
  port: Schema.optionalKey(Schema.Int),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return this.port !== undefined
      ? `Loopback router server ${this.operation} failed on 127.0.0.1:${this.port}.`
      : `Loopback router server ${this.operation} failed.`;
  }
}

export const isLlmRouterLoopbackServerError = Schema.is(LlmRouterLoopbackServerError);

export class LlmRouterLoopbackServer extends Context.Service<
  LlmRouterLoopbackServer,
  {
    readonly start: (
      port: number,
    ) => Effect.Effect<LoopbackServerStatus, LlmRouterLoopbackServerError>;
    readonly stop: Effect.Effect<LoopbackServerStatus>;
    readonly reconcile: (input?: {
      readonly enabled: boolean;
      readonly port: number | null;
    }) => Effect.Effect<LoopbackServerStatus, LlmRouterLoopbackServerError>;
    readonly status: Effect.Effect<LoopbackServerStatus>;
  }
>()("thesubject/llmRouter/LlmRouterLoopbackServer") {}

const LOOPBACK_HOST = "127.0.0.1" as const;

const make = Effect.gen(function* () {
  const routerService = yield* LlmRouterService.LlmRouterService;
  const store = yield* LlmRouterStore.LlmRouterStore;
  const envAuthOpt = yield* Effect.serviceOption(EnvironmentAuth.EnvironmentAuth);
  const envPortOpt = yield* Config.Int("THESUBJECT_ROUTER_PORT").pipe(
    Config.option,
    Effect.orElseSucceed(() => Option.none<number>()),
  );

  const mutex = yield* Semaphore.make(1);
  let active:
    | {
        readonly requestedPort: number;
        readonly boundPort: number;
        readonly scope: Scope.Closeable;
      }
    | undefined;

  const currentStatus = (): LoopbackServerStatus => ({
    running: active !== undefined,
    host: LOOPBACK_HOST,
    port: active?.boundPort ?? null,
  });

  const stopUnsafe = Effect.fnUntraced(function* () {
    if (!active) return currentStatus();
    const toClose = active;
    active = undefined;
    yield* Scope.close(toClose.scope, Exit.void).pipe(Effect.ignore);
    return currentStatus();
  });

  const startUnsafe = Effect.fn("LlmRouterLoopbackServer.start")(function* (port: number) {
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      return yield* new LlmRouterLoopbackServerError({
        operation: "validate_port",
        port: Number.isInteger(port) ? port : 0,
      });
    }
    if (active && active.requestedPort === port && port !== 0) {
      return currentStatus();
    }
    yield* stopUnsafe();

    const childScope = yield* Scope.make();
    const serviceLayer = Layer.succeed(LlmRouterService.LlmRouterService, routerService);
    const depsLayer = Option.isSome(envAuthOpt)
      ? Layer.merge(serviceLayer, Layer.succeed(EnvironmentAuth.EnvironmentAuth, envAuthOpt.value))
      : serviceLayer;

    const httpServerLayer = NodeHttpServer.layer(
      () => keepIdleConnections(guardHttpResponseWriteErrors(NodeHttp.createServer())),
      {
        host: LOOPBACK_HOST,
        port,
        gracefulShutdownTimeout: 0,
      },
    );

    const serveLayer = HttpRouter.serve(LlmRouterHttp.layer, {
      disableLogger: true,
      disableListenLog: true,
    }).pipe(Layer.provide(depsLayer), Layer.provideMerge(httpServerLayer));

    const builtContext = yield* Layer.buildWithScope(serveLayer, childScope).pipe(
      Effect.tapError(() => Scope.close(childScope, Exit.void).pipe(Effect.ignore)),
      Effect.mapError(
        (cause) =>
          new LlmRouterLoopbackServerError({
            operation: "listen",
            port,
            cause,
          }),
      ),
    );

    const server = Context.get(builtContext, HttpServer.HttpServer);
    const address = server.address as NetAddress.InetAddress;
    active = {
      requestedPort: port,
      boundPort: address.port,
      scope: childScope,
    };
    return currentStatus();
  });

  const start: LlmRouterLoopbackServer["Service"]["start"] = (port) =>
    mutex.withPermit(startUnsafe(port));

  const stop: LlmRouterLoopbackServer["Service"]["stop"] = mutex.withPermit(stopUnsafe());

  const reconcile: LlmRouterLoopbackServer["Service"]["reconcile"] = Effect.fn(
    "LlmRouterLoopbackServer.reconcile",
  )(function* (input) {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        if (Option.isSome(envPortOpt) && envPortOpt.value > 0 && envPortOpt.value <= 65535) {
          return yield* startUnsafe(envPortOpt.value);
        }
        const config =
          input ??
          (yield* store.getSettings.pipe(
            Effect.map((s) => ({ enabled: s.gatewayEnabled, port: s.gatewayPort })),
            Effect.orElseSucceed(() => ({ enabled: false, port: null })),
          ));
        if (!config.enabled || config.port === null) {
          return yield* stopUnsafe();
        }
        return yield* startUnsafe(config.port);
      }),
    );
  });

  const status: LlmRouterLoopbackServer["Service"]["status"] = mutex.withPermit(
    Effect.sync(currentStatus),
  );

  yield* Effect.addFinalizer(() => stopUnsafe().pipe(Effect.asVoid));
  yield* reconcile().pipe(Effect.ignore);

  return LlmRouterLoopbackServer.of({
    start,
    stop,
    reconcile,
    status,
  });
});

export const layer = Layer.effect(LlmRouterLoopbackServer, make);
