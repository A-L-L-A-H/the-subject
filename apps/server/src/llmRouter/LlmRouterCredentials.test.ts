import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { SecretProviderId } from "@thesubject/contracts";
import * as SecretResolver from "@thesubject/secret-provider-core/server/SecretResolver";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as LlmRouterCredentials from "./LlmRouterCredentials.ts";

function makeInMemorySecretStore() {
  const map = new Map<string, Uint8Array>();
  return {
    map,
    layer: Layer.succeed(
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
    ),
  };
}

it.effect("stores API keys and OAuth tokens in ServerSecretStore under hashed keys", () =>
  Effect.gen(function* () {
    const { map, layer: secretStoreLayer } = makeInMemorySecretStore();
    const program = Effect.gen(function* () {
      const creds = yield* LlmRouterCredentials.LlmRouterCredentials;
      const ref = yield* creds.setApiKey("acct-1", "sk-secret-value");
      expect(ref).toMatch(/^llm-router-account-[0-9a-f]{64}$/);
      expect(map.has(ref)).toBe(true);
      expect(yield* creds.hasCredential("acct-1")).toBe(true);
      expect(Option.getOrThrow(yield* creds.resolveSecretToken("acct-1"))).toBe("sk-secret-value");

      yield* creds.setOAuthTokens("acct-2", {
        accessToken: "oauth-access-1",
        refreshToken: "oauth-refresh-1",
        expiresAtMs: 2_000_000_000_000,
      });
      const oauthCred = Option.getOrThrow(yield* creds.getCredential("acct-2"));
      expect(oauthCred.kind).toBe("oauth");
      expect(Option.getOrThrow(yield* creds.resolveSecretToken("acct-2"))).toBe("oauth-access-1");

      yield* creds.removeCredential("acct-1");
      expect(yield* creds.hasCredential("acct-1")).toBe(false);
    });

    yield* program.pipe(
      Effect.provide(
        LlmRouterCredentials.layer.pipe(
          Layer.provideMerge(secretStoreLayer),
          Layer.provideMerge(NodeCrypto.layer),
        ),
      ),
    );
  }),
);

it.effect("resolves SecretReference entries through SecretResolver", () =>
  Effect.gen(function* () {
    const { layer: secretStoreLayer } = makeInMemorySecretStore();
    const resolverLayer = Layer.succeed(
      SecretResolver.SecretResolver,
      SecretResolver.SecretResolver.of({
        read: (refs) =>
          Effect.succeed(
            refs.map((ref) =>
              ref.reference === "env://OPENAI_API_KEY" ? "sk-from-resolver" : undefined,
            ),
          ),
        invalidate: () => Effect.void,
        label: () => Effect.succeed("Environment"),
      }),
    );

    const program = Effect.gen(function* () {
      const creds = yield* LlmRouterCredentials.LlmRouterCredentials;
      yield* creds.setSecretReference("acct-ref", {
        provider: SecretProviderId.make("env"),
        reference: "env://OPENAI_API_KEY",
      });
      const token = yield* creds.resolveSecretToken("acct-ref");
      expect(Option.getOrThrow(token)).toBe("sk-from-resolver");
    });

    yield* program.pipe(
      Effect.provide(
        LlmRouterCredentials.layer.pipe(
          Layer.provideMerge(secretStoreLayer),
          Layer.provideMerge(resolverLayer),
          Layer.provideMerge(NodeCrypto.layer),
        ),
      ),
    );
  }),
);
