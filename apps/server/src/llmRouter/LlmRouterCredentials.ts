import { SecretReference } from "@thesubject/contracts";
import * as SecretResolver from "@thesubject/secret-provider-core/server/SecretResolver";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";

export const OAuthStoredCredential = Schema.Struct({
  kind: Schema.Literal("oauth"),
  accessToken: Schema.String,
  refreshToken: Schema.NullOr(Schema.String),
  expiresAtMs: Schema.NullOr(Schema.Number),
  tokenType: Schema.optionalKey(Schema.String),
  scope: Schema.optionalKey(Schema.String),
  idToken: Schema.optionalKey(Schema.String),
  subject: Schema.optionalKey(Schema.String),
  email: Schema.optionalKey(Schema.String),
  clientId: Schema.optionalKey(Schema.String),
  tokenEndpoint: Schema.optionalKey(Schema.String),
  extra: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
export type OAuthStoredCredential = typeof OAuthStoredCredential.Type;

export const StoredAccountCredential = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("api-key"),
    apiKey: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("secret-ref"),
    reference: SecretReference,
  }),
  OAuthStoredCredential,
]);
export type StoredAccountCredential = typeof StoredAccountCredential.Type;

const decodeStoredCredential = Schema.decodeUnknownEffect(
  Schema.fromJsonString(StoredAccountCredential),
);
const encodeStoredCredential = Schema.encodeEffect(Schema.fromJsonString(StoredAccountCredential));

export const LlmRouterCredentialErrorReason = Schema.Literals([
  "secret_store_failed",
  "credential_corrupt",
  "secret_reference_unresolved",
  "digest_failed",
]);
export type LlmRouterCredentialErrorReason = typeof LlmRouterCredentialErrorReason.Type;

export class LlmRouterCredentialError extends Schema.TaggedError<
  LlmRouterCredentialError,
  { readonly brand: unique symbol }
>()("LlmRouterCredentialError", {
  operation: Schema.String,
  accountId: Schema.String,
  reason: LlmRouterCredentialErrorReason,
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return `Credential ${this.operation} failed for account ${this.accountId} (${this.reason}).`;
  }
}

export const isLlmRouterCredentialError = Schema.is(LlmRouterCredentialError);

export class LlmRouterCredentials extends Context.Service<
  LlmRouterCredentials,
  {
    readonly secretKeyRefForAccount: (
      accountId: string,
    ) => Effect.Effect<string, LlmRouterCredentialError>;
    readonly hasCredential: (accountId: string) => Effect.Effect<boolean, LlmRouterCredentialError>;
    readonly getCredential: (
      accountId: string,
    ) => Effect.Effect<Option.Option<StoredAccountCredential>, LlmRouterCredentialError>;
    readonly resolveSecretToken: (
      accountId: string,
    ) => Effect.Effect<Option.Option<string>, LlmRouterCredentialError>;
    readonly setApiKey: (
      accountId: string,
      apiKey: string,
    ) => Effect.Effect<string, LlmRouterCredentialError>;
    readonly setSecretReference: (
      accountId: string,
      reference: SecretReference,
    ) => Effect.Effect<string, LlmRouterCredentialError>;
    readonly setOAuthTokens: (
      accountId: string,
      tokens: Omit<OAuthStoredCredential, "kind">,
    ) => Effect.Effect<string, LlmRouterCredentialError>;
    readonly removeCredential: (accountId: string) => Effect.Effect<void, LlmRouterCredentialError>;
  }
>()("thesubject/llmRouter/LlmRouterCredentials") {}

