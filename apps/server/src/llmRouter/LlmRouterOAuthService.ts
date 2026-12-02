import {
  type LlmRouterAccountMetadata,
  type LlmRouterOAuthCancelInput,
  type LlmRouterOAuthCancelResult,
  type LlmRouterOAuthCompleteInput,
  type LlmRouterOAuthCompleteResult,
  type LlmRouterOAuthFlowPhase,
  type LlmRouterOAuthStartInput,
  type LlmRouterOAuthStartResult,
  type LlmRouterProviderConfig,
  ProviderInstanceId,
  ProviderSetupError,
} from "@thesubject/contracts";
import type * as ProviderAuth from "@thesubject/provider-core/server/auth";
import * as ProviderAuthFlow from "@thesubject/provider-core/server/providerAuthFlow";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { timingSafeEqualBase64Url } from "../auth/utils.ts";
import * as LlmRouterCredentials from "./LlmRouterCredentials.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

export type LlmRouterOAuthProtocol =
  | "oauth-openai"
  | "oauth-anthropic"
  | "oauth-gemini"
  | "oauth-copilot"
  | "oauth-oidc";

export interface LlmRouterOAuthAdapter {
  readonly protocol: LlmRouterOAuthProtocol;
  readonly flowMode: "pkce" | "device-code";
  readonly clientId: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly deviceAuthorizationEndpoint?: string | undefined;
  readonly discoveryEndpoint?: string | undefined;
  readonly revocationEndpoint?: string | undefined;
  readonly defaultScopes: ReadonlyArray<string>;
  readonly defaultRedirectUri: string;
  readonly extraAuthorizeParams?: Readonly<Record<string, string>> | undefined;
}

const OAuthTokenResponseSchema = Schema.Struct({
  access_token: Schema.NonEmptyString,
  refresh_token: Schema.optionalKey(Schema.String),
  token_type: Schema.optionalKey(Schema.String),
  expires_in: Schema.optionalKey(Schema.Number),
  scope: Schema.optionalKey(Schema.String),
  id_token: Schema.optionalKey(Schema.String),
});

const DeviceCodeResponseSchema = Schema.Struct({
  device_code: Schema.NonEmptyString,
  user_code: Schema.NonEmptyString,
  verification_uri: Schema.NonEmptyString,
  verification_uri_complete: Schema.optionalKey(Schema.String),
  expires_in: Schema.Number,
  interval: Schema.optionalKey(Schema.Number),
});

const OidcDiscoverySchema = Schema.Struct({
  authorization_endpoint: Schema.NonEmptyString,
  token_endpoint: Schema.NonEmptyString,
  device_authorization_endpoint: Schema.optionalKey(Schema.String),
  revocation_endpoint: Schema.optionalKey(Schema.String),
});

const OAuthErrorBodySchema = Schema.Struct({
  error: Schema.String,
  error_description: Schema.optionalKey(Schema.String),
});

const decodeTokenResponse = HttpClientResponse.schemaBodyJson(OAuthTokenResponseSchema);
const decodeDeviceCodeResponse = HttpClientResponse.schemaBodyJson(DeviceCodeResponseSchema);
const decodeOidcDiscovery = HttpClientResponse.schemaBodyJson(OidcDiscoverySchema);
const decodeOAuthErrorBody = Schema.decodeUnknownOption(OAuthErrorBodySchema);

export const LlmRouterOAuthErrorReason = Schema.Literals([
  "unsupported_protocol",
  "provider_not_found",
  "account_not_found",
  "flow_not_found",
  "missing_client_id",
  "missing_endpoint",
  "state_mismatch",
  "missing_code",
  "token_exchange_failed",
  "device_code_failed",
  "missing_refresh_token",
  "refresh_failed",
  "credential_error",
  "store_error",
  "cancelled",
]);
export type LlmRouterOAuthErrorReason = typeof LlmRouterOAuthErrorReason.Type;

export class LlmRouterOAuthError extends Schema.TaggedError<
  LlmRouterOAuthError,
  { readonly brand: unique symbol }
>()("LlmRouterOAuthError", {
  operation: Schema.String,
  protocol: Schema.optionalKey(Schema.String),
  accountId: Schema.optionalKey(Schema.String),
  reason: LlmRouterOAuthErrorReason,
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return `OAuth ${this.operation} failed (${this.reason}).`;
  }
}

export const isLlmRouterOAuthError = Schema.is(LlmRouterOAuthError);

export function isOAuthProtocol(protocol: string): protocol is LlmRouterOAuthProtocol {
  return (
    protocol === "oauth-openai" ||
    protocol === "oauth-anthropic" ||
    protocol === "oauth-gemini" ||
    protocol === "oauth-copilot" ||
    protocol === "oauth-oidc"
  );
}

const OAUTH_REQUEST_TIMEOUT = Duration.seconds(20);
const TOKEN_REFRESH_LEEWAY_MS = 60_000;
const FLOW_TTL_MS = 300_000;
const FLOW_OWNER = "llm-router";

