import {
  type LlmRouterAccountMetadata,
  type LlmRouterClearCacheInput,
  type LlmRouterClearCacheResult,
  type LlmRouterCombo,
  type LlmRouterCreateVirtualKeyInput,
  type LlmRouterDeleteAccountInput,
  type LlmRouterDeleteComboInput,
  type LlmRouterDeleteProviderInput,
  type LlmRouterDeleteResult,
  type LlmRouterErrorCategory,
  type LlmRouterGetMetricsInput,
  type LlmRouterGetMetricsResult,
  type LlmRouterGetSnapshotInput,
  type LlmRouterListLogsInput,
  type LlmRouterListLogsResult,
  type LlmRouterListModelsInput,
  type LlmRouterListModelsResult,
  type LlmRouterModelInfo,
  type LlmRouterOAuthCancelInput,
  type LlmRouterOAuthCancelResult,
  type LlmRouterOAuthCompleteInput,
  type LlmRouterOAuthCompleteResult,
  type LlmRouterOAuthLogoutInput,
  type LlmRouterOAuthStartInput,
  type LlmRouterOAuthStartResult,
  LlmRouterOperationError,
  type LlmRouterProtocol,
  type LlmRouterProviderConfig,
  type LlmRouterResetCircuitBreakerInput,
  type LlmRouterRevokeVirtualKeyInput,
  type LlmRouterSettingsSnapshot,
  type LlmRouterTestConnectionInput,
  type LlmRouterTestConnectionResult,
  type LlmRouterTruthBanditStats,
  type LlmRouterUpdateSettingsInput,
  type LlmRouterUpdateVirtualKeyInput,
  type LlmRouterUpsertAccountInput,
  type LlmRouterUpsertComboInput,
  type LlmRouterUpsertProviderInput,
  type LlmRouterVirtualKeyCreateResult,
  type LlmRouterVirtualKeyMetadata,
  SUBJECT_BUILTIN_MODEL_ALIASES,
} from "@thesubject/contracts";
import {
  isLoopbackEndpoint,
  type AiRoutingPolicy,
  type LocalAiRuntimeContract,
} from "@thesubject/intelligence";
import {
  computeRequestFingerprint,
  createIdempotencyTracker,
  createResponseCache,
  isRequestCacheable,
} from "@thesubject/llm-router/middleware/cache";
import { compressMessages } from "@thesubject/llm-router/middleware/compression";
import {
  createStreamSecretRestorer,
  maskMessagesSecrets,
  restoreMessageSecrets,
  screenToolOutput,
  type SecretVault,
} from "@thesubject/llm-router/middleware/guardrails";
import { createSessionAffinityStore } from "@thesubject/llm-router/routing/cacheEconomic";
import {
  classifyProviderFailure,
  createAccountPoolSelector,
  createCircuitBreakerRegistry,
  type CircuitBreakerRegistry,
  type FailureInput,
} from "@thesubject/llm-router/routing/circuitBreaker";
import {
  createPricingCatalog,
  type ModelPricingEntry,
} from "@thesubject/llm-router/routing/pricing";
import { scoreAndRoute, type RouterCandidate } from "@thesubject/llm-router/routing/scorer";
import {
  createTruthBandit,
  type TruthOutcomeSignal,
} from "@thesubject/llm-router/routing/truthBandit";
import {
  createAnthropicSseDecoder,
  fromAnthropicResponse,
  toAnthropicRequest,
} from "@thesubject/llm-router/translators/anthropic";
import {
  createGeminiSseDecoder,
  fromGeminiResponse,
  toGeminiRequest,
} from "@thesubject/llm-router/translators/gemini";
import {
  createOpenAiChatSseDecoder,
  createOpenAiResponsesSseDecoder,
  fromOpenAiChatResponse,
  fromOpenAiEmbeddingResponse,
  fromOpenAiResponsesResponse,
  toOpenAiChatRequest,
  toOpenAiEmbeddingRequest,
  toOpenAiResponsesRequest,
} from "@thesubject/llm-router/translators/openai";
import {
  estimateMessagesTokens,
  extractMessageText,
  type CanonicalChatRequest,
  type CanonicalChatResponse,
  type CanonicalEmbeddingRequest,
  type CanonicalEmbeddingResponse,
  type CanonicalMessage,
  type CanonicalResponsesRequest,
  type CanonicalResponsesResponse,
  type CanonicalStreamChunk,
  type CanonicalUsage,
} from "@thesubject/llm-router/types";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Mac from "effect/crypto/Mac";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Hex from "effect/encoding/Hex";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, type HttpClientResponse } from "effect/http";

import * as LlmRouterCredentials from "./LlmRouterCredentials.ts";
import * as LlmRouterOAuthService from "./LlmRouterOAuthService.ts";
import * as LlmRouterStore from "./LlmRouterStore.ts";

const AUTO_ROUTE_ALIASES: ReadonlyArray<{
  readonly id: string;
  readonly description: string;
}> = [
  { id: "auto/coding", description: "Verity coding profile" },
  { id: "auto/best", description: "Verity frontier quality profile" },
  { id: "auto/fast", description: "Verity low-latency profile" },
  { id: "auto/cheap", description: "Verity cost-optimized profile" },
  { id: "auto/local", description: "Verity local-only profile" },
  { id: "auto/reasoning", description: "Verity deep reasoning profile" },
];

const DEFAULT_UPSTREAM_TIMEOUT = Duration.seconds(120);
const TEST_CONNECTION_TIMEOUT = Duration.seconds(15);
const VIRTUAL_KEY_PREFIX = "sk-subj-";

const CachedChatResponseSchema = Schema.fromJsonString(Schema.Unknown);
const decodeCachedChatResponse = Schema.decodeUnknownEffect(CachedChatResponseSchema);
const encodeCachedChatResponse = Schema.encodeEffect(CachedChatResponseSchema);
const OpenAiModelsBodySchema = Schema.Struct({
  data: Schema.optionalKey(Schema.Array(Schema.Struct({ id: Schema.String }))),
  models: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.optionalKey(Schema.String),
        name: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
});
const decodeOpenAiModelsBody = Schema.decodeUnknownOption(OpenAiModelsBodySchema);
const ErrorEnvelopeSchema = Schema.Struct({
  error: Schema.optionalKey(
    Schema.Union([
      Schema.String,
      Schema.Struct({
        message: Schema.optionalKey(Schema.String),
        code: Schema.optionalKey(Schema.String),
        type: Schema.optionalKey(Schema.String),
      }),
    ]),
  ),
  message: Schema.optionalKey(Schema.String),
});
const decodeErrorEnvelope = Schema.decodeUnknownOption(ErrorEnvelopeSchema);

export const LlmRouterGatewayErrorCode = Schema.Literals([
  "unauthorized",
  "forbidden",
  "rate_limit_exceeded",
  "budget_exceeded",
  "idempotency_conflict",
  "idempotency_in_flight",
  "guardrail_blocked",
  "no_eligible_candidate",
  "upstream_failed",
  "invalid_request",
]);
export type LlmRouterGatewayErrorCode = typeof LlmRouterGatewayErrorCode.Type;

export class LlmRouterGatewayError extends Schema.TaggedError<
  LlmRouterGatewayError,
  { readonly brand: unique symbol }
>()("LlmRouterGatewayError", {
  code: LlmRouterGatewayErrorCode,
  httpStatus: Schema.Int,
  message: Schema.String,
  errorCategory: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(Schema.Defect()),
}) {}

export const isLlmRouterGatewayError = Schema.is(LlmRouterGatewayError);

export interface LlmRouterGatewayContext {
  readonly virtualKey?: LlmRouterVirtualKeyMetadata | undefined;
  readonly idempotencyKey?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly repoKey?: string | undefined;
  readonly language?: string | undefined;
  readonly taskKind?: string | undefined;
}

export interface LlmRouterGatewayChatInput {
  readonly request: CanonicalChatRequest;
  readonly context?: LlmRouterGatewayContext | undefined;
}

export interface LlmRouterGatewayResponsesInput {
  readonly request: CanonicalResponsesRequest;
  readonly context?: LlmRouterGatewayContext | undefined;
}

export interface LlmRouterGatewayEmbeddingInput {
  readonly request: CanonicalEmbeddingRequest;
  readonly context?: LlmRouterGatewayContext | undefined;
}

export interface LlmRouterRecordExecutionTruthInput {
  readonly repoKey?: string | undefined;
  readonly language?: string | undefined;
  readonly taskKind?: string | undefined;
  readonly providerModelKey: string;
  readonly signal: TruthOutcomeSignal;
  readonly latencyMs?: number | undefined;
  readonly weight?: number | undefined;
}

interface CandidateExecutionTarget {
  readonly provider: LlmRouterProviderConfig;
  readonly account: LlmRouterStore.StoredAccountRow;
  readonly modelId: string;
  readonly timeoutMs?: number | undefined;
  readonly maxRetries?: number | undefined;
}

function buildEndpointUrl(baseUrl: string, suffixPath: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (suffixPath.startsWith("/v1beta/")) {
    return trimmed.endsWith("/v1beta")
      ? `${trimmed}${suffixPath.slice("/v1beta".length)}`
      : `${trimmed}${suffixPath}`;
  }
  if (suffixPath.startsWith("/v1/")) {
    if (trimmed.endsWith("/v1")) {
      return `${trimmed}${suffixPath.slice("/v1".length)}`;
    }
    return `${trimmed}${suffixPath}`;
  }
  return `${trimmed}${suffixPath}`;
}

function isLocalRuntimeForProvider(provider: LlmRouterProviderConfig): boolean {
  return provider.locality === "local" && isLoopbackEndpoint(provider.baseUrl);
}

function buildRuntimeContract(
  provider: LlmRouterProviderConfig,
  modelId: string,
  pricingCatalog: ReturnType<typeof createPricingCatalog>,
): LocalAiRuntimeContract {
  const pricing = pricingCatalog.lookup(modelId, provider.id);
  const override = provider.pricingOverrides[modelId];
  const local = isLocalRuntimeForProvider(provider);
  return {
    id: `${provider.id}:${modelId}`,
    provider: provider.id,
    modelId,
    endpointUrl: provider.baseUrl,
    supportsStreaming: true,
    contextWindow: override?.contextWindow ?? pricing?.contextWindow ?? 128_000,
    locality: local ? "local" : "remote",
  };
}

function inferCapabilities(modelId: string) {
  const lower = modelId.toLowerCase();
  return {
    coding: true,
    tools: true,
    vision:
      lower.includes("claude") ||
      lower.includes("gpt-4") ||
      lower.includes("gpt-5") ||
      lower.includes("gemini"),
    reasoning:
      lower.includes("opus") ||
      lower.includes("sonnet") ||
      lower.includes("o3") ||
      lower.includes("o4") ||
      lower.includes("gpt-5") ||
      lower.includes("r1") ||
      lower.includes("reason") ||
      lower.includes("2.5-pro"),
  };
}

function responsesRequestToChatRequest(req: CanonicalResponsesRequest): CanonicalChatRequest {
  const messages: CanonicalMessage[] =
    typeof req.input === "string" ? [{ role: "user", content: req.input }] : [...req.input];
  return {
    model: req.model,
    messages,
    ...(req.instructions !== undefined ? { system: req.instructions } : {}),
    ...(req.tools !== undefined ? { tools: req.tools } : {}),
    ...(req.toolChoice !== undefined ? { toolChoice: req.toolChoice } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.topP !== undefined ? { topP: req.topP } : {}),
    ...(req.maxOutputTokens !== undefined ? { maxTokens: req.maxOutputTokens } : {}),
    ...(req.stream !== undefined ? { stream: req.stream } : {}),
    ...(req.reasoning?.effort !== undefined
      ? { thinking: { enabled: true, effort: req.reasoning.effort } }
      : {}),
    ...(req.textFormat !== undefined ? { responseFormat: req.textFormat } : {}),
    ...(req.metadata !== undefined ? { metadata: req.metadata } : {}),
  };
}

function chatResponseToResponsesResponse(res: CanonicalChatResponse): CanonicalResponsesResponse {
  const outputText = extractMessageText(res.message);
  return {
    id: res.id,
    model: res.model,
    status: res.finishReason === "length" ? "incomplete" : "completed",
    outputText,
    outputMessages: [res.message],
    toolCalls: res.message.toolCalls ?? [],
    ...(res.message.thinking !== undefined ? { thinking: res.message.thinking } : {}),
    usage: res.usage,
  };
}

function extractSessionId(
  context?: LlmRouterGatewayContext,
  req?: CanonicalChatRequest,
): string | undefined {
  return context?.sessionId ?? req?.metadata?.sessionId ?? req?.user;
}

function normalizeHttpHeaders(
  headers: HttpClientResponse.HttpClientResponse["headers"],
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v === "string") {
      out[k.toLowerCase()] = v;
    }
  }
  return out;
}

function parseUpstreamErrorBody(body: unknown): {
  readonly message?: string | undefined;
  readonly code?: string | undefined;
} {
  const decoded = decodeErrorEnvelope(body);
  if (Option.isNone(decoded)) return {};
  const err = decoded.value.error;
  if (typeof err === "string") {
    return { message: err };
  }
  if (err && typeof err === "object") {
    return {
      ...(err.message !== undefined ? { message: err.message } : {}),
      ...(err.code !== undefined ? { code: err.code } : {}),
    };
  }
  return decoded.value.message !== undefined ? { message: decoded.value.message } : {};
}

