import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import Migration0126 from "../persistence/Migrations/126_LlmRouter.ts";
import * as LlmRouterCredentials from "./LlmRouterCredentials.ts";
import * as LlmRouterOAuthService from "./LlmRouterOAuthService.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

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

function makeTestLayer(httpClient: HttpClient.HttpClient) {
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
    Layer.provideMerge(Layer.succeed(HttpClient.HttpClient, httpClient)),
    Layer.provideMerge(NodeCrypto.layer),
  );
  return Layer.mergeAll(storeLayer, credentialsLayer, oauthLayer);
}

function readFormBody(body: unknown): URLSearchParams {
  if (body && typeof body === "object" && "body" in body && body.body instanceof Uint8Array) {
    return new URLSearchParams(new TextDecoder().decode(body.body));
  }
  return new URLSearchParams();
}

it.effect("completes PKCE OAuth flow, validates state, and supports logout", () =>
  Effect.gen(function* () {
    const tokenRequests: Array<URLSearchParams> = [];
    const mockHttp = HttpClient.make((request) => {
      const params = readFormBody(request.body);
      tokenRequests.push(params);
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          Response.json({
            access_token: "pkce-access-token",
            refresh_token: "pkce-refresh-token",
            token_type: "Bearer",
            expires_in: 3600,
          }),
        ),
      );
    });

    yield* Effect.gen(function* () {
      const store = yield* LlmRouterStore.LlmRouterStore;
      const oauth = yield* LlmRouterOAuthService.LlmRouterOAuthService;
      const creds = yield* LlmRouterCredentials.LlmRouterCredentials;

      yield* oauth.registerAdapter({
        protocol: "oauth-openai",
        flowMode: "pkce",
        clientId: "test-client-id",
        authorizationEndpoint: "https://auth.example.test/authorize",
        tokenEndpoint: "https://auth.example.test/token",
        defaultScopes: ["openid", "offline_access"],
        defaultRedirectUri: "http://127.0.0.1:1455/callback",
      });

      const provider = yield* store.upsertProvider({
        id: "prov-oauth-openai",
        name: "OpenAI OAuth",
        protocol: "oauth-openai",
        baseUrl: "https://api.openai.com/v1",
        locality: "remote",
        enabled: true,
        defaultHeaders: {},
        customModels: ["gpt-5"],
        pricingOverrides: {},
      });

      const started = yield* oauth.start({
        providerId: provider.id,
        label: "Personal Sub",
      });
      expect(started.phase).toBe("waiting");
      expect(started.userCode).toBeNull();
      expect(started.authorizationUrl).toContain("code_challenge_method=S256");

      const authUrl = new URL(started.authorizationUrl!);
      const state = authUrl.searchParams.get("state")!;
      expect(authUrl.searchParams.get("code_challenge")).toBeTruthy();

      const completed = yield* oauth.complete({
        flowId: started.flowId,
        callbackUrl: `http://127.0.0.1:1455/callback?code=auth-code-123&state=${encodeURIComponent(state)}`,
      });
      expect(completed.phase).toBe("succeeded");
      expect(completed.account.hasCredential).toBe(true);
      expect(tokenRequests).toHaveLength(1);
      expect(tokenRequests[0]?.get("grant_type")).toBe("authorization_code");
      expect(tokenRequests[0]?.get("code")).toBe("auth-code-123");
      expect(tokenRequests[0]?.get("code_verifier")).toBeTruthy();

      const token = yield* oauth.getValidAccessToken(provider, completed.account.id);
      expect(token).toBe("pkce-access-token");

      const loggedOut = yield* oauth.logout(completed.account.id);
      expect(loggedOut.hasCredential).toBe(false);
      expect(yield* creds.hasCredential(completed.account.id)).toBe(false);
    }).pipe(Effect.provide(makeTestLayer(mockHttp)));
  }),
);