const DefaultAdapterConfigsEffect = Config.all({
  openaiClientId: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_OPENAI_CLIENT_ID").pipe(
    Config.withDefault(""),
  ),
  anthropicClientId: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_ANTHROPIC_CLIENT_ID").pipe(
    Config.withDefault(""),
  ),
  geminiClientId: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_GEMINI_CLIENT_ID").pipe(
    Config.withDefault(""),
  ),
  copilotClientId: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_COPILOT_CLIENT_ID").pipe(
    Config.withDefault(""),
  ),
  oidcClientId: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_OIDC_CLIENT_ID").pipe(
    Config.withDefault(""),
  ),
  oidcAuthUrl: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_OIDC_AUTHORIZE_URL").pipe(
    Config.withDefault(""),
  ),
  oidcTokenUrl: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_OIDC_TOKEN_URL").pipe(
    Config.withDefault(""),
  ),
  oidcDiscoveryUrl: Config.String("THESUBJECT_LLM_ROUTER_OAUTH_OIDC_DISCOVERY_URL").pipe(
    Config.withDefault(""),
  ),
});

interface ActiveOAuthFlow {
  readonly flowId: string;
  readonly providerId: string;
  readonly accountId: string;
  readonly protocol: LlmRouterOAuthProtocol;
  readonly adapter: LlmRouterOAuthAdapter;
  readonly controller: ProviderAuth.ProviderAuthController;
  readonly mode: "pkce" | "device-code";
  readonly expectedState: string | null;
  readonly codeVerifier: string | null;
  readonly redirectUri: string;
  readonly deviceCode: string | null;
  readonly completeSignal: Deferred.Deferred<
    { readonly callbackUrl?: string; readonly code?: string; readonly state?: string },
    LlmRouterOAuthError
  >;
  readonly completionResult: Deferred.Deferred<LlmRouterAccountMetadata, LlmRouterOAuthError>;
}

function readHeaderCaseInsensitive(
  headers: Readonly<Record<string, string>>,
  target: string,
): string | undefined {
  const lower = target.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && v.trim().length > 0) return v.trim();
  }
  return undefined;
}

export class LlmRouterOAuthService extends Context.Service<
  LlmRouterOAuthService,
  {
    readonly registerAdapter: (adapter: LlmRouterOAuthAdapter) => Effect.Effect<void>;
    readonly getAdapter: (
      protocol: LlmRouterOAuthProtocol,
      provider?: LlmRouterProviderConfig,
    ) => Effect.Effect<LlmRouterOAuthAdapter, LlmRouterOAuthError>;
    readonly start: (
      input: LlmRouterOAuthStartInput,
    ) => Effect.Effect<LlmRouterOAuthStartResult, LlmRouterOAuthError>;
    readonly complete: (
      input: LlmRouterOAuthCompleteInput,
    ) => Effect.Effect<LlmRouterOAuthCompleteResult, LlmRouterOAuthError>;
    readonly cancel: (
      input: LlmRouterOAuthCancelInput,
    ) => Effect.Effect<LlmRouterOAuthCancelResult, LlmRouterOAuthError>;
    readonly logout: (
      accountId: string,
    ) => Effect.Effect<LlmRouterAccountMetadata, LlmRouterOAuthError>;
    readonly getValidAccessToken: (
      provider: LlmRouterProviderConfig,
      accountId: string,
    ) => Effect.Effect<string, LlmRouterOAuthError>;
  }
>()("thesubject/llmRouter/LlmRouterOAuthService") {}