const make = Effect.gen(function* () {
  const secretStore = yield* ServerSecretStore.ServerSecretStore;
  const digest = yield* Digest.Digest;
  const secretResolver = yield* Effect.serviceOption(SecretResolver.SecretResolver);
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  const secretKeyRefForAccount: LlmRouterCredentials["Service"]["secretKeyRefForAccount"] =
    Effect.fn("LlmRouterCredentials.secretKeyRefForAccount")(function* (accountId) {
      const hash = yield* digest
        .digest(Digest.sha256, textEncoder.encode(`${accountId.length}:${accountId}`))
        .pipe(
          Effect.map(Hex.encode),
          Effect.mapError(
            (cause) =>
              new LlmRouterCredentialError({
                operation: "hash_ref",
                accountId,
                reason: "digest_failed",
                cause,
              }),
          ),
        );
      return `llm-router-account-${hash}`;
    });

  const getCredential: LlmRouterCredentials["Service"]["getCredential"] = Effect.fn(
    "LlmRouterCredentials.getCredential",
  )(function* (accountId) {
    const key = yield* secretKeyRefForAccount(accountId);
    const bytes = yield* secretStore.get(key).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterCredentialError({
            operation: "read",
            accountId,
            reason: "secret_store_failed",
            cause,
          }),
      ),
    );
    if (Option.isNone(bytes)) {
      return Option.none();
    }
    const decoded = yield* decodeStoredCredential(textDecoder.decode(bytes.value)).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterCredentialError({
            operation: "decode",
            accountId,
            reason: "credential_corrupt",
            cause,
          }),
      ),
    );
    return Option.some(decoded);
  });

  const hasCredential: LlmRouterCredentials["Service"]["hasCredential"] = Effect.fn(
    "LlmRouterCredentials.hasCredential",
  )(function* (accountId) {
    const key = yield* secretKeyRefForAccount(accountId);
    const bytes = yield* secretStore.get(key).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterCredentialError({
            operation: "exists",
            accountId,
            reason: "secret_store_failed",
            cause,
          }),
      ),
    );
    return Option.isSome(bytes);
  });

  const writeCredential = Effect.fnUntraced(function* (
    accountId: string,
    operation: string,
    credential: StoredAccountCredential,
  ) {
    const key = yield* secretKeyRefForAccount(accountId);
    const encoded = yield* encodeStoredCredential(credential).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterCredentialError({
            operation,
            accountId,
            reason: "credential_corrupt",
            cause,
          }),
      ),
    );
    yield* secretStore.set(key, textEncoder.encode(encoded)).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterCredentialError({
            operation,
            accountId,
            reason: "secret_store_failed",
            cause,
          }),
      ),
    );
    return key;
  });

  const setApiKey: LlmRouterCredentials["Service"]["setApiKey"] = Effect.fn(
    "LlmRouterCredentials.setApiKey",
  )(function* (accountId, apiKey) {
    return yield* writeCredential(accountId, "set_api_key", {
      kind: "api-key",
      apiKey,
    });
  });

  const setSecretReference: LlmRouterCredentials["Service"]["setSecretReference"] = Effect.fn(
    "LlmRouterCredentials.setSecretReference",
  )(function* (accountId, reference) {
    return yield* writeCredential(accountId, "set_secret_reference", {
      kind: "secret-ref",
      reference,
    });
  });

  const setOAuthTokens: LlmRouterCredentials["Service"]["setOAuthTokens"] = Effect.fn(
    "LlmRouterCredentials.setOAuthTokens",
  )(function* (accountId, tokens) {
    return yield* writeCredential(accountId, "set_oauth_tokens", {
      kind: "oauth",
      ...tokens,
    });
  });

  const resolveSecretToken: LlmRouterCredentials["Service"]["resolveSecretToken"] = Effect.fn(
    "LlmRouterCredentials.resolveSecretToken",
  )(function* (accountId) {
    const stored = yield* getCredential(accountId);
    if (Option.isNone(stored)) {
      return Option.none();
    }
    const cred = stored.value;
    if (cred.kind === "api-key") {
      return cred.apiKey.trim().length > 0 ? Option.some(cred.apiKey) : Option.none();
    }
    if (cred.kind === "oauth") {
      return cred.accessToken.trim().length > 0 ? Option.some(cred.accessToken) : Option.none();
    }
    if (Option.isNone(secretResolver)) {
      return yield* new LlmRouterCredentialError({
        operation: "resolve_secret_ref",
        accountId,
        reason: "secret_reference_unresolved",
      });
    }
    const [resolved] = yield* secretResolver.value.read([cred.reference]);
    if (resolved === undefined || resolved.trim().length === 0) {
      return yield* new LlmRouterCredentialError({
        operation: "resolve_secret_ref",
        accountId,
        reason: "secret_reference_unresolved",
      });
    }
    return Option.some(resolved);
  });

  const removeCredential: LlmRouterCredentials["Service"]["removeCredential"] = Effect.fn(
    "LlmRouterCredentials.removeCredential",
  )(function* (accountId) {
    const key = yield* secretKeyRefForAccount(accountId);
    yield* secretStore.remove(key).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterCredentialError({
            operation: "remove",
            accountId,
            reason: "secret_store_failed",
            cause,
          }),
      ),
    );
  });

  return LlmRouterCredentials.of({
    secretKeyRefForAccount,
    hasCredential,
    getCredential,
    resolveSecretToken,
    setApiKey,
    setSecretReference,
    setOAuthTokens,
    removeCredential,
  });
});

export const layer = Layer.effect(LlmRouterCredentials, make);