it.effect("completes Device Code OAuth flow for oauth-copilot", () =>
  Effect.gen(function* () {
    const mockHttp = HttpClient.make((request) => {
      if (request.url.endsWith("/device/code")) {
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            Response.json({
              device_code: "dev-code-xyz",
              user_code: "ABCD-1234",
              verification_uri: "https://github.com/login/device",
              expires_in: 900,
              interval: 5,
            }),
          ),
        );
      }
      const params = readFormBody(request.body);
      expect(params.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
      expect(params.get("device_code")).toBe("dev-code-xyz");
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          Response.json({
            access_token: "copilot-access-token",
            refresh_token: "copilot-refresh-token",
            expires_in: 3600,
          }),
        ),
      );
    });

    yield* Effect.gen(function* () {
      const store = yield* LlmRouterStore.LlmRouterStore;
      const oauth = yield* LlmRouterOAuthService.LlmRouterOAuthService;

      yield* oauth.registerAdapter({
        protocol: "oauth-copilot",
        flowMode: "device-code",
        clientId: "copilot-client-id",
        authorizationEndpoint: "https://github.com/login/oauth/authorize",
        deviceAuthorizationEndpoint: "https://github.com/login/device/code",
        tokenEndpoint: "https://github.com/login/oauth/access_token",
        defaultScopes: ["read:user"],
        defaultRedirectUri: "http://127.0.0.1:1458/callback",
      });

      const provider = yield* store.upsertProvider({
        id: "prov-copilot",
        name: "Copilot",
        protocol: "oauth-copilot",
        baseUrl: "https://api.githubcopilot.com/v1",
        locality: "remote",
        enabled: true,
        defaultHeaders: {},
        customModels: ["gpt-4o"],
        pricingOverrides: {},
      });

      const started = yield* oauth.start({ providerId: provider.id });
      expect(started.userCode).toBe("ABCD-1234");
      expect(started.authorizationUrl).toBe("https://github.com/login/device");

      const completed = yield* oauth.complete({ flowId: started.flowId });
      expect(completed.phase).toBe("succeeded");
      expect(completed.account.hasCredential).toBe(true);
    }).pipe(Effect.provide(makeTestLayer(mockHttp)));
  }),
);

it.effect("performs single-flight Semaphore(1) token auto-refresh under concurrent callers", () =>
  Effect.gen(function* () {
    let refreshCalls = 0;
    const mockHttp = HttpClient.make((request) => {
      refreshCalls += 1;
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          Response.json({
            access_token: `fresh-access-${refreshCalls}`,
            refresh_token: `fresh-refresh-${refreshCalls}`,
            expires_in: 3600,
          }),
        ),
      );
    });

    yield* Effect.gen(function* () {
      const store = yield* LlmRouterStore.LlmRouterStore;
      const creds = yield* LlmRouterCredentials.LlmRouterCredentials;
      const oauth = yield* LlmRouterOAuthService.LlmRouterOAuthService;

      const provider = yield* store.upsertProvider({
        id: "prov-anthropic-oauth",
        name: "Anthropic OAuth",
        protocol: "oauth-anthropic",
        baseUrl: "https://api.anthropic.com",
        locality: "remote",
        enabled: true,
        defaultHeaders: {
          "x-oauth-client-id": "test-ant-client",
          "x-oauth-token-url": "https://oauth.example.test/token",
        },
        customModels: ["claude-sonnet-4"],
        pricingOverrides: {},
      });

      const account = yield* store.upsertAccount({
        id: "acct-singleflight",
        providerId: provider.id,
        label: "Single Flight",
        authType: "oauth",
        secretKeyRef: null,
        weight: 1,
        priority: 1,
        enabled: true,
      });

      // Expired access token (expiresAtMs = 1).
      yield* creds.setOAuthTokens(account.id, {
        accessToken: "stale-token",
        refreshToken: "initial-refresh",
        expiresAtMs: 1,
        clientId: "test-ant-client",
        tokenEndpoint: "https://oauth.example.test/token",
      });

      const tokens = yield* Effect.all(
        [
          oauth.getValidAccessToken(provider, account.id),
          oauth.getValidAccessToken(provider, account.id),
          oauth.getValidAccessToken(provider, account.id),
          oauth.getValidAccessToken(provider, account.id),
          oauth.getValidAccessToken(provider, account.id),
        ],
        { concurrency: "unbounded" },
      );

      expect(refreshCalls).toBe(1);
      expect(tokens).toEqual([
        "fresh-access-1",
        "fresh-access-1",
        "fresh-access-1",
        "fresh-access-1",
        "fresh-access-1",
      ]);
    }).pipe(Effect.provide(makeTestLayer(mockHttp)));
  }),
);