const make = Effect.gen(function* () {
  const store = yield* LlmRouterStore.LlmRouterStore;
  const credentials = yield* LlmRouterCredentials.LlmRouterCredentials;
  const httpClient = yield* HttpClient.HttpClient;
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;
  const serviceScope = yield* Scope.Scope;

  const envDefaults = yield* DefaultAdapterConfigsEffect.pipe(
    Effect.orElseSucceed(() => ({
      openaiClientId: "",
      anthropicClientId: "",
      geminiClientId: "",
      copilotClientId: "",
      oidcClientId: "",
      oidcAuthUrl: "",
      oidcTokenUrl: "",
      oidcDiscoveryUrl: "",
    })),
  );

  const adapters = new Map<LlmRouterOAuthProtocol, LlmRouterOAuthAdapter>([
    [
      "oauth-openai",
      {
        protocol: "oauth-openai",
        flowMode: "pkce",
        clientId: envDefaults.openaiClientId,
        authorizationEndpoint: "https://auth.openai.com/oauth/authorize",
        tokenEndpoint: "https://auth.openai.com/oauth/token",
        defaultScopes: ["openid", "profile", "email", "offline_access"],
        defaultRedirectUri: "http://127.0.0.1:1455/auth/callback",
      },
    ],
    [
      "oauth-anthropic",
      {
        protocol: "oauth-anthropic",
        flowMode: "pkce",
        clientId: envDefaults.anthropicClientId,
        authorizationEndpoint: "https://claude.ai/oauth/authorize",
        tokenEndpoint: "https://console.anthropic.com/v1/oauth/token",
        defaultScopes: ["org:create_api_key", "user:profile", "user:inference"],
        defaultRedirectUri: "http://127.0.0.1:1456/auth/callback",
      },
    ],
    [
      "oauth-gemini",
      {
        protocol: "oauth-gemini",
        flowMode: "pkce",
        clientId: envDefaults.geminiClientId,
        authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenEndpoint: "https://oauth2.googleapis.com/token",
        revocationEndpoint: "https://oauth2.googleapis.com/revoke",
        defaultScopes: [
          "https://www.googleapis.com/auth/cloud-platform",
          "https://www.googleapis.com/auth/userinfo.email",
        ],
        defaultRedirectUri: "http://127.0.0.1:1457/auth/callback",
        extraAuthorizeParams: { access_type: "offline", prompt: "consent" },
      },
    ],
    [
      "oauth-copilot",
      {
        protocol: "oauth-copilot",
        flowMode: "device-code",
        clientId: envDefaults.copilotClientId,
        authorizationEndpoint: "https://github.com/login/oauth/authorize",
        deviceAuthorizationEndpoint: "https://github.com/login/device/code",
        tokenEndpoint: "https://github.com/login/oauth/access_token",
        defaultScopes: ["read:user"],
        defaultRedirectUri: "http://127.0.0.1:1458/auth/callback",
      },
    ],
    [
      "oauth-oidc",
      {
        protocol: "oauth-oidc",
        flowMode: "pkce",
        clientId: envDefaults.oidcClientId,
        authorizationEndpoint: envDefaults.oidcAuthUrl,
        tokenEndpoint: envDefaults.oidcTokenUrl,
        ...(envDefaults.oidcDiscoveryUrl
          ? { discoveryEndpoint: envDefaults.oidcDiscoveryUrl }
          : {}),
        defaultScopes: ["openid", "profile", "email", "offline_access"],
        defaultRedirectUri: "http://127.0.0.1:1459/auth/callback",
      },
    ],
  ]);

  const activeFlows = new Map<string, ActiveOAuthFlow>();
  const accountRefreshLocks = new Map<string, Semaphore.Semaphore>();

  const getAccountRefreshLock = (accountId: string): Semaphore.Semaphore => {
    let lock = accountRefreshLocks.get(accountId);
    if (!lock) {
      lock = Semaphore.makeUnsafe(1);
      accountRefreshLocks.set(accountId, lock);
    }
    return lock;
  };

  const registerAdapter: LlmRouterOAuthService["Service"]["registerAdapter"] = (adapter) =>
    Effect.sync(() => {
      adapters.set(adapter.protocol, adapter);
    });

  const resolveAdapterWithOverrides = Effect.fn("LlmRouterOAuthService.resolveAdapter")(function* (
    protocol: LlmRouterOAuthProtocol,
    provider?: LlmRouterProviderConfig,
  ) {
    const base = adapters.get(protocol);
    if (!base) {
      return yield* new LlmRouterOAuthError({
        operation: "resolve_adapter",
        protocol,
        reason: "unsupported_protocol",
      });
    }
    const headers = provider?.defaultHeaders ?? {};
    const headerClientId = readHeaderCaseInsensitive(headers, "x-oauth-client-id");
    const headerAuthorizeUrl = readHeaderCaseInsensitive(headers, "x-oauth-authorize-url");
    const headerTokenUrl = readHeaderCaseInsensitive(headers, "x-oauth-token-url");
    const headerDeviceUrl = readHeaderCaseInsensitive(headers, "x-oauth-device-url");
    const headerDiscoveryUrl = readHeaderCaseInsensitive(headers, "x-oauth-discovery-url");
    const headerRedirectUri = readHeaderCaseInsensitive(headers, "x-oauth-redirect-uri");
    const headerScopes = readHeaderCaseInsensitive(headers, "x-oauth-scopes");
    const headerFlowMode = readHeaderCaseInsensitive(headers, "x-oauth-flow-mode");

    let authorizationEndpoint = headerAuthorizeUrl ?? base.authorizationEndpoint;
    let tokenEndpoint = headerTokenUrl ?? base.tokenEndpoint;
    let deviceAuthorizationEndpoint = headerDeviceUrl ?? base.deviceAuthorizationEndpoint;
    let revocationEndpoint = base.revocationEndpoint;
    const discoveryEndpoint = headerDiscoveryUrl ?? base.discoveryEndpoint;

    if (
      protocol === "oauth-oidc" &&
      discoveryEndpoint &&
      (!authorizationEndpoint || !tokenEndpoint)
    ) {
      const discovery = yield* HttpClientRequest.get(discoveryEndpoint).pipe(
        httpClient.pipe(HttpClient.filterStatusOk).execute,
        Effect.flatMap(decodeOidcDiscovery),
        Effect.timeout(OAUTH_REQUEST_TIMEOUT),
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "oidc_discovery",
              protocol,
              reason: "missing_endpoint",
              cause,
            }),
        ),
      );
      authorizationEndpoint = authorizationEndpoint || discovery.authorization_endpoint;
      tokenEndpoint = tokenEndpoint || discovery.token_endpoint;
      deviceAuthorizationEndpoint =
        deviceAuthorizationEndpoint ?? discovery.device_authorization_endpoint;
      revocationEndpoint = revocationEndpoint ?? discovery.revocation_endpoint;
    }

    return {
      ...base,
      flowMode:
        headerFlowMode === "device-code" || headerFlowMode === "pkce"
          ? headerFlowMode
          : base.flowMode,
      clientId: headerClientId ?? base.clientId,
      authorizationEndpoint,
      tokenEndpoint,
      ...(deviceAuthorizationEndpoint !== undefined ? { deviceAuthorizationEndpoint } : {}),
      ...(discoveryEndpoint !== undefined ? { discoveryEndpoint } : {}),
      ...(revocationEndpoint !== undefined ? { revocationEndpoint } : {}),
      defaultRedirectUri: headerRedirectUri ?? base.defaultRedirectUri,
      defaultScopes: headerScopes
        ? headerScopes
            .split(/[\s,]+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        : base.defaultScopes,
    } satisfies LlmRouterOAuthAdapter;
  });

  const getAdapter: LlmRouterOAuthService["Service"]["getAdapter"] = Effect.fn(
    "LlmRouterOAuthService.getAdapter",
  )(function* (protocol, provider) {
    return yield* resolveAdapterWithOverrides(protocol, provider);
  });

  const exchangeParamsForTokens = Effect.fn("LlmRouterOAuthService.exchangeTokens")(function* (
    adapter: LlmRouterOAuthAdapter,
    params: Record<string, string>,
    operation: string,
    accountId: string,
  ) {
    const request = HttpClientRequest.post(adapter.tokenEndpoint).pipe(
      HttpClientRequest.setHeader("accept", "application/json"),
      HttpClientRequest.bodyUrlParams(params),
    );
    const response = yield* httpClient.execute(request).pipe(
      Effect.timeout(OAUTH_REQUEST_TIMEOUT),
      Effect.mapError(
        (cause) =>
          new LlmRouterOAuthError({
            operation,
            protocol: adapter.protocol,
            accountId,
            reason: operation === "refresh" ? "refresh_failed" : "token_exchange_failed",
            cause,
          }),
      ),
    );
    if (response.status < 200 || response.status >= 300) {
      const errorJson = yield* response.json.pipe(Effect.orElseSucceed(() => null));
      const parsedError = decodeOAuthErrorBody(errorJson);
      return yield* new LlmRouterOAuthError({
        operation,
        protocol: adapter.protocol,
        accountId,
        reason: operation === "refresh" ? "refresh_failed" : "token_exchange_failed",
        ...(Option.isSome(parsedError) ? { cause: parsedError.value.error } : {}),
      });
    }
    return yield* decodeTokenResponse(response).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterOAuthError({
            operation,
            protocol: adapter.protocol,
            accountId,
            reason: operation === "refresh" ? "refresh_failed" : "token_exchange_failed",
            cause,
          }),
      ),
    );
  });

  const persistOAuthTokens = Effect.fn("LlmRouterOAuthService.persistOAuthTokens")(function* (
    accountId: string,
    adapter: LlmRouterOAuthAdapter,
    tokens: typeof OAuthTokenResponseSchema.Type,
    fallbackRefreshToken: string | null = null,
  ) {
    const nowMs = yield* Clock.currentTimeMillis;
    const expiresAtMs =
      tokens.expires_in !== undefined && Number.isFinite(tokens.expires_in) && tokens.expires_in > 0
        ? nowMs + Math.round(tokens.expires_in * 1000)
        : null;
    const secretKeyRef = yield* credentials
      .setOAuthTokens(accountId, {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? fallbackRefreshToken,
        expiresAtMs,
        ...(tokens.token_type !== undefined ? { tokenType: tokens.token_type } : {}),
        ...(tokens.scope !== undefined ? { scope: tokens.scope } : {}),
        ...(tokens.id_token !== undefined ? { idToken: tokens.id_token } : {}),
        clientId: adapter.clientId,
        tokenEndpoint: adapter.tokenEndpoint,
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "persist_tokens",
              protocol: adapter.protocol,
              accountId,
              reason: "credential_error",
              cause,
            }),
        ),
      );

    const updated = yield* store
      .updateAccountRuntimeState({
        accountId,
        circuitState: "closed",
        cooldownUntil: null,
        consecutiveFailures: 0,
        lastErrorCategory: null,
        quotaResetAt: null,
        ewmaLatencyMs: 0,
        ewmaSuccessRate: 1,
        secretKeyRef,
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "update_account",
              protocol: adapter.protocol,
              accountId,
              reason: "store_error",
              cause,
            }),
        ),
      );
    if (!updated) {
      return yield* new LlmRouterOAuthError({
        operation: "update_account",
        protocol: adapter.protocol,
        accountId,
        reason: "account_not_found",
      });
    }
    return LlmRouterStore.toAccountMetadata(updated, true);
  });

  const start: LlmRouterOAuthService["Service"]["start"] = Effect.fn("LlmRouterOAuthService.start")(
    function* (input) {
      const provider = yield* store.getProvider(input.providerId).pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "start",
              reason: "store_error",
              cause,
            }),
        ),
      );
      if (!provider) {
        return yield* new LlmRouterOAuthError({
          operation: "start",
          reason: "provider_not_found",
        });
      }
      if (!isOAuthProtocol(provider.protocol)) {
        return yield* new LlmRouterOAuthError({
          operation: "start",
          protocol: provider.protocol,
          reason: "unsupported_protocol",
        });
      }

      const adapter = yield* resolveAdapterWithOverrides(provider.protocol, provider);
      if (!adapter.clientId.trim()) {
        return yield* new LlmRouterOAuthError({
          operation: "start",
          protocol: adapter.protocol,
          reason: "missing_client_id",
        });
      }

      const accountId =
        input.accountId ??
        `acct_${yield* random.uuidV4().pipe(Effect.map((id) => id.replaceAll("-", "").slice(0, 12)))}`;
      const existingAccount = yield* store.getAccount(accountId).pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "start",
              protocol: adapter.protocol,
              accountId,
              reason: "store_error",
              cause,
            }),
        ),
      );
      const accountRow = yield* store
        .upsertAccount({
          id: accountId,
          providerId: provider.id,
          label: input.label ?? existingAccount?.label ?? `${provider.name} OAuth`,
          authType: "oauth",
          secretKeyRef: existingAccount?.secretKeyRef ?? null,
          weight: existingAccount?.weight ?? 1,
          priority: existingAccount?.priority ?? 100,
          enabled: existingAccount?.enabled ?? true,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new LlmRouterOAuthError({
                operation: "start",
                protocol: adapter.protocol,
                accountId,
                reason: "store_error",
                cause,
              }),
          ),
        );

      const scopes = input.scopes && input.scopes.length > 0 ? input.scopes : adapter.defaultScopes;
      const redirectUri = input.returnUrl?.trim() || adapter.defaultRedirectUri;

      const completeSignal = yield* Deferred.make<
        { readonly callbackUrl?: string; readonly code?: string; readonly state?: string },
        LlmRouterOAuthError
      >();
      const completionResult = yield* Deferred.make<
        LlmRouterAccountMetadata,
        LlmRouterOAuthError
      >();
      const readyInteraction = yield* Deferred.make<
        {
          readonly flowId: string;
          readonly authorizationUrl: string;
          readonly userCode: string | null;
          readonly expiresAt: string;
        },
        LlmRouterOAuthError
      >();

      let expectedState: string | null = null;
      let codeVerifier: string | null = null;
      let deviceCode: string | null = null;

      const instanceSlug = accountRow.id.replace(/[^a-z0-9_-]/gi, "-").toLowerCase();
      const bindingKey = yield* credentials.secretKeyRefForAccount(accountRow.id).pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "start",
              protocol: adapter.protocol,
              accountId: accountRow.id,
              reason: "credential_error",
              cause,
            }),
        ),
      );

      const controller = yield* ProviderAuthFlow.make({
        instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
        credentialBinding: { owner: "t3", key: bindingKey },
        methods: Effect.succeed([
          {
            id: adapter.flowMode,
            name: adapter.flowMode === "device-code" ? "Device code sign-in" : "Browser sign-in",
            description: null,
            type: "credentials",
          },
        ]),
        defaultMethodId: adapter.flowMode,
        timeoutMs: FLOW_TTL_MS,
        authenticate: Effect.fn("LlmRouterOAuthService.authenticateFlow")(
          function* (_methodId, context) {
            const expiresAtIso = DateTime.formatIso(DateTime.makeUnsafe(context.expiresAt));
            if (adapter.flowMode === "device-code") {
              const deviceEndpoint = adapter.deviceAuthorizationEndpoint;
              if (!deviceEndpoint) {
                const err = new LlmRouterOAuthError({
                  operation: "start",
                  protocol: adapter.protocol,
                  accountId: accountRow.id,
                  reason: "missing_endpoint",
                });
                yield* Deferred.fail(readyInteraction, err);
                return yield* new ProviderSetupError({
                  instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                  operation: "start",
                  detail: "Device authorization endpoint is not configured.",
                });
              }

              const deviceResponse = yield* HttpClientRequest.post(deviceEndpoint).pipe(
                HttpClientRequest.setHeader("accept", "application/json"),
                HttpClientRequest.bodyUrlParams({
                  client_id: adapter.clientId,
                  scope: scopes.join(" "),
                }),
                httpClient.pipe(HttpClient.filterStatusOk).execute,
                Effect.flatMap(decodeDeviceCodeResponse),
                Effect.timeout(OAUTH_REQUEST_TIMEOUT),
                Effect.mapError(
                  (cause) =>
                    new LlmRouterOAuthError({
                      operation: "device_authorize",
                      protocol: adapter.protocol,
                      accountId: accountRow.id,
                      reason: "device_code_failed",
                      cause,
                    }),
                ),
                Effect.tapError((err) => Deferred.fail(readyInteraction, err)),
                Effect.mapError(
                  () =>
                    new ProviderSetupError({
                      instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                      operation: "start",
                      detail: "Failed to start device authorization.",
                    }),
                ),
              );

              deviceCode = deviceResponse.device_code;
              const authUrl =
                deviceResponse.verification_uri_complete ?? deviceResponse.verification_uri;
              yield* context.setInteraction({
                type: "deviceCode",
                id: context.flowId,
                url: authUrl,
                userCode: deviceResponse.user_code,
              });
              yield* Deferred.succeed(readyInteraction, {
                flowId: context.flowId,
                authorizationUrl: authUrl,
                userCode: deviceResponse.user_code,
                expiresAt: expiresAtIso,
              });

              const completion = yield* Deferred.await(completeSignal).pipe(
                Effect.mapError(
                  () =>
                    new ProviderSetupError({
                      instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                      operation: "complete",
                      detail: "Sign-in cancelled.",
                    }),
                ),
              );
              yield* context.verifying;

              const tokenResult = yield* (
                completion.code
                  ? exchangeParamsForTokens(
                      adapter,
                      {
                        grant_type: "authorization_code",
                        code: completion.code,
                        client_id: adapter.clientId,
                        redirect_uri: redirectUri,
                      },
                      "complete",
                      accountRow.id,
                    )
                  : exchangeParamsForTokens(
                      adapter,
                      {
                        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
                        device_code: deviceCode,
                        client_id: adapter.clientId,
                      },
                      "complete",
                      accountRow.id,
                    )
              ).pipe(
                Effect.tapError((err) => Deferred.fail(completionResult, err)),
                Effect.mapError(
                  () =>
                    new ProviderSetupError({
                      instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                      operation: "complete",
                      detail: "Failed to exchange device code for tokens.",
                    }),
                ),
              );

              const savedAccount = yield* persistOAuthTokens(
                accountRow.id,
                adapter,
                tokenResult,
              ).pipe(
                Effect.tapError((err) => Deferred.fail(completionResult, err)),
                Effect.mapError(
                  () =>
                    new ProviderSetupError({
                      instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                      operation: "complete",
                      detail: "Failed to store OAuth tokens.",
                    }),
                ),
              );
              yield* Deferred.succeed(completionResult, savedAccount);
              return;
            }

            if (!adapter.authorizationEndpoint || !adapter.tokenEndpoint) {
              const err = new LlmRouterOAuthError({
                operation: "start",
                protocol: adapter.protocol,
                accountId: accountRow.id,
                reason: "missing_endpoint",
              });
              yield* Deferred.fail(readyInteraction, err);
              return yield* new ProviderSetupError({
                instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                operation: "start",
                detail: "OAuth endpoints are not configured.",
              });
            }

            const verifier = Base64Url.encode(yield* random.randomBytes(32));
            const challenge = Base64Url.encode(
              yield* digest
                .digest(Digest.sha256, new TextEncoder().encode(verifier))
                .pipe(Effect.orDie),
            );
            const state = Base64Url.encode(yield* random.randomBytes(16));
            expectedState = state;
            codeVerifier = verifier;

            const authUrl = new URL(adapter.authorizationEndpoint);
            authUrl.searchParams.set("response_type", "code");
            authUrl.searchParams.set("client_id", adapter.clientId);
            authUrl.searchParams.set("redirect_uri", redirectUri);
            authUrl.searchParams.set("scope", scopes.join(" "));
            authUrl.searchParams.set("state", state);
            authUrl.searchParams.set("code_challenge", challenge);
            authUrl.searchParams.set("code_challenge_method", "S256");
            if (adapter.extraAuthorizeParams) {
              for (const [key, value] of Object.entries(adapter.extraAuthorizeParams)) {
                authUrl.searchParams.set(key, value);
              }
            }
            const authorizationUrl = authUrl.toString();

            yield* context.setInteraction(
              {
                type: "browser",
                id: context.flowId,
                url: authorizationUrl,
                requiresConsent: false,
                acceptsCallback: true,
              },
              undefined,
              Effect.fn("LlmRouterOAuthService.flowCallback")(function* (callbackUrl) {
                yield* Deferred.succeed(completeSignal, { callbackUrl });
              }),
            );

            yield* Deferred.succeed(readyInteraction, {
              flowId: context.flowId,
              authorizationUrl,
              userCode: null,
              expiresAt: expiresAtIso,
            });

            const completion = yield* Deferred.await(completeSignal).pipe(
              Effect.mapError(
                () =>
                  new ProviderSetupError({
                    instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                    operation: "complete",
                    detail: "Sign-in cancelled.",
                  }),
              ),
            );
            yield* context.verifying;

            let code = completion.code;
            let returnedState = completion.state;
            if (completion.callbackUrl) {
              const parsedUrl = new URL(completion.callbackUrl);
              code = code ?? parsedUrl.searchParams.get("code") ?? undefined;
              returnedState = returnedState ?? parsedUrl.searchParams.get("state") ?? undefined;
            }
            if (!code) {
              const err = new LlmRouterOAuthError({
                operation: "complete",
                protocol: adapter.protocol,
                accountId: accountRow.id,
                reason: "missing_code",
              });
              yield* Deferred.fail(completionResult, err);
              return yield* new ProviderSetupError({
                instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                operation: "complete",
                detail: "Missing authorization code.",
              });
            }
            if (
              expectedState &&
              (!returnedState || !timingSafeEqualBase64Url(returnedState, expectedState))
            ) {
              const err = new LlmRouterOAuthError({
                operation: "complete",
                protocol: adapter.protocol,
                accountId: accountRow.id,
                reason: "state_mismatch",
              });
              yield* Deferred.fail(completionResult, err);
              return yield* new ProviderSetupError({
                instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                operation: "complete",
                detail: "OAuth state verification failed.",
              });
            }

            const tokenResult = yield* exchangeParamsForTokens(
              adapter,
              {
                grant_type: "authorization_code",
                code,
                client_id: adapter.clientId,
                redirect_uri: redirectUri,
                code_verifier: codeVerifier,
              },
              "complete",
              accountRow.id,
            ).pipe(
              Effect.tapError((err) => Deferred.fail(completionResult, err)),
              Effect.mapError(
                () =>
                  new ProviderSetupError({
                    instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                    operation: "complete",
                    detail: "OAuth token exchange failed.",
                  }),
              ),
            );

            const savedAccount = yield* persistOAuthTokens(
              accountRow.id,
              adapter,
              tokenResult,
            ).pipe(
              Effect.tapError((err) => Deferred.fail(completionResult, err)),
              Effect.mapError(
                () =>
                  new ProviderSetupError({
                    instanceId: ProviderInstanceId.make(`llm-router-${instanceSlug}`),
                    operation: "complete",
                    detail: "Failed to save OAuth credentials.",
                  }),
              ),
            );
            yield* Deferred.succeed(completionResult, savedAccount);
          },
        ),
        logout: Effect.void,
      }).pipe(
        Effect.provideService(Scope.Scope, serviceScope),
        Effect.provideService(SecureRandom.SecureRandom, random),
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "start",
              protocol: adapter.protocol,
              accountId: accountRow.id,
              reason: "token_exchange_failed",
              cause,
            }),
        ),
      );

      const initialState = yield* controller.start(FLOW_OWNER).pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "start",
              protocol: adapter.protocol,
              accountId: accountRow.id,
              reason: "token_exchange_failed",
              cause,
            }),
        ),
      );

      const flowId = initialState.flowId ?? (yield* random.uuidV4());
      const interaction = yield* Deferred.await(readyInteraction);

      activeFlows.set(flowId, {
        flowId,
        providerId: provider.id,
        accountId: accountRow.id,
        protocol: adapter.protocol,
        adapter,
        controller,
        mode: adapter.flowMode,
        expectedState,
        codeVerifier,
        redirectUri,
        deviceCode,
        completeSignal,
        completionResult,
      });

      const phase: LlmRouterOAuthFlowPhase = "waiting";
      return {
        flowId,
        providerId: provider.id,
        accountId: accountRow.id,
        authorizationUrl: interaction.authorizationUrl,
        userCode: interaction.userCode,
        expiresAt: interaction.expiresAt,
        phase,
      };
    },
  );

  const complete: LlmRouterOAuthService["Service"]["complete"] = Effect.fn(
    "LlmRouterOAuthService.complete",
  )(function* (input) {
    const flow = activeFlows.get(input.flowId);
    if (!flow) {
      return yield* new LlmRouterOAuthError({
        operation: "complete",
        reason: "flow_not_found",
      });
    }

    yield* Deferred.succeed(flow.completeSignal, {
      ...(input.callbackUrl !== undefined ? { callbackUrl: input.callbackUrl } : {}),
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.state !== undefined ? { state: input.state } : {}),
    });

    const account = yield* Deferred.await(flow.completionResult).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          activeFlows.delete(input.flowId);
        }),
      ),
    );

    return {
      flowId: input.flowId,
      account,
      phase: "succeeded",
    };
  });

  const cancel: LlmRouterOAuthService["Service"]["cancel"] = Effect.fn(
    "LlmRouterOAuthService.cancel",
  )(function* (input) {
    const flow = activeFlows.get(input.flowId);
    if (!flow) {
      return { flowId: input.flowId, cancelled: false };
    }
    activeFlows.delete(input.flowId);
    yield* Deferred.fail(
      flow.completeSignal,
      new LlmRouterOAuthError({
        operation: "cancel",
        protocol: flow.protocol,
        accountId: flow.accountId,
        reason: "cancelled",
      }),
    ).pipe(Effect.ignore);
    yield* flow.controller.cancel(FLOW_OWNER, input.flowId).pipe(Effect.ignore);
    return { flowId: input.flowId, cancelled: true };
  });

  const logout: LlmRouterOAuthService["Service"]["logout"] = Effect.fn(
    "LlmRouterOAuthService.logout",
  )(function* (accountId) {
    const existing = yield* store.getAccount(accountId).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterOAuthError({
            operation: "logout",
            accountId,
            reason: "store_error",
            cause,
          }),
      ),
    );
    if (!existing) {
      return yield* new LlmRouterOAuthError({
        operation: "logout",
        accountId,
        reason: "account_not_found",
      });
    }
    yield* credentials.removeCredential(accountId).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterOAuthError({
            operation: "logout",
            accountId,
            reason: "credential_error",
            cause,
          }),
      ),
    );
    const updated = yield* store
      .updateAccountRuntimeState({
        accountId,
        circuitState: existing.circuitState,
        cooldownUntil: existing.cooldownUntil,
        consecutiveFailures: existing.consecutiveFailures,
        lastErrorCategory: existing.lastErrorCategory,
        quotaResetAt: existing.quotaResetAt,
        ewmaLatencyMs: existing.ewmaLatencyMs,
        ewmaSuccessRate: existing.ewmaSuccessRate,
        secretKeyRef: null,
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterOAuthError({
              operation: "logout",
              accountId,
              reason: "store_error",
              cause,
            }),
        ),
      );
    return LlmRouterStore.toAccountMetadata(updated ?? existing, false);
  });

  const getValidAccessToken: LlmRouterOAuthService["Service"]["getValidAccessToken"] = Effect.fn(
    "LlmRouterOAuthService.getValidAccessToken",
  )(function* (provider, accountId) {
    if (!isOAuthProtocol(provider.protocol)) {
      return yield* new LlmRouterOAuthError({
        operation: "refresh",
        protocol: provider.protocol,
        accountId,
        reason: "unsupported_protocol",
      });
    }
    const protocol = provider.protocol;

    const readCredential = credentials.getCredential(accountId).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterOAuthError({
            operation: "refresh",
            protocol: provider.protocol,
            accountId,
            reason: "credential_error",
            cause,
          }),
      ),
    );

    const isFresh = (cred: LlmRouterCredentials.OAuthStoredCredential, nowMs: number) =>
      cred.expiresAtMs === null || nowMs + TOKEN_REFRESH_LEEWAY_MS < cred.expiresAtMs;

    const initial = yield* readCredential;
    const nowBeforeLock = yield* Clock.currentTimeMillis;
    if (
      Option.isSome(initial) &&
      initial.value.kind === "oauth" &&
      isFresh(initial.value, nowBeforeLock)
    ) {
      return initial.value.accessToken;
    }

    // Single-flight refresh per account prevents concurrent requests from burning rotating refresh tokens.
    const lock = getAccountRefreshLock(accountId);
    return yield* lock.withPermit(
      Effect.gen(function* () {
        const current = yield* readCredential;
        if (Option.isNone(current) || current.value.kind !== "oauth") {
          return yield* new LlmRouterOAuthError({
            operation: "refresh",
            protocol: provider.protocol,
            accountId,
            reason: "account_not_found",
          });
        }
        const nowInsideLock = yield* Clock.currentTimeMillis;
        if (isFresh(current.value, nowInsideLock)) {
          return current.value.accessToken;
        }
        const refreshToken = current.value.refreshToken;
        if (!refreshToken) {
          return yield* new LlmRouterOAuthError({
            operation: "refresh",
            protocol: provider.protocol,
            accountId,
            reason: "missing_refresh_token",
          });
        }

        const adapter = yield* resolveAdapterWithOverrides(protocol, provider);
        const effectiveAdapter: LlmRouterOAuthAdapter = {
          ...adapter,
          clientId: current.value.clientId ?? adapter.clientId,
          tokenEndpoint: current.value.tokenEndpoint ?? adapter.tokenEndpoint,
        };
        const refreshed = yield* exchangeParamsForTokens(
          effectiveAdapter,
          {
            grant_type: "refresh_token",
            refresh_token: refreshToken,
            ...(effectiveAdapter.clientId ? { client_id: effectiveAdapter.clientId } : {}),
          },
          "refresh",
          accountId,
        );
        yield* persistOAuthTokens(accountId, effectiveAdapter, refreshed, refreshToken);
        return refreshed.access_token;
      }),
    );
  });

  return LlmRouterOAuthService.of({
    registerAdapter,
    getAdapter,
    start,
    complete,
    cancel,
    logout,
    getValidAccessToken,
  });
});

export const layer = Layer.effect(LlmRouterOAuthService, make);