function estimateRequestCostUsd(
  pricing: ReturnType<typeof createPricingCatalog>,
  modelId: string,
  usage: CanonicalUsage,
  providerId: string,
): number {
  const exact = pricing.estimateCostUsd(modelId, usage, providerId);
  if (exact.matchedPattern !== null) return exact.totalCostUsd;
  return pricing.estimateCostUsd(modelId, usage).totalCostUsd;
}

function isPersistedCircuitOpen(account: LlmRouterStore.StoredAccountRow, nowMs: number): boolean {
  if (account.circuitState !== "open") return false;
  if (!account.cooldownUntil) return true;
  const untilMs = Date.parse(account.cooldownUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

export class LlmRouterService extends Context.Service<
  LlmRouterService,
  {
    readonly chatCompletion: (
      input: LlmRouterGatewayChatInput,
    ) => Effect.Effect<CanonicalChatResponse, LlmRouterGatewayError | LlmRouterOperationError>;
    readonly streamChatCompletion: (
      input: LlmRouterGatewayChatInput,
    ) => Stream.Stream<CanonicalStreamChunk, LlmRouterGatewayError | LlmRouterOperationError>;
    readonly responses: (
      input: LlmRouterGatewayResponsesInput,
    ) => Effect.Effect<CanonicalResponsesResponse, LlmRouterGatewayError | LlmRouterOperationError>;
    readonly streamResponses: (
      input: LlmRouterGatewayResponsesInput,
    ) => Stream.Stream<CanonicalStreamChunk, LlmRouterGatewayError | LlmRouterOperationError>;
    readonly embeddings: (
      input: LlmRouterGatewayEmbeddingInput,
    ) => Effect.Effect<CanonicalEmbeddingResponse, LlmRouterGatewayError | LlmRouterOperationError>;
    readonly recordExecutionTruth: (
      input: LlmRouterRecordExecutionTruthInput,
    ) => Effect.Effect<LlmRouterTruthBanditStats, LlmRouterOperationError>;
    readonly getSnapshot: (
      input?: LlmRouterGetSnapshotInput,
    ) => Effect.Effect<LlmRouterSettingsSnapshot, LlmRouterOperationError>;
    readonly listModels: (
      input?: LlmRouterListModelsInput,
    ) => Effect.Effect<LlmRouterListModelsResult, LlmRouterOperationError>;
    readonly listLogs: (
      input?: LlmRouterListLogsInput,
    ) => Effect.Effect<LlmRouterListLogsResult, LlmRouterOperationError>;
    readonly getMetrics: (
      input?: LlmRouterGetMetricsInput,
    ) => Effect.Effect<LlmRouterGetMetricsResult, LlmRouterOperationError>;
    readonly testConnection: (
      input: LlmRouterTestConnectionInput,
    ) => Effect.Effect<LlmRouterTestConnectionResult, LlmRouterOperationError>;
    readonly updateSettings: (
      input: LlmRouterUpdateSettingsInput,
    ) => Effect.Effect<LlmRouterSettingsSnapshot, LlmRouterOperationError>;
    readonly upsertCombo: (
      input: LlmRouterUpsertComboInput,
    ) => Effect.Effect<LlmRouterCombo, LlmRouterOperationError>;
    readonly deleteCombo: (
      input: LlmRouterDeleteComboInput,
    ) => Effect.Effect<LlmRouterDeleteResult, LlmRouterOperationError>;
    readonly clearCache: (
      input?: LlmRouterClearCacheInput,
    ) => Effect.Effect<LlmRouterClearCacheResult, LlmRouterOperationError>;
    readonly resetCircuitBreaker: (
      input: LlmRouterResetCircuitBreakerInput,
    ) => Effect.Effect<LlmRouterAccountMetadata, LlmRouterOperationError>;
    readonly upsertProvider: (
      input: LlmRouterUpsertProviderInput,
    ) => Effect.Effect<LlmRouterProviderConfig, LlmRouterOperationError>;
    readonly deleteProvider: (
      input: LlmRouterDeleteProviderInput,
    ) => Effect.Effect<LlmRouterDeleteResult, LlmRouterOperationError>;
    readonly upsertAccount: (
      input: LlmRouterUpsertAccountInput,
    ) => Effect.Effect<LlmRouterAccountMetadata, LlmRouterOperationError>;
    readonly deleteAccount: (
      input: LlmRouterDeleteAccountInput,
    ) => Effect.Effect<LlmRouterDeleteResult, LlmRouterOperationError>;
    readonly oauthStart: (
      input: LlmRouterOAuthStartInput,
    ) => Effect.Effect<LlmRouterOAuthStartResult, LlmRouterOperationError>;
    readonly oauthComplete: (
      input: LlmRouterOAuthCompleteInput,
    ) => Effect.Effect<LlmRouterOAuthCompleteResult, LlmRouterOperationError>;
    readonly oauthCancel: (
      input: LlmRouterOAuthCancelInput,
    ) => Effect.Effect<LlmRouterOAuthCancelResult, LlmRouterOperationError>;
    readonly oauthLogout: (
      input: LlmRouterOAuthLogoutInput,
    ) => Effect.Effect<LlmRouterAccountMetadata, LlmRouterOperationError>;
    readonly createVirtualKey: (
      input: LlmRouterCreateVirtualKeyInput,
    ) => Effect.Effect<LlmRouterVirtualKeyCreateResult, LlmRouterOperationError>;
    readonly updateVirtualKey: (
      input: LlmRouterUpdateVirtualKeyInput,
    ) => Effect.Effect<LlmRouterVirtualKeyMetadata, LlmRouterOperationError>;
    readonly revokeVirtualKey: (
      input: LlmRouterRevokeVirtualKeyInput,
    ) => Effect.Effect<LlmRouterVirtualKeyMetadata, LlmRouterOperationError>;
    readonly authenticateVirtualKey: (
      rawKey: string,
    ) => Effect.Effect<LlmRouterVirtualKeyMetadata | null, LlmRouterOperationError>;
    readonly flushLogs: Effect.Effect<number, LlmRouterOperationError>;
    readonly pruneLogs: (olderThanIso: string) => Effect.Effect<number, LlmRouterOperationError>;
  }
>()("thesubject/llmRouter/LlmRouterService") {}

const make = Effect.gen(function* () {
  const store = yield* LlmRouterStore.LlmRouterStore;
  const credentials = yield* LlmRouterCredentials.LlmRouterCredentials;
  const oauthService = yield* LlmRouterOAuthService.LlmRouterOAuthService;
  const httpClient = yield* HttpClient.HttpClient;
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;

  const circuitBreaker: CircuitBreakerRegistry = createCircuitBreakerRegistry();
  const poolSelector = createAccountPoolSelector(circuitBreaker);
  const cacheAffinity = createSessionAffinityStore();
  const truthBandit = createTruthBandit();
  const memoryCache = createResponseCache<CanonicalChatResponse>();
  const idempotencyTracker = createIdempotencyTracker<CanonicalChatResponse>();
  const vkRateWindow = new Map<string, Array<{ readonly tsMs: number; readonly tokens: number }>>();

  // Hydrate TruthBandit arms from SQLite once on service startup.
  const persistedBanditRows = yield* store.listTruthBanditRows.pipe(Effect.orElseSucceed(() => []));
  if (persistedBanditRows.length > 0) {
    truthBandit.importState(
      persistedBanditRows.map((row) => ({
        key: {
          repoKey: row.repoKey,
          language: row.language,
          taskKind: row.taskKind,
          providerModelKey: row.modelKey,
        },
        stats: {
          alpha: row.alpha,
          beta: row.beta,
          ewmaScore: row.ewmaScore,
          observations: row.observations,
          passes: row.passes,
          failures: row.failures,
          reverts: row.reverts,
          lastUpdatedAtMs: Date.parse(row.updatedAt) || 0,
        },
      })),
    );
  }

  const mapStoreError =
    (message: string) =>
    (cause: LlmRouterStore.LlmRouterStoreError): LlmRouterOperationError =>
      new LlmRouterOperationError({
        reason: "persistence_failed",
        message,
        cause,
      });

  const mapCredentialError =
    (accountId: string, message: string) =>
    (cause: LlmRouterCredentials.LlmRouterCredentialError): LlmRouterOperationError =>
      new LlmRouterOperationError({
        reason: "secret_storage_failed",
        accountId,
        message,
        cause,
      });

  const buildPricingCatalog = (providers: ReadonlyArray<LlmRouterProviderConfig>) => {
    const overrides: ModelPricingEntry[] = [];
    for (const provider of providers) {
      for (const [modelPattern, ov] of Object.entries(provider.pricingOverrides)) {
        overrides.push({
          modelPattern,
          provider: provider.id,
          inputPer1MTokensUsd: ov.inputPer1MTokensUsd,
          outputPer1MTokensUsd: ov.outputPer1MTokensUsd,
          ...(ov.cachedInputPer1MTokensUsd !== undefined
            ? { cachedInputPer1MTokensUsd: ov.cachedInputPer1MTokensUsd }
            : {}),
          ...(ov.cacheWritePer1MTokensUsd !== undefined
            ? { cacheWritePer1MTokensUsd: ov.cacheWritePer1MTokensUsd }
            : {}),
          contextWindow: ov.contextWindow ?? 128_000,
          ...(ov.maxOutputTokens !== undefined ? { maxOutputTokens: ov.maxOutputTokens } : {}),
        });
      }
    }
    return createPricingCatalog(overrides);
  };

  const toAccountMetadataWithRuntime = Effect.fnUntraced(function* (
    row: LlmRouterStore.StoredAccountRow,
    nowMs: number,
  ) {
    const hasCred =
      row.authType === "none"
        ? true
        : yield* credentials
            .hasCredential(row.id)
            .pipe(Effect.orElseSucceed(() => row.secretKeyRef !== null));
    const mem = circuitBreaker.getState(row.id, nowMs);
    const mergedState =
      mem.consecutiveFailures > 0 || mem.state !== "closed"
        ? {
            ...row,
            circuitState: mem.state,
            cooldownUntil:
              mem.cooldownUntilMs !== null
                ? DateTime.formatIso(DateTime.makeUnsafe(mem.cooldownUntilMs))
                : row.cooldownUntil,
            consecutiveFailures: mem.consecutiveFailures,
            lastErrorCategory: mem.lastErrorCategory ?? row.lastErrorCategory,
            quotaResetAt:
              mem.quotaResetAtMs !== null
                ? DateTime.formatIso(DateTime.makeUnsafe(mem.quotaResetAtMs))
                : row.quotaResetAt,
            ewmaLatencyMs: mem.ewmaLatencyMs ?? row.ewmaLatencyMs,
            ewmaSuccessRate: mem.ewmaSuccessRate,
          }
        : row;
    return LlmRouterStore.toAccountMetadata(mergedState, hasCred);
  });

  const persistCircuitSuccess = Effect.fnUntraced(function* (
    account: LlmRouterStore.StoredAccountRow,
    latencyMs: number,
    nowMs: number,
  ) {
    const snap = circuitBreaker.recordSuccess(account.id, latencyMs, nowMs);
    yield* store
      .updateAccountRuntimeState({
        accountId: account.id,
        circuitState: snap.state,
        cooldownUntil:
          snap.cooldownUntilMs !== null
            ? DateTime.formatIso(DateTime.makeUnsafe(snap.cooldownUntilMs))
            : null,
        consecutiveFailures: snap.consecutiveFailures,
        lastErrorCategory: snap.lastErrorCategory,
        quotaResetAt:
          snap.quotaResetAtMs !== null
            ? DateTime.formatIso(DateTime.makeUnsafe(snap.quotaResetAtMs))
            : null,
        ewmaLatencyMs: snap.ewmaLatencyMs ?? latencyMs,
        ewmaSuccessRate: snap.ewmaSuccessRate,
      })
      .pipe(Effect.ignore);
  });

  const persistCircuitFailure = Effect.fnUntraced(function* (
    account: LlmRouterStore.StoredAccountRow,
    failure: FailureInput,
    nowMs: number,
  ) {
    const classified = classifyProviderFailure(failure, nowMs);
    const snap = circuitBreaker.recordFailure(account.id, failure, nowMs);
    yield* store
      .updateAccountRuntimeState({
        accountId: account.id,
        circuitState: snap.state,
        cooldownUntil:
          snap.cooldownUntilMs !== null
            ? DateTime.formatIso(DateTime.makeUnsafe(snap.cooldownUntilMs))
            : account.cooldownUntil,
        consecutiveFailures: snap.consecutiveFailures,
        lastErrorCategory: snap.lastErrorCategory,
        quotaResetAt:
          snap.quotaResetAtMs !== null
            ? DateTime.formatIso(DateTime.makeUnsafe(snap.quotaResetAtMs))
            : account.quotaResetAt,
        ewmaLatencyMs: snap.ewmaLatencyMs ?? account.ewmaLatencyMs,
        ewmaSuccessRate: snap.ewmaSuccessRate,
      })
      .pipe(Effect.ignore);
    return classified;
  });

  const resolveAuthHeaderForAccount = Effect.fn("LlmRouterService.resolveAuth")(function* (
    provider: LlmRouterProviderConfig,
    account: LlmRouterStore.StoredAccountRow,
  ) {
    if (account.authType === "none") {
      return null;
    }
    if (account.authType === "oauth" || LlmRouterOAuthService.isOAuthProtocol(provider.protocol)) {
      return yield* oauthService.getValidAccessToken(provider, account.id).pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterGatewayError({
              code: "upstream_failed",
              httpStatus: 401,
              message: "OAuth credential unavailable or refresh failed.",
              errorCategory: "auth_error",
              cause,
            }),
        ),
      );
    }
    const secret = yield* credentials.resolveSecretToken(account.id).pipe(
      Effect.mapError(
        (cause) =>
          new LlmRouterGatewayError({
            code: "upstream_failed",
            httpStatus: 401,
            message: "Provider credential could not be resolved.",
            errorCategory: "auth_error",
            cause,
          }),
      ),
    );
    return Option.getOrNull(secret);
  });

  const enforceVirtualKeyPolicy = Effect.fn("LlmRouterService.enforceVirtualKey")(function* (
    vk: LlmRouterVirtualKeyMetadata,
    requestModel: string,
    estimatedInputTokens: number,
  ) {
    const nowMs = yield* Clock.currentTimeMillis;
    if (!vk.enabled || vk.revokedAt !== null) {
      return yield* new LlmRouterGatewayError({
        code: "unauthorized",
        httpStatus: 401,
        message: "Virtual key is disabled or revoked.",
      });
    }
    if (vk.expiresAt !== null) {
      const expMs = Date.parse(vk.expiresAt);
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        return yield* new LlmRouterGatewayError({
          code: "unauthorized",
          httpStatus: 401,
          message: "Virtual key has expired.",
        });
      }
    }
    if (vk.allowedModels !== null && !vk.allowedModels.includes("*")) {
      if (!vk.allowedModels.includes(requestModel)) {
        return yield* new LlmRouterGatewayError({
          code: "forbidden",
          httpStatus: 403,
          message: `Virtual key does not allow model "${requestModel}".`,
        });
      }
    }

    const windowCutoff = nowMs - 60_000;
    const recent = (vkRateWindow.get(vk.id) ?? []).filter((entry) => entry.tsMs > windowCutoff);
    vkRateWindow.set(vk.id, recent);

    if (vk.rpmLimit !== null && recent.length >= vk.rpmLimit) {
      return yield* new LlmRouterGatewayError({
        code: "rate_limit_exceeded",
        httpStatus: 429,
        message: "Virtual key RPM limit exceeded.",
      });
    }
    if (vk.tpmLimit !== null) {
      const usedTokens = recent.reduce((sum, entry) => sum + entry.tokens, 0);
      if (usedTokens + estimatedInputTokens > vk.tpmLimit) {
        return yield* new LlmRouterGatewayError({
          code: "rate_limit_exceeded",
          httpStatus: 429,
          message: "Virtual key TPM limit exceeded.",
        });
      }
    }

    if (vk.dailyBudgetUsd !== null || vk.monthlyBudgetUsd !== null) {
      const spend = yield* store.getVirtualKeySpend(vk.id).pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterGatewayError({
              code: "upstream_failed",
              httpStatus: 500,
              message: "Could not verify virtual key spend budget.",
              cause,
            }),
        ),
      );
      if (vk.dailyBudgetUsd !== null && spend.spentTodayUsd >= vk.dailyBudgetUsd) {
        return yield* new LlmRouterGatewayError({
          code: "budget_exceeded",
          httpStatus: 402,
          message: "Virtual key daily USD budget exceeded.",
        });
      }
      if (vk.monthlyBudgetUsd !== null && spend.spentMonthUsd >= vk.monthlyBudgetUsd) {
        return yield* new LlmRouterGatewayError({
          code: "budget_exceeded",
          httpStatus: 402,
          message: "Virtual key monthly USD budget exceeded.",
        });
      }
    }

    recent.push({ tsMs: nowMs, tokens: estimatedInputTokens });
    yield* store.touchVirtualKeyLastUsed(vk.id).pipe(Effect.ignore);
  });

  const recordVirtualKeyCompletionTokens = (vkId: string | undefined, extraTokens: number) => {
    if (!vkId || extraTokens <= 0) return;
    const recent = vkRateWindow.get(vkId);
    if (!recent || recent.length === 0) return;
    const last = recent[recent.length - 1]!;
    recent[recent.length - 1] = { tsMs: last.tsMs, tokens: last.tokens + extraTokens };
  };

  const resolveCandidates = Effect.fn("LlmRouterService.resolveCandidates")(function* (input: {
    readonly targetModel: string;
    readonly settings: LlmRouterStore.PersistedRouterSettings;
    readonly estimatedInputTokens: number;
    readonly estimatedOutputTokens: number;
    readonly requiresTools: boolean;
    readonly requiresVision: boolean;
    readonly requiresReasoning: boolean;
    readonly context?: LlmRouterGatewayContext | undefined;
    readonly sessionId?: string | undefined;
    readonly cachedPrefixTokens?: number | undefined;
  }) {
    // Resolve Subject built-in model aliases (subject/*) to Magpie router targets
    const resolvedTargetModel =
      SUBJECT_BUILTIN_MODEL_ALIASES[input.targetModel] ?? input.targetModel;

    const nowMs = yield* Clock.currentTimeMillis;
    const providers = yield* store.listProviders.pipe(
      Effect.mapError(mapStoreError("Failed to load LLM router providers.")),
    );
    const accounts = yield* store.listAccounts.pipe(
      Effect.mapError(mapStoreError("Failed to load LLM router accounts.")),
    );
    const combos = yield* store.listCombos.pipe(
      Effect.mapError(mapStoreError("Failed to load LLM router combos.")),
    );

    const pricing = buildPricingCatalog(providers);
    const providerById = new Map(providers.map((p) => [p.id, p]));
    const accountsByProvider = new Map<string, Array<LlmRouterStore.StoredAccountRow>>();
    for (const account of accounts) {
      if (!account.enabled) continue;
      if (isPersistedCircuitOpen(account, nowMs)) continue;
      if (!circuitBreaker.canAttempt(account.id, nowMs)) continue;
      const bucket = accountsByProvider.get(account.providerId) ?? [];
      bucket.push(account);
      accountsByProvider.set(account.providerId, bucket);
    }

    const combo = combos.find(
      (c) => c.enabled && (c.id === resolvedTargetModel || c.name === resolvedTargetModel),
    );
    if (combo) {
      const targets: CandidateExecutionTarget[] = [];
      for (const step of combo.steps) {
        const provider = providerById.get(step.providerId);
        if (!provider || !provider.enabled) continue;
        if (
          (input.settings.autoPolicy.routingMode === "airgapped" ||
            input.settings.autoPolicy.routingMode === "local-only") &&
          !isLocalRuntimeForProvider(provider)
        ) {
          continue;
        }
        if (
          input.settings.autoPolicy.routingMode === "remote-only" &&
          isLocalRuntimeForProvider(provider)
        ) {
          continue;
        }
        const candidateAccounts = (accountsByProvider.get(provider.id) ?? []).filter((a) =>
          step.accountId ? a.id === step.accountId : true,
        );
        if (candidateAccounts.length === 0) continue;

        const orderedAccounts: LlmRouterStore.StoredAccountRow[] = [];
        const remaining = [...candidateAccounts];
        while (remaining.length > 0) {
          const picked = poolSelector.select(
            remaining.map((a) => ({
              id: a.id,
              providerId: a.providerId,
              weight: step.weight ?? a.weight,
              priority: a.priority,
              enabled: a.enabled,
              ewmaLatencyMs: a.ewmaLatencyMs,
            })),
            { strategy: combo.strategy, poolKey: `${combo.id}:${step.providerId}`, nowMs },
          );
          if (!picked) break;
          const idx = remaining.findIndex((a) => a.id === picked.id);
          if (idx === -1) break;
          orderedAccounts.push(remaining.splice(idx, 1)[0]!);
        }
        for (const account of orderedAccounts) {
          targets.push({
            provider,
            account,
            modelId: step.modelId,
            ...(step.timeoutMs !== undefined ? { timeoutMs: step.timeoutMs } : {}),
            ...(step.maxRetries !== undefined ? { maxRetries: step.maxRetries } : {}),
          });
        }
      }
      return { combo, targets, pricing };
    }

    // Build scored candidate pool across enabled providers & accounts.
    const candidates: RouterCandidate[] = [];
    const lookupByCandidateId = new Map<string, CandidateExecutionTarget>();

    for (const provider of providers) {
      if (!provider.enabled) continue;
      const providerAccounts = accountsByProvider.get(provider.id) ?? [];
      if (providerAccounts.length === 0) continue;

      const models =
        provider.customModels.length > 0
          ? provider.customModels
          : resolvedTargetModel.startsWith("auto/")
            ? []
            : [resolvedTargetModel];

      for (const modelId of models) {
        const runtime = buildRuntimeContract(provider, modelId, pricing);
        const capabilities = inferCapabilities(modelId);
        for (const account of providerAccounts) {
          const candidateId = `${provider.id}:${account.id}:${modelId}`;
          candidates.push({
            id: candidateId,
            providerId: provider.id,
            modelId,
            accountId: account.id,
            runtime,
            latencyMs: account.ewmaLatencyMs > 0 ? account.ewmaLatencyMs : undefined,
            capabilities,
          });
          lookupByCandidateId.set(candidateId, {
            provider,
            account,
            modelId,
          });
        }
      }
    }

    const routingMode = input.settings.autoPolicy.routingMode;
    const policy: Partial<AiRoutingPolicy> = {
      routingMode: routingMode === "airgapped" ? "airgapped" : routingMode,
      airgapped: routingMode === "airgapped",
      preferLocal: routingMode === "local-first",
      ...(input.settings.autoPolicy.maxLatencyMs !== undefined
        ? { maxLatencyMs: input.settings.autoPolicy.maxLatencyMs }
        : {}),
    };

    const decision = scoreAndRoute({
      targetModel: resolvedTargetModel,
      candidates,
      policy,
      weights: {
        cacheAffinityWeight: input.settings.autoPolicy.cacheAffinityWeight,
        truthBanditWeight: input.settings.autoPolicy.truthBanditWeight,
        latencyWeight: input.settings.autoPolicy.latencyWeight,
        costWeight: input.settings.autoPolicy.costWeight,
        reliabilityWeight: input.settings.autoPolicy.reliabilityWeight,
      },
      context: {
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        ...(input.context?.repoKey !== undefined ? { repoKey: input.context.repoKey } : {}),
        ...(input.context?.language !== undefined ? { language: input.context.language } : {}),
        ...(input.context?.taskKind !== undefined ? { taskKind: input.context.taskKind } : {}),
        estimatedInputTokens: input.estimatedInputTokens,
        estimatedOutputTokens: input.estimatedOutputTokens,
        ...(input.cachedPrefixTokens !== undefined
          ? { cachedPrefixTokens: input.cachedPrefixTokens }
          : {}),
        requiresTools: input.requiresTools,
        requiresVision: input.requiresVision,
        requiresReasoning: input.requiresReasoning,
        banditMode: "mean",
        nowMs,
      },
      deps: {
        pricing,
        circuitBreaker,
        cacheAffinity,
        truthBandit,
      },
    });

    if (!decision) {
      return { combo: null, targets: [] as CandidateExecutionTarget[], pricing };
    }

    const targets: CandidateExecutionTarget[] = [];
    const seen = new Set<string>();
    const pushCandidateId = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      const target = lookupByCandidateId.get(id);
      if (target) targets.push(target);
    };
    pushCandidateId(decision.selected.id);
    for (const ranked of decision.ranked) {
      pushCandidateId(ranked.candidate.id);
    }
    return { combo: null, targets, pricing };
  });

  const applyGuardrailsAndCompression = Effect.fn("LlmRouterService.prepareRequest")(function* (
    req: CanonicalChatRequest,
    settings: LlmRouterStore.PersistedRouterSettings,
    combo: LlmRouterCombo | null,
    context?: LlmRouterGatewayContext,
  ) {
    let workingMessages: ReadonlyArray<CanonicalMessage> = req.messages;
    let promptInjectionFlagged = false;

    // 1. Screen tool outputs for prompt injection before sending to upstream model.
    if (settings.guardrails.promptInjectionMode !== "off") {
      const screened: CanonicalMessage[] = [];
      for (const msg of workingMessages) {
        if (msg.role === "tool") {
          const text = extractMessageText(msg);
          const result = screenToolOutput(text, {
            mode: settings.guardrails.promptInjectionMode,
            ...(msg.name !== undefined ? { toolName: msg.name } : {}),
          });
          if (!result.safe) {
            promptInjectionFlagged = true;
          }
          if (result.blocked) {
            yield* store.enqueueLog({
              id: `log_${yield* random.uuidV4()}`,
              timestamp: DateTime.formatIso(DateTime.makeUnsafe(yield* Clock.currentTimeMillis)),
              requestModel: req.model,
              resolvedModel: null,
              providerId: null,
              accountId: null,
              comboId: combo?.id ?? null,
              virtualKeyId: context?.virtualKey?.id ?? null,
              protocol: null,
              status: "blocked",
              httpStatus: 403,
              errorCategory: null,
              latencyMs: 0,
              inputTokens: estimateMessagesTokens(req.messages),
              outputTokens: 0,
              cachedTokens: 0,
              tokensSavedByCompression: 0,
              estimatedCostUsd: 0,
              cacheHit: false,
              fallbackAttempts: 0,
              secretsRedactedCount: 0,
              promptInjectionFlagged: true,
            });
            return yield* new LlmRouterGatewayError({
              code: "guardrail_blocked",
              httpStatus: 403,
              message: "Request blocked due to suspected prompt injection in tool output.",
            });
          }
          screened.push(
            typeof msg.content === "string"
              ? { ...msg, content: result.content }
              : {
                  ...msg,
                  content: msg.content.map((part) =>
                    part.type === "tool_result" ? { ...part, content: result.content } : part,
                  ),
                },
          );
          continue;
        }
        screened.push(msg);
      }
      workingMessages = screened;
    }

    // 2. Reversible Secret Vault-Masking.
    const masked = maskMessagesSecrets(workingMessages, {
      mode: settings.guardrails.secretMaskingMode,
      customPatterns: settings.guardrails.customRedactionPatterns,
    });
    if (masked.blocked) {
      yield* store.enqueueLog({
        id: `log_${yield* random.uuidV4()}`,
        timestamp: DateTime.formatIso(DateTime.makeUnsafe(yield* Clock.currentTimeMillis)),
        requestModel: req.model,
        resolvedModel: null,
        providerId: null,
        accountId: null,
        comboId: combo?.id ?? null,
        virtualKeyId: context?.virtualKey?.id ?? null,
        protocol: null,
        status: "blocked",
        httpStatus: 403,
        errorCategory: null,
        latencyMs: 0,
        inputTokens: estimateMessagesTokens(req.messages),
        outputTokens: 0,
        cachedTokens: 0,
        tokensSavedByCompression: 0,
        estimatedCostUsd: 0,
        cacheHit: false,
        fallbackAttempts: 0,
        secretsRedactedCount: masked.findings.length,
        promptInjectionFlagged,
      });
      return yield* new LlmRouterGatewayError({
        code: "guardrail_blocked",
        httpStatus: 403,
        message: "Request blocked because sensitive secrets were detected.",
      });
    }

    // 3. Tail-only code-aware compression.
    const preset = combo?.compressionPreset ?? settings.compression.defaultPreset;
    const compressed = compressMessages(masked.messages, {
      preset,
      toolOutputMaxChars: settings.compression.toolOutputMaxChars,
      deduplicateFileReads: settings.compression.deduplicateFileReads,
    });

    return {
      request: { ...req, messages: compressed.messages },
      vault: masked.vault,
      secretsRedactedCount: masked.findings.length,
      promptInjectionFlagged,
      tokensSavedByCompression: compressed.tokensSaved,
    };
  });

  const buildUpstreamHttpRequest = (input: {
    readonly provider: LlmRouterProviderConfig;
    readonly modelId: string;
    readonly authToken: string | null;
    readonly canonicalReq: CanonicalChatRequest;
    readonly stream: boolean;
  }) => {
    const headers: Record<string, string> = {
      ...input.provider.defaultHeaders,
      "content-type": "application/json",
    };

    if (input.provider.protocol === "anthropic" || input.provider.protocol === "oauth-anthropic") {
      if (input.authToken) {
        if (input.provider.protocol === "oauth-anthropic") {
          headers.authorization = `Bearer ${input.authToken}`;
        } else {
          headers["x-api-key"] = input.authToken;
        }
      }
      if (!headers["anthropic-version"]) {
        headers["anthropic-version"] = "2023-06-01";
      }
      const body = toAnthropicRequest({
        ...input.canonicalReq,
        model: input.modelId,
        stream: input.stream,
      });
      return {
        url: buildEndpointUrl(input.provider.baseUrl, "/v1/messages"),
        headers,
        body,
      };
    }

    if (input.provider.protocol === "gemini" || input.provider.protocol === "oauth-gemini") {
      if (input.authToken) {
        if (input.provider.protocol === "oauth-gemini") {
          headers.authorization = `Bearer ${input.authToken}`;
        } else {
          headers["x-goog-api-key"] = input.authToken;
        }
      }
      const action = input.stream ? "streamGenerateContent?alt=sse" : "generateContent";
      const body = toGeminiRequest({
        ...input.canonicalReq,
        model: input.modelId,
        stream: input.stream,
      });
      return {
        url: buildEndpointUrl(
          input.provider.baseUrl,
          `/v1beta/models/${encodeURIComponent(input.modelId)}:${action}`,
        ),
        headers,
        body,
      };
    }

    if (input.authToken) {
      headers.authorization = `Bearer ${input.authToken}`;
    }
    const body = toOpenAiChatRequest({
      ...input.canonicalReq,
      model: input.modelId,
      stream: input.stream,
    });
    return {
      url: buildEndpointUrl(input.provider.baseUrl, "/v1/chat/completions"),
      headers,
      body,
    };
  };

  const decodeUpstreamResponse = (
    protocol: LlmRouterProtocol,
    modelId: string,
    payload: unknown,
  ): CanonicalChatResponse => {
    if (protocol === "anthropic" || protocol === "oauth-anthropic") {
      return fromAnthropicResponse(payload);
    }
    if (protocol === "gemini" || protocol === "oauth-gemini") {
      return fromGeminiResponse(payload, modelId);
    }
    return fromOpenAiChatResponse(payload);
  };

  const createUpstreamSseDecoder = (protocol: LlmRouterProtocol, modelId: string) => {
    if (protocol === "anthropic" || protocol === "oauth-anthropic") {
      return createAnthropicSseDecoder();
    }
    if (protocol === "gemini" || protocol === "oauth-gemini") {
      return createGeminiSseDecoder(modelId);
    }
    return createOpenAiChatSseDecoder();
  };

  const shouldFallbackForCombo = (
    combo: LlmRouterCombo | null,
    category: LlmRouterErrorCategory,
    isTimeoutOrNetwork: "timeout" | "network_error" | null,
    shouldRetryAnotherAccount: boolean,
  ): boolean => {
    if (!combo) return shouldRetryAnotherAccount;
    if (isTimeoutOrNetwork) {
      return combo.fallbackOn.includes(isTimeoutOrNetwork);
    }
    return combo.fallbackOn.includes(category);
  };

  const logOutcome = Effect.fnUntraced(function* (input: {
    readonly requestModel: string;
    readonly resolvedModel: string | null;
    readonly providerId: string | null;
    readonly accountId: string | null;
    readonly comboId: string | null;
    readonly virtualKeyId: string | null;
    readonly protocol: LlmRouterProtocol | null;
    readonly status: "success" | "error" | "cached" | "blocked";
    readonly httpStatus: number | null;
    readonly errorCategory: LlmRouterErrorCategory | null;
    readonly latencyMs: number;
    readonly usage?: CanonicalUsage | undefined;
    readonly tokensSavedByCompression: number;
    readonly estimatedCostUsd: number;
    readonly cacheHit: boolean;
    readonly fallbackAttempts: number;
    readonly secretsRedactedCount: number;
    readonly promptInjectionFlagged: boolean;
  }) {
    const nowMs = yield* Clock.currentTimeMillis;
    yield* store.enqueueLog({
      id: `log_${yield* random.uuidV4()}`,
      timestamp: DateTime.formatIso(DateTime.makeUnsafe(nowMs)),
      requestModel: input.requestModel,
      resolvedModel: input.resolvedModel,
      providerId: input.providerId,
      accountId: input.accountId,
      comboId: input.comboId,
      virtualKeyId: input.virtualKeyId,
      protocol: input.protocol,
      status: input.status,
      httpStatus: input.httpStatus,
      errorCategory: input.errorCategory,
      latencyMs: input.latencyMs,
      inputTokens: input.usage?.inputTokens ?? 0,
      outputTokens: input.usage?.outputTokens ?? 0,
      cachedTokens: input.usage?.cachedInputTokens ?? 0,
      tokensSavedByCompression: input.tokensSavedByCompression,
      estimatedCostUsd: input.estimatedCostUsd,
      cacheHit: input.cacheHit,
      fallbackAttempts: input.fallbackAttempts,
      secretsRedactedCount: input.secretsRedactedCount,
      promptInjectionFlagged: input.promptInjectionFlagged,
    });
  });

  const chatCompletion: LlmRouterService["Service"]["chatCompletion"] = Effect.fn(
    "LlmRouterService.chatCompletion",
  )(function* ({ request, context }) {
    const startedMs = yield* Clock.currentTimeMillis;
    const settings = yield* store.getSettings.pipe(
      Effect.mapError(mapStoreError("Failed to load LLM router settings.")),
    );
    const estimatedInputTokens = estimateMessagesTokens(request.messages);

    if (context?.virtualKey) {
      yield* enforceVirtualKeyPolicy(context.virtualKey, request.model, estimatedInputTokens);
    }

    const idempotencyKey = context?.idempotencyKey;
    const fingerprint = computeRequestFingerprint(request, {
      extraKeys: { endpoint: "chat" },
    });

    if (idempotencyKey) {
      const acquired = idempotencyTracker.acquire(idempotencyKey, fingerprint, startedMs);
      if (acquired.kind === "conflict") {
        return yield* new LlmRouterGatewayError({
          code: "idempotency_conflict",
          httpStatus: 409,
          message: "Idempotency-Key reused with a different request payload.",
        });
      }
      if (acquired.kind === "in_flight") {
        return yield* new LlmRouterGatewayError({
          code: "idempotency_in_flight",
          httpStatus: 409,
          message: "A request with this Idempotency-Key is already in flight.",
        });
      }
      if (acquired.kind === "replay" && acquired.record.response) {
        yield* logOutcome({
          requestModel: request.model,
          resolvedModel: acquired.record.response.model,
          providerId: null,
          accountId: null,
          comboId: null,
          virtualKeyId: context?.virtualKey?.id ?? null,
          protocol: null,
          status: "cached",
          httpStatus: 200,
          errorCategory: null,
          latencyMs: 0,
          usage: acquired.record.response.usage,
          tokensSavedByCompression: 0,
          estimatedCostUsd: 0,
          cacheHit: true,
          fallbackAttempts: 0,
          secretsRedactedCount: 0,
          promptInjectionFlagged: false,
        });
        return acquired.record.response;
      }
    }

    const cacheable = isRequestCacheable({ ...request, stream: false });
    if (settings.cache.enabled && cacheable.cacheable) {
      const memHit = memoryCache.get(fingerprint, startedMs);
      if (memHit) {
        if (idempotencyKey) idempotencyTracker.complete(idempotencyKey, memHit, startedMs);
        yield* logOutcome({
          requestModel: request.model,
          resolvedModel: memHit.model,
          providerId: null,
          accountId: null,
          comboId: null,
          virtualKeyId: context?.virtualKey?.id ?? null,
          protocol: null,
          status: "cached",
          httpStatus: 200,
          errorCategory: null,
          latencyMs: 0,
          usage: memHit.usage,
          tokensSavedByCompression: 0,
          estimatedCostUsd: 0,
          cacheHit: true,
          fallbackAttempts: 0,
          secretsRedactedCount: 0,
          promptInjectionFlagged: false,
        });
        return memHit;
      }
      const nowIsoValue = DateTime.formatIso(DateTime.makeUnsafe(startedMs));
      const dbHit = yield* store
        .getCachedResponse(fingerprint, nowIsoValue)
        .pipe(Effect.orElseSucceed(() => null));
      if (dbHit) {
        const parsed = yield* decodeCachedChatResponse(dbHit.responseJson).pipe(
          Effect.orElseSucceed(() => null),
        );
        if (parsed && typeof parsed === "object") {
          const cachedResponse = parsed as CanonicalChatResponse;
          memoryCache.set(fingerprint, cachedResponse, {
            ttlMs: settings.cache.ttlSeconds * 1000,
            nowMs: startedMs,
          });
          if (idempotencyKey)
            idempotencyTracker.complete(idempotencyKey, cachedResponse, startedMs);
          yield* logOutcome({
            requestModel: request.model,
            resolvedModel: cachedResponse.model,
            providerId: null,
            accountId: null,
            comboId: null,
            virtualKeyId: context?.virtualKey?.id ?? null,
            protocol: null,
            status: "cached",
            httpStatus: 200,
            errorCategory: null,
            latencyMs: 0,
            usage: cachedResponse.usage,
            tokensSavedByCompression: 0,
            estimatedCostUsd: 0,
            cacheHit: true,
            fallbackAttempts: 0,
            secretsRedactedCount: 0,
            promptInjectionFlagged: false,
          });
          return cachedResponse;
        }
      }
    }

    const sessionId = extractSessionId(context, request);
    const requiresVision = request.messages.some(
      (msg) => Array.isArray(msg.content) && msg.content.some((p) => p.type === "image"),
    );
    const { combo, targets, pricing } = yield* resolveCandidates({
      targetModel: request.model,
      settings,
      estimatedInputTokens,
      estimatedOutputTokens: request.maxTokens ?? 512,
      requiresTools: (request.tools?.length ?? 0) > 0,
      requiresVision,
      requiresReasoning: request.thinking?.enabled === true,
      context,
      sessionId,
    });

    if (targets.length === 0) {
      if (idempotencyKey) idempotencyTracker.fail(idempotencyKey, "No eligible candidate");
      return yield* new LlmRouterGatewayError({
        code: "no_eligible_candidate",
        httpStatus: 503,
        message: `No eligible provider or account available for model "${request.model}".`,
      });
    }

    const prepared = yield* applyGuardrailsAndCompression(request, settings, combo, context).pipe(
      Effect.tapError((err) =>
        Effect.sync(() => {
          if (idempotencyKey) idempotencyTracker.fail(idempotencyKey, err.message);
        }),
      ),
    );

    let lastError: LlmRouterGatewayError | undefined;
    let fallbackAttempts = 0;

    for (let idx = 0; idx < targets.length; idx += 1) {
      const target = targets[idx]!;
      const attemptStartMs = yield* Clock.currentTimeMillis;
      if (!circuitBreaker.markProbeStarted(target.account.id, attemptStartMs)) {
        continue;
      }

      const authToken = yield* resolveAuthHeaderForAccount(target.provider, target.account).pipe(
        Effect.catchTags({
          LlmRouterGatewayError: Effect.fn("LlmRouterService.recordAuthFailure")(function* (err) {
            yield* persistCircuitFailure(
              target.account,
              { statusCode: 401, message: err.message },
              attemptStartMs,
            );
            return yield* err;
          }),
        }),
        Effect.result,
      );

      if (Result.isFailure(authToken)) {
        lastError = authToken.failure;
        fallbackAttempts += 1;
        if (sessionId) cacheAffinity.unpin(sessionId);
        continue;
      }

      const upstreamReq = buildUpstreamHttpRequest({
        provider: target.provider,
        modelId: target.modelId,
        authToken: authToken.success,
        canonicalReq: prepared.request,
        stream: false,
      });

      let httpReq = HttpClientRequest.post(upstreamReq.url).pipe(
        HttpClientRequest.bodyJsonUnsafe(upstreamReq.body),
      );
      for (const [k, v] of Object.entries(upstreamReq.headers)) {
        httpReq = HttpClientRequest.setHeader(httpReq, k, v);
      }

      const timeoutDuration =
        target.timeoutMs !== undefined
          ? Duration.millis(target.timeoutMs)
          : DEFAULT_UPSTREAM_TIMEOUT;

      const execResult = yield* httpClient
        .execute(httpReq)
        .pipe(Effect.timeout(timeoutDuration), Effect.result);

      const attemptEndMs = yield* Clock.currentTimeMillis;
      const attemptLatencyMs = Math.max(0, attemptEndMs - attemptStartMs);

      if (Result.isFailure(execResult)) {
        const err = execResult.failure;
        const isTimeout = Predicate.isTagged(err, "TimeoutError");
        const classified = yield* persistCircuitFailure(
          target.account,
          { statusCode: isTimeout ? 504 : 502, message: isTimeout ? "timeout" : "network_error" },
          attemptEndMs,
        );
        lastError = new LlmRouterGatewayError({
          code: "upstream_failed",
          httpStatus: isTimeout ? 504 : 502,
          message: isTimeout ? "Upstream request timed out." : "Upstream transport failed.",
          errorCategory: classified.category,
          cause: err,
        });
        fallbackAttempts += 1;
        if (sessionId) cacheAffinity.unpin(sessionId);
        if (
          shouldFallbackForCombo(
            combo,
            classified.category,
            isTimeout ? "timeout" : "network_error",
            classified.shouldRetryAnotherAccount,
          )
        ) {
          continue;
        }
        break;
      }

      const response = execResult.success;
      if (response.status >= 400) {
        const bodyJson = yield* response.json.pipe(Effect.orElseSucceed(() => null));
        const parsedErr = parseUpstreamErrorBody(bodyJson);
        const headers = normalizeHttpHeaders(response.headers);
        const classified = yield* persistCircuitFailure(
          target.account,
          {
            statusCode: response.status,
            errorCode: parsedErr.code,
            message: parsedErr.message,
            headers,
          },
          attemptEndMs,
        );
        lastError = new LlmRouterGatewayError({
          code: "upstream_failed",
          httpStatus: response.status,
          message: `Upstream returned HTTP ${response.status} (${classified.category}).`,
          errorCategory: classified.category,
        });
        fallbackAttempts += 1;
        if (sessionId) cacheAffinity.unpin(sessionId);
        if (
          shouldFallbackForCombo(
            combo,
            classified.category,
            null,
            classified.shouldRetryAnotherAccount,
          )
        ) {
          continue;
        }
        break;
      }

      const jsonPayload = yield* response.json.pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterGatewayError({
              code: "upstream_failed",
              httpStatus: 502,
              message: "Failed to parse upstream JSON response.",
              cause,
            }),
        ),
      );

      let canonical = yield* Effect.try({
        try: () => decodeUpstreamResponse(target.provider.protocol, target.modelId, jsonPayload),
        catch: (cause) =>
          new LlmRouterGatewayError({
            code: "upstream_failed",
            httpStatus: 502,
            message: "Failed to translate upstream response.",
            cause,
          }),
      });

      if (settings.guardrails.reversibleRedaction && prepared.vault.placeholderToSecret.size > 0) {
        canonical = {
          ...canonical,
          message: restoreMessageSecrets(canonical.message, prepared.vault),
        };
      }

      yield* persistCircuitSuccess(target.account, attemptLatencyMs, attemptEndMs);
      if (sessionId) {
        cacheAffinity.pin(
          sessionId,
          {
            candidateKey: `${target.provider.id}:${target.account.id}:${target.modelId}`,
            providerId: target.provider.id,
            modelId: target.modelId,
            estimatedPrefixTokens: estimatedInputTokens,
          },
          attemptEndMs,
        );
      }

      const estimatedCostUsd = estimateRequestCostUsd(
        pricing,
        target.modelId,
        canonical.usage,
        target.provider.id,
      );
      recordVirtualKeyCompletionTokens(context?.virtualKey?.id, canonical.usage.outputTokens);

      if (idempotencyKey) {
        idempotencyTracker.complete(idempotencyKey, canonical, attemptEndMs);
      }
      if (settings.cache.enabled && cacheable.cacheable) {
        memoryCache.set(fingerprint, canonical, {
          ttlMs: settings.cache.ttlSeconds * 1000,
          nowMs: attemptEndMs,
        });
        const responseJson = yield* encodeCachedChatResponse(canonical).pipe(
          Effect.orElseSucceed(() => ""),
        );
        if (responseJson.length > 0) {
          const byteSize = new TextEncoder().encode(responseJson).byteLength;
          yield* store
            .putCachedResponse({
              cacheKey: fingerprint,
              requestModel: request.model,
              responseJson,
              byteSize,
              createdAt: DateTime.formatIso(DateTime.makeUnsafe(attemptEndMs)),
              expiresAt: DateTime.formatIso(
                DateTime.makeUnsafe(attemptEndMs + settings.cache.ttlSeconds * 1000),
              ),
              maxEntries: settings.cache.maxEntries,
              maxBytes: settings.cache.maxBytes,
            })
            .pipe(Effect.ignore);
        }
      }

      yield* logOutcome({
        requestModel: request.model,
        resolvedModel: target.modelId,
        providerId: target.provider.id,
        accountId: target.account.id,
        comboId: combo?.id ?? null,
        virtualKeyId: context?.virtualKey?.id ?? null,
        protocol: target.provider.protocol,
        status: "success",
        httpStatus: 200,
        errorCategory: null,
        latencyMs: Math.max(0, attemptEndMs - startedMs),
        usage: canonical.usage,
        tokensSavedByCompression: prepared.tokensSavedByCompression,
        estimatedCostUsd,
        cacheHit: false,
        fallbackAttempts,
        secretsRedactedCount: prepared.secretsRedactedCount,
        promptInjectionFlagged: prepared.promptInjectionFlagged,
      });

      return canonical;
    }

    const failedAtMs = yield* Clock.currentTimeMillis;
    const finalError =
      lastError ??
      new LlmRouterGatewayError({
        code: "no_eligible_candidate",
        httpStatus: 503,
        message: `All upstream attempts failed for model "${request.model}".`,
      });
    if (idempotencyKey) {
      idempotencyTracker.fail(idempotencyKey, finalError.message, failedAtMs);
    }
    yield* logOutcome({
      requestModel: request.model,
      resolvedModel: null,
      providerId: targets[0]?.provider.id ?? null,
      accountId: targets[0]?.account.id ?? null,
      comboId: combo?.id ?? null,
      virtualKeyId: context?.virtualKey?.id ?? null,
      protocol: targets[0]?.provider.protocol ?? null,
      status: "error",
      httpStatus: finalError.httpStatus,
      errorCategory:
        (finalError.errorCategory as LlmRouterErrorCategory | undefined) ?? "server_error",
      latencyMs: Math.max(0, failedAtMs - startedMs),
      tokensSavedByCompression: prepared.tokensSavedByCompression,
      estimatedCostUsd: 0,
      cacheHit: false,
      fallbackAttempts,
      secretsRedactedCount: prepared.secretsRedactedCount,
      promptInjectionFlagged: prepared.promptInjectionFlagged,
    });
    return yield* finalError;
  });

  const streamChatCompletion: LlmRouterService["Service"]["streamChatCompletion"] = ({
    request,
    context,
  }) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const startedMs = yield* Clock.currentTimeMillis;
        const settings = yield* store.getSettings.pipe(
          Effect.mapError(mapStoreError("Failed to load LLM router settings.")),
        );
        const estimatedInputTokens = estimateMessagesTokens(request.messages);

        if (context?.virtualKey) {
          yield* enforceVirtualKeyPolicy(context.virtualKey, request.model, estimatedInputTokens);
        }

        const sessionId = extractSessionId(context, request);
        const requiresVision = request.messages.some(
          (msg) => Array.isArray(msg.content) && msg.content.some((p) => p.type === "image"),
        );
        const { combo, targets, pricing } = yield* resolveCandidates({
          targetModel: request.model,
          settings,
          estimatedInputTokens,
          estimatedOutputTokens: request.maxTokens ?? 512,
          requiresTools: (request.tools?.length ?? 0) > 0,
          requiresVision,
          requiresReasoning: request.thinking?.enabled === true,
          context,
          sessionId,
        });

        if (targets.length === 0) {
          return yield* new LlmRouterGatewayError({
            code: "no_eligible_candidate",
            httpStatus: 503,
            message: `No eligible provider or account available for model "${request.model}".`,
          });
        }

        const prepared = yield* applyGuardrailsAndCompression(request, settings, combo, context);

        let lastError: LlmRouterGatewayError | undefined;
        let fallbackAttempts = 0;

        for (let idx = 0; idx < targets.length; idx += 1) {
          const target = targets[idx]!;
          const attemptStartMs = yield* Clock.currentTimeMillis;
          if (!circuitBreaker.markProbeStarted(target.account.id, attemptStartMs)) {
            continue;
          }

          const authToken = yield* resolveAuthHeaderForAccount(
            target.provider,
            target.account,
          ).pipe(
            Effect.catchTags({
              LlmRouterGatewayError: Effect.fn("LlmRouterService.recordStreamAuthFailure")(
                function* (err) {
                  yield* persistCircuitFailure(
                    target.account,
                    { statusCode: 401, message: err.message },
                    attemptStartMs,
                  );
                  return yield* err;
                },
              ),
            }),
            Effect.result,
          );

          if (Result.isFailure(authToken)) {
            lastError = authToken.failure;
            fallbackAttempts += 1;
            if (sessionId) cacheAffinity.unpin(sessionId);
            continue;
          }

          const upstreamReq = buildUpstreamHttpRequest({
            provider: target.provider,
            modelId: target.modelId,
            authToken: authToken.success,
            canonicalReq: prepared.request,
            stream: true,
          });

          let httpReq = HttpClientRequest.post(upstreamReq.url).pipe(
            HttpClientRequest.bodyJsonUnsafe(upstreamReq.body),
          );
          for (const [k, v] of Object.entries(upstreamReq.headers)) {
            httpReq = HttpClientRequest.setHeader(httpReq, k, v);
          }

          const timeoutDuration =
            target.timeoutMs !== undefined
              ? Duration.millis(target.timeoutMs)
              : DEFAULT_UPSTREAM_TIMEOUT;
          const execResult = yield* httpClient
            .execute(httpReq)
            .pipe(Effect.timeout(timeoutDuration), Effect.result);
          const headersAtMs = yield* Clock.currentTimeMillis;

          if (Result.isFailure(execResult)) {
            const err = execResult.failure;
            const isTimeout = Predicate.isTagged(err, "TimeoutError");
            const classified = yield* persistCircuitFailure(
              target.account,
              {
                statusCode: isTimeout ? 504 : 502,
                message: isTimeout ? "timeout" : "network_error",
              },
              headersAtMs,
            );
            lastError = new LlmRouterGatewayError({
              code: "upstream_failed",
              httpStatus: isTimeout ? 504 : 502,
              message: isTimeout ? "Upstream stream timed out." : "Upstream stream failed.",
              errorCategory: classified.category,
              cause: err,
            });
            fallbackAttempts += 1;
            if (sessionId) cacheAffinity.unpin(sessionId);
            if (
              shouldFallbackForCombo(
                combo,
                classified.category,
                isTimeout ? "timeout" : "network_error",
                classified.shouldRetryAnotherAccount,
              )
            ) {
              continue;
            }
            break;
          }

          const response = execResult.success;
          if (response.status >= 400) {
            const bodyJson = yield* response.json.pipe(Effect.orElseSucceed(() => null));
            const parsedErr = parseUpstreamErrorBody(bodyJson);
            const headers = normalizeHttpHeaders(response.headers);
            const classified = yield* persistCircuitFailure(
              target.account,
              {
                statusCode: response.status,
                errorCode: parsedErr.code,
                message: parsedErr.message,
                headers,
              },
              headersAtMs,
            );
            lastError = new LlmRouterGatewayError({
              code: "upstream_failed",
              httpStatus: response.status,
              message: `Upstream returned HTTP ${response.status} (${classified.category}).`,
              errorCategory: classified.category,
            });
            fallbackAttempts += 1;
            if (sessionId) cacheAffinity.unpin(sessionId);
            if (
              shouldFallbackForCombo(
                combo,
                classified.category,
                null,
                classified.shouldRetryAnotherAccount,
              )
            ) {
              continue;
            }
            break;
          }

          const decoder = createUpstreamSseDecoder(target.provider.protocol, target.modelId);
          const restorer =
            settings.guardrails.reversibleRedaction && prepared.vault.placeholderToSecret.size > 0
              ? createStreamSecretRestorer(prepared.vault)
              : null;
          let latestUsage: CanonicalUsage = { inputTokens: estimatedInputTokens, outputTokens: 0 };

          const applyRestoration = (
            chunk: CanonicalStreamChunk,
          ): ReadonlyArray<CanonicalStreamChunk> => {
            if (
              chunk.type === "usage" ||
              chunk.type === "message_end" ||
              chunk.type === "message_start"
            ) {
              if (chunk.usage) {
                latestUsage = chunk.usage;
              }
            }
            if (!restorer) return [chunk];
            if (chunk.type === "message_end") {
              const tail = restorer.flush();
              return tail.length > 0 ? [{ type: "text_delta", delta: tail }, chunk] : [chunk];
            }
            return [restorer.restoreChunk(chunk)];
          };

          const decodedBody = response.stream.pipe(
            Stream.decodeText(),
            Stream.flatMap((text) =>
              Stream.fromIterable(decoder.push(text).flatMap(applyRestoration)),
            ),
            Stream.mapError(
              (cause) =>
                new LlmRouterGatewayError({
                  code: "upstream_failed",
                  httpStatus: 502,
                  message: "Upstream SSE stream interrupted.",
                  cause,
                }),
            ),
          );

          const tailChunks = Stream.fromIterableEffect(
            Effect.gen(function* () {
              const endedAtMs = yield* Clock.currentTimeMillis;
              const flushed = decoder.flush().flatMap(applyRestoration);
              yield* persistCircuitSuccess(
                target.account,
                Math.max(0, endedAtMs - attemptStartMs),
                endedAtMs,
              );
              if (sessionId) {
                cacheAffinity.pin(
                  sessionId,
                  {
                    candidateKey: `${target.provider.id}:${target.account.id}:${target.modelId}`,
                    providerId: target.provider.id,
                    modelId: target.modelId,
                    estimatedPrefixTokens: estimatedInputTokens,
                  },
                  endedAtMs,
                );
              }
              const estimatedCostUsd = estimateRequestCostUsd(
                pricing,
                target.modelId,
                latestUsage,
                target.provider.id,
              );
              recordVirtualKeyCompletionTokens(context?.virtualKey?.id, latestUsage.outputTokens);
              yield* logOutcome({
                requestModel: request.model,
                resolvedModel: target.modelId,
                providerId: target.provider.id,
                accountId: target.account.id,
                comboId: combo?.id ?? null,
                virtualKeyId: context?.virtualKey?.id ?? null,
                protocol: target.provider.protocol,
                status: "success",
                httpStatus: 200,
                errorCategory: null,
                latencyMs: Math.max(0, endedAtMs - startedMs),
                usage: latestUsage,
                tokensSavedByCompression: prepared.tokensSavedByCompression,
                estimatedCostUsd,
                cacheHit: false,
                fallbackAttempts,
                secretsRedactedCount: prepared.secretsRedactedCount,
                promptInjectionFlagged: prepared.promptInjectionFlagged,
              });
              return flushed;
            }),
          );

          return Stream.concat(decodedBody, tailChunks);
        }

        const failedAtMs = yield* Clock.currentTimeMillis;
        const finalError =
          lastError ??
          new LlmRouterGatewayError({
            code: "no_eligible_candidate",
            httpStatus: 503,
            message: `All upstream streaming attempts failed for model "${request.model}".`,
          });
        yield* logOutcome({
          requestModel: request.model,
          resolvedModel: null,
          providerId: targets[0]?.provider.id ?? null,
          accountId: targets[0]?.account.id ?? null,
          comboId: combo?.id ?? null,
          virtualKeyId: context?.virtualKey?.id ?? null,
          protocol: targets[0]?.provider.protocol ?? null,
          status: "error",
          httpStatus: finalError.httpStatus,
          errorCategory:
            (finalError.errorCategory as LlmRouterErrorCategory | undefined) ?? "server_error",
          latencyMs: Math.max(0, failedAtMs - startedMs),
          tokensSavedByCompression: prepared.tokensSavedByCompression,
          estimatedCostUsd: 0,
          cacheHit: false,
          fallbackAttempts,
          secretsRedactedCount: prepared.secretsRedactedCount,
          promptInjectionFlagged: prepared.promptInjectionFlagged,
        });
        return yield* finalError;
      }),
    );

  const responses: LlmRouterService["Service"]["responses"] = Effect.fn(
    "LlmRouterService.responses",
  )(function* ({ request, context }) {
    const startedMs = yield* Clock.currentTimeMillis;
    const settings = yield* store.getSettings.pipe(
      Effect.mapError(mapStoreError("Failed to load LLM router settings.")),
    );
    const chatEquivalent = responsesRequestToChatRequest(request);
    const estimatedInputTokens = estimateMessagesTokens(chatEquivalent.messages);

    if (context?.virtualKey) {
      yield* enforceVirtualKeyPolicy(context.virtualKey, request.model, estimatedInputTokens);
    }

    const sessionId = extractSessionId(context, chatEquivalent);
    const { combo, targets, pricing } = yield* resolveCandidates({
      targetModel: request.model,
      settings,
      estimatedInputTokens,
      estimatedOutputTokens: request.maxOutputTokens ?? 512,
      requiresTools: (request.tools?.length ?? 0) > 0,
      requiresVision: false,
      requiresReasoning: request.reasoning?.effort !== undefined,
      context,
      sessionId,
    });

    if (targets.length === 0) {
      return yield* new LlmRouterGatewayError({
        code: "no_eligible_candidate",
        httpStatus: 503,
        message: `No eligible provider or account available for model "${request.model}".`,
      });
    }

    const primaryTarget = targets[0]!;
    if (
      primaryTarget.provider.protocol === "openai-compatible" ||
      primaryTarget.provider.protocol === "oauth-openai"
    ) {
      const prepared = yield* applyGuardrailsAndCompression(
        chatEquivalent,
        settings,
        combo,
        context,
      );
      const authToken = yield* resolveAuthHeaderForAccount(
        primaryTarget.provider,
        primaryTarget.account,
      ).pipe(Effect.orElseSucceed(() => null));
      const responsesUrl = buildEndpointUrl(primaryTarget.provider.baseUrl, "/v1/responses");
      const responsesBody = toOpenAiResponsesRequest({
        ...request,
        model: primaryTarget.modelId,
        input: prepared.request.messages,
        stream: false,
      });
      let httpReq = HttpClientRequest.post(responsesUrl).pipe(
        HttpClientRequest.bodyJsonUnsafe(responsesBody),
        HttpClientRequest.setHeader("content-type", "application/json"),
      );
      if (authToken) {
        httpReq = HttpClientRequest.setHeader(httpReq, "authorization", `Bearer ${authToken}`);
      }
      for (const [k, v] of Object.entries(primaryTarget.provider.defaultHeaders)) {
        httpReq = HttpClientRequest.setHeader(httpReq, k, v);
      }
      const res = yield* httpClient
        .execute(httpReq)
        .pipe(Effect.timeout(DEFAULT_UPSTREAM_TIMEOUT), Effect.result);
      if (Result.isSuccess(res) && res.success.status < 400) {
        const json = yield* res.success.json.pipe(Effect.orElseSucceed(() => null));
        if (json && typeof json === "object" && "object" in json && json.object === "response") {
          const decoded = fromOpenAiResponsesResponse(json);
          const endMs = yield* Clock.currentTimeMillis;
          yield* persistCircuitSuccess(
            primaryTarget.account,
            Math.max(0, endMs - startedMs),
            endMs,
          );
          const estimatedCostUsd = estimateRequestCostUsd(
            pricing,
            primaryTarget.modelId,
            decoded.usage,
            primaryTarget.provider.id,
          );
          yield* logOutcome({
            requestModel: request.model,
            resolvedModel: primaryTarget.modelId,
            providerId: primaryTarget.provider.id,
            accountId: primaryTarget.account.id,
            comboId: combo?.id ?? null,
            virtualKeyId: context?.virtualKey?.id ?? null,
            protocol: primaryTarget.provider.protocol,
            status: "success",
            httpStatus: 200,
            errorCategory: null,
            latencyMs: Math.max(0, endMs - startedMs),
            usage: decoded.usage,
            tokensSavedByCompression: prepared.tokensSavedByCompression,
            estimatedCostUsd,
            cacheHit: false,
            fallbackAttempts: 0,
            secretsRedactedCount: prepared.secretsRedactedCount,
            promptInjectionFlagged: prepared.promptInjectionFlagged,
          });
          return restoreSecretsOnResponses(
            decoded,
            prepared.vault,
            settings.guardrails.reversibleRedaction,
          );
        }
      }
    }

    // Fallback or non-OpenAI provider: execute via canonical chat pipeline and translate to Responses.
    const chatRes = yield* chatCompletion({ request: chatEquivalent, context });
    return chatResponseToResponsesResponse(chatRes);
  });

  const streamResponses: LlmRouterService["Service"]["streamResponses"] = ({ request, context }) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const settings = yield* store.getSettings.pipe(
          Effect.mapError(mapStoreError("Failed to load LLM router settings.")),
        );
        const chatEquivalent = responsesRequestToChatRequest(request);
        const estimatedInputTokens = estimateMessagesTokens(chatEquivalent.messages);
        const sessionId = extractSessionId(context, chatEquivalent);
        const { combo, targets } = yield* resolveCandidates({
          targetModel: request.model,
          settings,
          estimatedInputTokens,
          estimatedOutputTokens: request.maxOutputTokens ?? 512,
          requiresTools: (request.tools?.length ?? 0) > 0,
          requiresVision: false,
          requiresReasoning: request.reasoning?.effort !== undefined,
          context,
          sessionId,
        });
        const primary = targets[0];
        if (
          primary &&
          (primary.provider.protocol === "openai-compatible" ||
            primary.provider.protocol === "oauth-openai")
        ) {
          const authToken = yield* resolveAuthHeaderForAccount(
            primary.provider,
            primary.account,
          ).pipe(Effect.orElseSucceed(() => null));
          const responsesUrl = buildEndpointUrl(primary.provider.baseUrl, "/v1/responses");
          const prepared = yield* applyGuardrailsAndCompression(
            chatEquivalent,
            settings,
            combo,
            context,
          );
          let httpReq = HttpClientRequest.post(responsesUrl).pipe(
            HttpClientRequest.bodyJsonUnsafe(
              toOpenAiResponsesRequest({
                ...request,
                model: primary.modelId,
                input: prepared.request.messages,
                stream: true,
              }),
            ),
            HttpClientRequest.setHeader("content-type", "application/json"),
          );
          if (authToken) {
            httpReq = HttpClientRequest.setHeader(httpReq, "authorization", `Bearer ${authToken}`);
          }
          const res = yield* httpClient
            .execute(httpReq)
            .pipe(Effect.timeout(DEFAULT_UPSTREAM_TIMEOUT), Effect.result);
          if (Result.isSuccess(res) && res.success.status < 400) {
            const decoder = createOpenAiResponsesSseDecoder();
            const restorer =
              settings.guardrails.reversibleRedaction && prepared.vault.placeholderToSecret.size > 0
                ? createStreamSecretRestorer(prepared.vault)
                : null;
            const restoreChunk = (c: CanonicalStreamChunk) =>
              restorer ? restorer.restoreChunk(c) : c;
            return res.success.stream.pipe(
              Stream.decodeText(),
              Stream.flatMap((chunk) => Stream.fromIterable(decoder.push(chunk).map(restoreChunk))),
              Stream.concat(
                Stream.fromIterableEffect(Effect.sync(() => decoder.flush().map(restoreChunk))),
              ),
              Stream.mapError(
                (cause) =>
                  new LlmRouterGatewayError({
                    code: "upstream_failed",
                    httpStatus: 502,
                    message: "Upstream responses stream interrupted.",
                    cause,
                  }),
              ),
            );
          }
        }
        return streamChatCompletion({ request: chatEquivalent, context });
      }),
    );

  const embeddings: LlmRouterService["Service"]["embeddings"] = Effect.fn(
    "LlmRouterService.embeddings",
  )(function* ({ request, context }) {
    const startedMs = yield* Clock.currentTimeMillis;
    const settings = yield* store.getSettings.pipe(
      Effect.mapError(mapStoreError("Failed to load LLM router settings.")),
    );
    const inputList = Array.isArray(request.input) ? request.input : [request.input];
    const estimatedInputTokens = Math.max(
      1,
      Math.ceil(inputList.reduce((sum, item) => sum + item.length, 0) / 4),
    );

    if (context?.virtualKey) {
      yield* enforceVirtualKeyPolicy(context.virtualKey, request.model, estimatedInputTokens);
    }

    const { targets } = yield* resolveCandidates({
      targetModel: request.model,
      settings,
      estimatedInputTokens,
      estimatedOutputTokens: 0,
      requiresTools: false,
      requiresVision: false,
      requiresReasoning: false,
      context,
    });

    if (targets.length === 0) {
      return yield* new LlmRouterGatewayError({
        code: "no_eligible_candidate",
        httpStatus: 503,
        message: `No eligible provider available for embeddings model "${request.model}".`,
      });
    }

    for (const target of targets) {
      const attemptStartMs = yield* Clock.currentTimeMillis;
      const authToken = yield* resolveAuthHeaderForAccount(target.provider, target.account).pipe(
        Effect.orElseSucceed(() => null),
      );
      const url = buildEndpointUrl(target.provider.baseUrl, "/v1/embeddings");
      let httpReq = HttpClientRequest.post(url).pipe(
        HttpClientRequest.bodyJsonUnsafe(
          toOpenAiEmbeddingRequest({ ...request, model: target.modelId }),
        ),
        HttpClientRequest.setHeader("content-type", "application/json"),
      );
      if (authToken) {
        httpReq = HttpClientRequest.setHeader(httpReq, "authorization", `Bearer ${authToken}`);
      }
      for (const [k, v] of Object.entries(target.provider.defaultHeaders)) {
        httpReq = HttpClientRequest.setHeader(httpReq, k, v);
      }

      const res = yield* httpClient
        .execute(httpReq)
        .pipe(Effect.timeout(DEFAULT_UPSTREAM_TIMEOUT), Effect.result);
      const attemptEndMs = yield* Clock.currentTimeMillis;
      if (Result.isFailure(res)) {
        yield* persistCircuitFailure(
          target.account,
          { statusCode: 502, message: "network_error" },
          attemptEndMs,
        );
        continue;
      }
      if (res.success.status >= 400) {
        yield* persistCircuitFailure(
          target.account,
          { statusCode: res.success.status, headers: normalizeHttpHeaders(res.success.headers) },
          attemptEndMs,
        );
        continue;
      }
      const payload = yield* res.success.json.pipe(
        Effect.mapError(
          (cause) =>
            new LlmRouterGatewayError({
              code: "upstream_failed",
              httpStatus: 502,
              message: "Invalid embedding response JSON.",
              cause,
            }),
        ),
      );
      const decoded = fromOpenAiEmbeddingResponse(payload);
      yield* persistCircuitSuccess(
        target.account,
        Math.max(0, attemptEndMs - attemptStartMs),
        attemptEndMs,
      );
      yield* logOutcome({
        requestModel: request.model,
        resolvedModel: target.modelId,
        providerId: target.provider.id,
        accountId: target.account.id,
        comboId: null,
        virtualKeyId: context?.virtualKey?.id ?? null,
        protocol: target.provider.protocol,
        status: "success",
        httpStatus: 200,
        errorCategory: null,
        latencyMs: Math.max(0, attemptEndMs - startedMs),
        usage: {
          inputTokens: decoded.usage.promptTokens,
          outputTokens: 0,
          totalTokens: decoded.usage.totalTokens,
        },
        tokensSavedByCompression: 0,
        estimatedCostUsd: 0,
        cacheHit: false,
        fallbackAttempts: 0,
        secretsRedactedCount: 0,
        promptInjectionFlagged: false,
      });
      return decoded;
    }

    return yield* new LlmRouterGatewayError({
      code: "upstream_failed",
      httpStatus: 502,
      message: "All embedding upstream attempts failed.",
    });
  });

  const recordExecutionTruth: LlmRouterService["Service"]["recordExecutionTruth"] = Effect.fn(
    "LlmRouterService.recordExecutionTruth",
  )(function* (input) {
    const nowMs = yield* Clock.currentTimeMillis;
    const repoKey = input.repoKey?.trim() || "default";
    const language = input.language?.trim() || "typescript";
    const taskKind = input.taskKind?.trim() || "coding";
    const key = {
      repoKey,
      language,
      taskKind,
      providerModelKey: input.providerModelKey,
    };
    const stats = truthBandit.recordOutcome(key, input.signal, {
      ...(input.weight !== undefined ? { weight: input.weight } : {}),
      nowMs,
    });
    const existingRows = yield* store.listTruthBanditRows.pipe(
      Effect.mapError(mapStoreError("Failed to read truth bandit rows.")),
    );
    const existing = existingRows.find(
      (r) =>
        r.repoKey === repoKey &&
        r.language === language &&
        r.taskKind === taskKind &&
        r.modelKey === input.providerModelKey,
    );
    const prevLatency = existing?.ewmaLatencyMs ?? 0;
    const nextLatency =
      input.latencyMs !== undefined
        ? prevLatency === 0
          ? input.latencyMs
          : prevLatency * 0.75 + input.latencyMs * 0.25
        : prevLatency;
    const prevRetries = existing?.ewmaRetries ?? 0;
    const nextRetries = prevRetries * 0.75 + (input.signal === "retry" ? 0.25 : 0);

    const saved = yield* store
      .upsertTruthBanditRow({
        repoKey,
        language,
        taskKind,
        modelKey: input.providerModelKey,
        alpha: stats.alpha,
        beta: stats.beta,
        ewmaScore: stats.ewmaScore,
        ewmaLatencyMs: nextLatency,
        ewmaRetries: nextRetries,
        observations: stats.observations,
        passes: stats.passes,
        failures: stats.failures,
        reverts: stats.reverts,
      })
      .pipe(Effect.mapError(mapStoreError("Failed to persist truth bandit feedback.")));
    return LlmRouterStore.toTruthBanditContractStats(saved);
  });

  const getSnapshot: LlmRouterService["Service"]["getSnapshot"] = Effect.fn(
    "LlmRouterService.getSnapshot",
  )(function* () {
    const nowMs = yield* Clock.currentTimeMillis;
    const settings = yield* store.getSettings.pipe(
      Effect.mapError(mapStoreError("Failed to read LLM router settings.")),
    );
    const providers = yield* store.listProviders.pipe(
      Effect.mapError(mapStoreError("Failed to list LLM router providers.")),
    );
    const accountRows = yield* store.listAccounts.pipe(
      Effect.mapError(mapStoreError("Failed to list LLM router accounts.")),
    );
    const combos = yield* store.listCombos.pipe(
      Effect.mapError(mapStoreError("Failed to list LLM router combos.")),
    );
    const virtualKeys = yield* store.listVirtualKeys.pipe(
      Effect.mapError(mapStoreError("Failed to list LLM router virtual keys.")),
    );

    const accounts = yield* Effect.forEach(accountRows, (row) =>
      toAccountMetadataWithRuntime(row, nowMs),
    );
    return {
      providers,
      accounts,
      combos,
      virtualKeys,
      ...settings,
    };
  });

  const listModels: LlmRouterService["Service"]["listModels"] = Effect.fn(
    "LlmRouterService.listModels",
  )(function* (input) {
    const providers = yield* store.listProviders.pipe(
      Effect.mapError(mapStoreError("Failed to list providers.")),
    );
    const combos = yield* store.listCombos.pipe(
      Effect.mapError(mapStoreError("Failed to list combos.")),
    );
    const pricing = buildPricingCatalog(providers);

    const models: LlmRouterModelInfo[] = [];
    for (const alias of AUTO_ROUTE_ALIASES) {
      if (input?.providerId && input.providerId !== "auto") continue;
      models.push({
        id: alias.id,
        providerId: "auto",
        providerName: "Verity Auto-Router",
        protocol: "openai-compatible",
        locality: alias.id === "auto/local" ? "local" : "remote",
        contextWindow: null,
        maxOutputTokens: null,
        isAutoAlias: true,
        isCombo: false,
      });
    }

    for (const combo of combos) {
      if (!combo.enabled && !input?.includeDisabled) continue;
      if (input?.providerId && input.providerId !== "combo") continue;
      models.push({
        id: combo.id,
        providerId: "combo",
        providerName: combo.name,
        protocol: "openai-compatible",
        locality: "remote",
        contextWindow: null,
        maxOutputTokens: null,
        isAutoAlias: false,
        isCombo: true,
      });
    }

    for (const provider of providers) {
      if (!provider.enabled && !input?.includeDisabled) continue;
      if (input?.providerId && input.providerId !== provider.id) continue;
      for (const modelId of provider.customModels) {
        const entry = pricing.lookup(modelId, provider.id);
        const override = provider.pricingOverrides[modelId];
        models.push({
          id: modelId,
          providerId: provider.id,
          providerName: provider.name,
          protocol: provider.protocol,
          locality: provider.locality,
          contextWindow: override?.contextWindow ?? entry?.contextWindow ?? null,
          maxOutputTokens: override?.maxOutputTokens ?? entry?.maxOutputTokens ?? null,
          isAutoAlias: false,
          isCombo: false,
        });
      }
    }

    return { models };
  });

  const listLogs: LlmRouterService["Service"]["listLogs"] = Effect.fn("LlmRouterService.listLogs")(
    function* (input) {
      const logs = yield* store
        .listLogs(input)
        .pipe(Effect.mapError(mapStoreError("Failed to list LLM router logs.")));
      return { logs };
    },
  );

  const getMetrics: LlmRouterService["Service"]["getMetrics"] = Effect.fn(
    "LlmRouterService.getMetrics",
  )(function* (input) {
    const nowMs = yield* Clock.currentTimeMillis;
    const windowHours = Math.max(1, input?.windowHours ?? 24);
    const windowEndIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
    const windowStartIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs - windowHours * 3_600_000));
    const summary = yield* store
      .getMetricsSummary({ windowStartIso, windowEndIso })
      .pipe(Effect.mapError(mapStoreError("Failed to compute LLM router metrics.")));
    const banditRows = yield* store.listTruthBanditRows.pipe(
      Effect.mapError(mapStoreError("Failed to list truth bandit stats.")),
    );
    return {
      summary,
      banditStats: banditRows.map(LlmRouterStore.toTruthBanditContractStats),
    };
  });

  const testConnection: LlmRouterService["Service"]["testConnection"] = Effect.fn(
    "LlmRouterService.testConnection",
  )(function* (input) {
    const provider = yield* store
      .getProvider(input.providerId)
      .pipe(Effect.mapError(mapStoreError("Failed to look up provider.")));
    if (!provider) {
      return yield* new LlmRouterOperationError({
        reason: "provider_not_found",
        providerId: input.providerId,
        message: `Provider "${input.providerId}" not found.`,
      });
    }

    const accounts = yield* store.listAccounts.pipe(
      Effect.mapError(mapStoreError("Failed to list accounts.")),
    );
    const account = input.accountId
      ? accounts.find((a) => a.id === input.accountId && a.providerId === provider.id)
      : accounts.find((a) => a.providerId === provider.id && a.enabled);

    let authToken: string | null = null;
    if (account) {
      authToken = yield* resolveAuthHeaderForAccount(provider, account).pipe(
        Effect.orElseSucceed(() => null),
      );
    }

    const startedMs = yield* Clock.currentTimeMillis;
    const probeUrl =
      provider.protocol === "gemini" || provider.protocol === "oauth-gemini"
        ? buildEndpointUrl(provider.baseUrl, "/v1beta/models")
        : buildEndpointUrl(provider.baseUrl, "/v1/models");

    let req = HttpClientRequest.get(probeUrl);
    for (const [k, v] of Object.entries(provider.defaultHeaders)) {
      req = HttpClientRequest.setHeader(req, k, v);
    }
    if (authToken) {
      if (provider.protocol === "anthropic") {
        req = HttpClientRequest.setHeader(req, "x-api-key", authToken);
        req = HttpClientRequest.setHeader(req, "anthropic-version", "2023-06-01");
      } else if (provider.protocol === "gemini") {
        req = HttpClientRequest.setHeader(req, "x-goog-api-key", authToken);
      } else {
        req = HttpClientRequest.setHeader(req, "authorization", `Bearer ${authToken}`);
      }
    }

    const res = yield* httpClient
      .execute(req)
      .pipe(Effect.timeout(TEST_CONNECTION_TIMEOUT), Effect.result);
    const endedMs = yield* Clock.currentTimeMillis;
    const latencyMs = Math.max(0, endedMs - startedMs);

    if (Result.isFailure(res)) {
      return {
        ok: false,
        latencyMs,
        httpStatus: null,
        errorCategory: "server_error",
        message: "Connection probe failed or timed out.",
        discoveredModels: [],
      };
    }

    const response = res.success;
    if (response.status >= 400) {
      const classified = classifyProviderFailure(
        { statusCode: response.status, headers: normalizeHttpHeaders(response.headers) },
        endedMs,
      );
      return {
        ok: false,
        latencyMs,
        httpStatus: response.status,
        errorCategory: classified.category,
        message: `Provider responded with HTTP ${response.status}.`,
        discoveredModels: [],
      };
    }

    const body = yield* response.json.pipe(Effect.orElseSucceed(() => null));
    const parsedModels = decodeOpenAiModelsBody(body);
    const discoveredModels: string[] = [];
    if (Option.isSome(parsedModels)) {
      for (const item of parsedModels.value.data ?? []) {
        discoveredModels.push(item.id);
      }
      for (const item of parsedModels.value.models ?? []) {
        const id = item.id ?? item.name;
        if (id) discoveredModels.push(id);
      }
    }

    return {
      ok: true,
      latencyMs,
      httpStatus: response.status,
      errorCategory: null,
      message: null,
      discoveredModels,
    };
  });

  const updateSettings: LlmRouterService["Service"]["updateSettings"] = Effect.fn(
    "LlmRouterService.updateSettings",
  )(function* (input) {
    yield* store
      .updateSettings(input)
      .pipe(Effect.mapError(mapStoreError("Failed to update LLM router settings.")));
    return yield* getSnapshot({});
  });

  const upsertCombo: LlmRouterService["Service"]["upsertCombo"] = Effect.fn(
    "LlmRouterService.upsertCombo",
  )(function* (input) {
    const id = input.id ?? `combo_${yield* random.uuidV4()}`;
    return yield* store
      .upsertCombo({
        id,
        name: input.name,
        strategy: input.strategy,
        compressionPreset: input.compressionPreset,
        fallbackOn: input.fallbackOn,
        steps: input.steps,
        enabled: input.enabled,
      })
      .pipe(Effect.mapError(mapStoreError("Failed to save combo.")));
  });

  const deleteCombo: LlmRouterService["Service"]["deleteCombo"] = Effect.fn(
    "LlmRouterService.deleteCombo",
  )(function* (input) {
    const deleted = yield* store
      .deleteCombo(input.comboId)
      .pipe(Effect.mapError(mapStoreError("Failed to delete combo.")));
    return { deleted };
  });

  const clearCache: LlmRouterService["Service"]["clearCache"] = Effect.fn(
    "LlmRouterService.clearCache",
  )(function* () {
    memoryCache.clear();
    const clearedEntries = yield* store.clearCache.pipe(
      Effect.mapError(mapStoreError("Failed to clear response cache.")),
    );
    return { clearedEntries };
  });

  const resetCircuitBreaker: LlmRouterService["Service"]["resetCircuitBreaker"] = Effect.fn(
    "LlmRouterService.resetCircuitBreaker",
  )(function* (input) {
    const nowMs = yield* Clock.currentTimeMillis;
    const existing = yield* store
      .getAccount(input.accountId)
      .pipe(Effect.mapError(mapStoreError("Failed to load account.")));
    if (!existing) {
      return yield* new LlmRouterOperationError({
        reason: "account_not_found",
        accountId: input.accountId,
        message: `Account "${input.accountId}" not found.`,
      });
    }
    circuitBreaker.reset(input.accountId);
    const updated = yield* store
      .updateAccountRuntimeState({
        accountId: input.accountId,
        circuitState: "closed",
        cooldownUntil: null,
        consecutiveFailures: 0,
        lastErrorCategory: null,
        quotaResetAt: null,
        ewmaLatencyMs: existing.ewmaLatencyMs,
        ewmaSuccessRate: 1,
      })
      .pipe(Effect.mapError(mapStoreError("Failed to reset account circuit state.")));
    return yield* toAccountMetadataWithRuntime(updated ?? existing, nowMs);
  });

  const upsertProvider: LlmRouterService["Service"]["upsertProvider"] = Effect.fn(
    "LlmRouterService.upsertProvider",
  )(function* (input) {
    const id = input.id ?? `prov_${yield* random.uuidV4()}`;
    return yield* store
      .upsertProvider({
        id,
        name: input.name,
        protocol: input.protocol,
        baseUrl: input.baseUrl,
        locality: input.locality,
        enabled: input.enabled,
        defaultHeaders: input.defaultHeaders ?? {},
        customModels: input.customModels ?? [],
        pricingOverrides: input.pricingOverrides ?? {},
      })
      .pipe(Effect.mapError(mapStoreError("Failed to save provider.")));
  });

  const deleteProvider: LlmRouterService["Service"]["deleteProvider"] = Effect.fn(
    "LlmRouterService.deleteProvider",
  )(function* (input) {
    const accounts = yield* store.listAccounts.pipe(
      Effect.mapError(mapStoreError("Failed to list accounts before provider delete.")),
    );
    for (const account of accounts) {
      if (account.providerId === input.providerId) {
        yield* credentials.removeCredential(account.id).pipe(Effect.ignore);
      }
    }
    const deleted = yield* store
      .deleteProvider(input.providerId)
      .pipe(Effect.mapError(mapStoreError("Failed to delete provider.")));
    return { deleted };
  });

  const upsertAccount: LlmRouterService["Service"]["upsertAccount"] = Effect.fn(
    "LlmRouterService.upsertAccount",
  )(function* (input) {
    const nowMs = yield* Clock.currentTimeMillis;
    const provider = yield* store
      .getProvider(input.providerId)
      .pipe(Effect.mapError(mapStoreError("Failed to verify provider.")));
    if (!provider) {
      return yield* new LlmRouterOperationError({
        reason: "provider_not_found",
        providerId: input.providerId,
        message: `Provider "${input.providerId}" not found.`,
      });
    }

    const accountId = input.id ?? `acct_${yield* random.uuidV4()}`;
    const existing = yield* store
      .getAccount(accountId)
      .pipe(Effect.mapError(mapStoreError("Failed to read existing account.")));
    let secretKeyRef = existing?.secretKeyRef ?? null;

    if (input.clearCredential) {
      yield* credentials
        .removeCredential(accountId)
        .pipe(
          Effect.mapError(mapCredentialError(accountId, "Failed to clear account credential.")),
        );
      secretKeyRef = null;
    } else if (input.apiKey !== undefined && input.apiKey.trim().length > 0) {
      secretKeyRef = yield* credentials
        .setApiKey(accountId, input.apiKey.trim())
        .pipe(Effect.mapError(mapCredentialError(accountId, "Failed to store account API key.")));
    }

    const saved = yield* store
      .upsertAccount({
        id: accountId,
        providerId: input.providerId,
        label: input.label,
        authType: input.authType,
        secretKeyRef,
        weight: input.weight,
        priority: input.priority,
        enabled: input.enabled,
      })
      .pipe(Effect.mapError(mapStoreError("Failed to save account.")));

    return yield* toAccountMetadataWithRuntime(saved, nowMs);
  });

  const deleteAccount: LlmRouterService["Service"]["deleteAccount"] = Effect.fn(
    "LlmRouterService.deleteAccount",
  )(function* (input) {
    yield* credentials.removeCredential(input.accountId).pipe(Effect.ignore);
    circuitBreaker.reset(input.accountId);
    const deleted = yield* store
      .deleteAccount(input.accountId)
      .pipe(Effect.mapError(mapStoreError("Failed to delete account.")));
    return { deleted };
  });

  const mapOAuthErr = (cause: LlmRouterOAuthService.LlmRouterOAuthError) =>
    new LlmRouterOperationError({
      reason:
        cause.reason === "provider_not_found"
          ? "provider_not_found"
          : cause.reason === "account_not_found"
            ? "account_not_found"
            : cause.reason === "flow_not_found"
              ? "oauth_flow_not_found"
              : "oauth_failed",
      ...(cause.accountId !== undefined ? { accountId: cause.accountId } : {}),
      message: cause.message,
      cause,
    });

  const oauthStart: LlmRouterService["Service"]["oauthStart"] = Effect.fn(
    "LlmRouterService.oauthStart",
  )(function* (input) {
    return yield* oauthService.start(input).pipe(Effect.mapError(mapOAuthErr));
  });

  const oauthComplete: LlmRouterService["Service"]["oauthComplete"] = Effect.fn(
    "LlmRouterService.oauthComplete",
  )(function* (input) {
    return yield* oauthService.complete(input).pipe(Effect.mapError(mapOAuthErr));
  });

  const oauthCancel: LlmRouterService["Service"]["oauthCancel"] = Effect.fn(
    "LlmRouterService.oauthCancel",
  )(function* (input) {
    return yield* oauthService.cancel(input).pipe(Effect.mapError(mapOAuthErr));
  });

  const oauthLogout: LlmRouterService["Service"]["oauthLogout"] = Effect.fn(
    "LlmRouterService.oauthLogout",
  )(function* (input) {
    return yield* oauthService.logout(input.accountId).pipe(Effect.mapError(mapOAuthErr));
  });

  const hashVirtualKey = (rawKey: string) =>
    digest.digest(Digest.sha256, new TextEncoder().encode(rawKey)).pipe(
      Effect.map(Hex.encode),
      Effect.mapError(
        (cause) =>
          new LlmRouterOperationError({
            reason: "persistence_failed",
            message: "Failed to hash virtual key.",
            cause,
          }),
      ),
    );

  const createVirtualKey: LlmRouterService["Service"]["createVirtualKey"] = Effect.fn(
    "LlmRouterService.createVirtualKey",
  )(function* (input) {
    const id = `vk_${yield* random.uuidV4()}`;
    const secretBytes = yield* random.randomBytes(24);
    const rawKey = `${VIRTUAL_KEY_PREFIX}${Base64Url.encode(secretBytes)}`;
    const keyPrefix = rawKey.slice(0, 16);
    const keyHash = yield* hashVirtualKey(rawKey);
    const metadata = yield* store
      .createVirtualKey({
        id,
        name: input.name,
        keyPrefix,
        keyHash,
        allowedModels: input.allowedModels ?? null,
        rpmLimit: input.rpmLimit ?? null,
        tpmLimit: input.tpmLimit ?? null,
        dailyBudgetUsd: input.dailyBudgetUsd ?? null,
        monthlyBudgetUsd: input.monthlyBudgetUsd ?? null,
        expiresAt: input.expiresAt ?? null,
      })
      .pipe(Effect.mapError(mapStoreError("Failed to create virtual key.")));
    return {
      ...metadata,
      rawKey,
    };
  });

  const updateVirtualKey: LlmRouterService["Service"]["updateVirtualKey"] = Effect.fn(
    "LlmRouterService.updateVirtualKey",
  )(function* (input) {
    const updated = yield* store
      .updateVirtualKey(input)
      .pipe(Effect.mapError(mapStoreError("Failed to update virtual key.")));
    if (!updated) {
      return yield* new LlmRouterOperationError({
        reason: "virtual_key_not_found",
        message: `Virtual key "${input.id}" not found.`,
      });
    }
    return updated;
  });

  const revokeVirtualKey: LlmRouterService["Service"]["revokeVirtualKey"] = Effect.fn(
    "LlmRouterService.revokeVirtualKey",
  )(function* (input) {
    const revoked = yield* store
      .revokeVirtualKey(input.id)
      .pipe(Effect.mapError(mapStoreError("Failed to revoke virtual key.")));
    if (!revoked) {
      return yield* new LlmRouterOperationError({
        reason: "virtual_key_not_found",
        message: `Virtual key "${input.id}" not found.`,
      });
    }
    return revoked;
  });

  const authenticateVirtualKey: LlmRouterService["Service"]["authenticateVirtualKey"] = Effect.fn(
    "LlmRouterService.authenticateVirtualKey",
  )(function* (rawKey) {
    if (!rawKey.startsWith(VIRTUAL_KEY_PREFIX)) {
      return null;
    }
    const nowMs = yield* Clock.currentTimeMillis;
    const keyHash = yield* hashVirtualKey(rawKey);
    const record = yield* store
      .getVirtualKeyByHash(keyHash)
      .pipe(Effect.mapError(mapStoreError("Failed to authenticate virtual key.")));
    if (!record) return null;

    const storedBytes = Hex.decode(record.keyHash);
    const presentedBytes = Hex.decode(keyHash);
    if (
      Result.isFailure(storedBytes) ||
      Result.isFailure(presentedBytes) ||
      !Mac.timingSafeEqual(storedBytes.success, presentedBytes.success)
    ) {
      return null;
    }

    const meta = record.metadata;
    if (!meta.enabled || meta.revokedAt !== null) return null;
    if (meta.expiresAt !== null) {
      const expMs = Date.parse(meta.expiresAt);
      if (Number.isFinite(expMs) && expMs <= nowMs) return null;
    }
    return meta;
  });

  const flushLogs: LlmRouterService["Service"]["flushLogs"] = store.flushLogs.pipe(
    Effect.mapError(mapStoreError("Failed to flush router logs.")),
  );

  const pruneLogs: LlmRouterService["Service"]["pruneLogs"] = Effect.fn(
    "LlmRouterService.pruneLogs",
  )(function* (olderThanIso) {
    return yield* store
      .pruneLogs(olderThanIso)
      .pipe(Effect.mapError(mapStoreError("Failed to prune router logs.")));
  });

  return LlmRouterService.of({
    chatCompletion,
    streamChatCompletion,
    responses,
    streamResponses,
    embeddings,
    recordExecutionTruth,
    getSnapshot,
    listModels,
    listLogs,
    getMetrics,
    testConnection,
    updateSettings,
    upsertCombo,
    deleteCombo,
    clearCache,
    resetCircuitBreaker,
    upsertProvider,
    deleteProvider,
    upsertAccount,
    deleteAccount,
    oauthStart,
    oauthComplete,
    oauthCancel,
    oauthLogout,
    createVirtualKey,
    updateVirtualKey,
    revokeVirtualKey,
    authenticateVirtualKey,
    flushLogs,
    pruneLogs,
  });
});

function restoreSecretsOnResponses(
  res: CanonicalResponsesResponse,
  vault: SecretVault,
  enabled: boolean,
): CanonicalResponsesResponse {
  if (!enabled || vault.placeholderToSecret.size === 0) return res;
  const outputMessages = res.outputMessages.map((msg) => restoreMessageSecrets(msg, vault));
  const outputText = outputMessages.map(extractMessageText).join("\n") || res.outputText;
  return {
    ...res,
    outputText,
    outputMessages,
  };
}

export const layer = Layer.effect(LlmRouterService, make);
