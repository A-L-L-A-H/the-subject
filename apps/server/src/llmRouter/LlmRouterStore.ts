import {
  type LlmRouterAccountMetadata,
  LlmRouterAutoPolicy,
  LlmRouterCacheConfig,
  type LlmRouterCircuitState,
  type LlmRouterCombo,
  LlmRouterComboStep,
  type LlmRouterComboStrategy,
  LlmRouterCompressionConfig,
  type LlmRouterCompressionPreset,
  type LlmRouterErrorCategory,
  LlmRouterFallbackTrigger,
  LlmRouterGuardrailConfig,
  type LlmRouterLocality,
  type LlmRouterMetricsSummary,
  LlmRouterPricingOverride,
  type LlmRouterProtocol,
  type LlmRouterProviderConfig,
  type LlmRouterRequestLogEntry,
  type LlmRouterRequestLogStatus,
  type LlmRouterTruthBanditStats,
  type LlmRouterVirtualKeyMetadata,
  PortSchema,
} from "@thesubject/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";

const PersistedRouterSettings = Schema.Struct({
  autoPolicy: LlmRouterAutoPolicy,
  guardrails: LlmRouterGuardrailConfig,
  cache: LlmRouterCacheConfig,
  compression: LlmRouterCompressionConfig,
  gatewayPort: Schema.NullOr(PortSchema),
  gatewayEnabled: Schema.Boolean,
});
export type PersistedRouterSettings = typeof PersistedRouterSettings.Type;

export const DEFAULT_LLM_ROUTER_SETTINGS: PersistedRouterSettings = {
  autoPolicy: {
    cacheAffinityWeight: 0.25,
    truthBanditWeight: 0.3,
    latencyWeight: 0.15,
    costWeight: 0.15,
    reliabilityWeight: 0.15,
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
    maxEntries: 512,
    maxBytes: 16 * 1024 * 1024,
    idempotencyTtlSeconds: 600,
  },
  compression: {
    defaultPreset: "balanced",
    toolOutputMaxChars: 3_000,
    deduplicateFileReads: true,
    rollingSummaryThresholdRatio: 0.85,
  },
  gatewayPort: null,
  gatewayEnabled: false,
};

const decodePersistedSettings = Schema.decodeUnknownEffect(
  Schema.fromJsonString(PersistedRouterSettings),
);
const encodePersistedSettings = Schema.encodeEffect(Schema.fromJsonString(PersistedRouterSettings));

const StringRecordSchema = Schema.Record(Schema.String, Schema.String);
const StringArraySchema = Schema.Array(Schema.String);
const PricingOverridesRecordSchema = Schema.Record(Schema.String, LlmRouterPricingOverride);
const FallbackTriggersArraySchema = Schema.Array(LlmRouterFallbackTrigger);
const ComboStepsArraySchema = Schema.Array(LlmRouterComboStep);

const decodeHeadersJson = Schema.decodeUnknownSync(Schema.fromJsonString(StringRecordSchema));
const encodeHeadersJson = Schema.encodeSync(Schema.fromJsonString(StringRecordSchema));
const decodeStringArrayJson = Schema.decodeUnknownSync(Schema.fromJsonString(StringArraySchema));
const encodeStringArrayJson = Schema.encodeSync(Schema.fromJsonString(StringArraySchema));
const decodePricingOverridesJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(PricingOverridesRecordSchema),
);
const encodePricingOverridesJson = Schema.encodeSync(
  Schema.fromJsonString(PricingOverridesRecordSchema),
);
const decodeFallbackTriggersJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(FallbackTriggersArraySchema),
);
const encodeFallbackTriggersJson = Schema.encodeSync(
  Schema.fromJsonString(FallbackTriggersArraySchema),
);
const decodeComboStepsJson = Schema.decodeUnknownSync(Schema.fromJsonString(ComboStepsArraySchema));
const encodeComboStepsJson = Schema.encodeSync(Schema.fromJsonString(ComboStepsArraySchema));

export class LlmRouterStoreError extends Schema.TaggedError<
  LlmRouterStoreError,
  { readonly brand: unique symbol }
>()("LlmRouterStoreError", {
  operation: Schema.String,
  entityId: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message(): string {
    return this.entityId
      ? `LLM router store ${this.operation} failed for ${this.entityId}.`
      : `LLM router store ${this.operation} failed.`;
  }
}

export const isLlmRouterStoreError = Schema.is(LlmRouterStoreError);

export interface StoredAccountRow {
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  readonly authType: "api-key" | "oauth" | "none";
  readonly secretKeyRef: string | null;
  readonly weight: number;
  readonly priority: number;
  readonly enabled: boolean;
  readonly circuitState: LlmRouterCircuitState;
  readonly cooldownUntil: string | null;
  readonly consecutiveFailures: number;
  readonly lastErrorCategory: LlmRouterErrorCategory | null;
  readonly quotaResetAt: string | null;
  readonly ewmaLatencyMs: number;
  readonly ewmaSuccessRate: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface UpsertAccountRowInput {
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  readonly authType: "api-key" | "oauth" | "none";
  readonly secretKeyRef: string | null;
  readonly weight: number;
  readonly priority: number;
  readonly enabled: boolean;
}

export interface UpdateAccountRuntimeStateInput {
  readonly accountId: string;
  readonly circuitState: LlmRouterCircuitState;
  readonly cooldownUntil: string | null;
  readonly consecutiveFailures: number;
  readonly lastErrorCategory: LlmRouterErrorCategory | null;
  readonly quotaResetAt: string | null;
  readonly ewmaLatencyMs: number;
  readonly ewmaSuccessRate: number;
  readonly secretKeyRef?: string | null;
}

export interface CreateVirtualKeyRowInput {
  readonly id: string;
  readonly name: string;
  readonly keyPrefix: string;
  readonly keyHash: string;
  readonly allowedModels: ReadonlyArray<string> | null;
  readonly rpmLimit: number | null;
  readonly tpmLimit: number | null;
  readonly dailyBudgetUsd: number | null;
  readonly monthlyBudgetUsd: number | null;
  readonly expiresAt: string | null;
}

export interface UpdateVirtualKeyRowInput {
  readonly id: string;
  readonly name?: string | undefined;
  readonly allowedModels?: ReadonlyArray<string> | null | undefined;
  readonly rpmLimit?: number | null | undefined;
  readonly tpmLimit?: number | null | undefined;
  readonly dailyBudgetUsd?: number | null | undefined;
  readonly monthlyBudgetUsd?: number | null | undefined;
  readonly enabled?: boolean | undefined;
  readonly expiresAt?: string | null | undefined;
}

export interface StoredVirtualKeyRecord {
  readonly metadata: LlmRouterVirtualKeyMetadata;
  readonly keyHash: string;
}

export interface StoredCacheEntry {
  readonly cacheKey: string;
  readonly requestModel: string;
  readonly responseJson: string;
  readonly byteSize: number;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface StoredTruthBanditRow {
  readonly repoKey: string;
  readonly language: string;
  readonly taskKind: string;
  readonly modelKey: string;
  readonly alpha: number;
  readonly beta: number;
  readonly ewmaScore: number;
  readonly ewmaLatencyMs: number;
  readonly ewmaRetries: number;
  readonly observations: number;
  readonly passes: number;
  readonly failures: number;
  readonly reverts: number;
  readonly updatedAt: string;
}

interface SqlProviderRow {
  readonly id: string;
  readonly name: string;
  readonly protocol: LlmRouterProtocol;
  readonly base_url: string;
  readonly locality: LlmRouterLocality;
  readonly enabled: number;
  readonly default_headers_json: string;
  readonly custom_models_json: string;
  readonly pricing_overrides_json: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface SqlAccountRow {
  readonly id: string;
  readonly provider_id: string;
  readonly label: string;
  readonly auth_type: "api-key" | "oauth" | "none";
  readonly secret_key_ref: string | null;
  readonly weight: number;
  readonly priority: number;
  readonly enabled: number;
  readonly circuit_state: LlmRouterCircuitState;
  readonly cooldown_until: string | null;
  readonly consecutive_failures: number;
  readonly last_error_category: LlmRouterErrorCategory | null;
  readonly quota_reset_at: string | null;
  readonly ewma_latency_ms: number;
  readonly ewma_success_rate: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface SqlComboRow {
  readonly id: string;
  readonly name: string;
  readonly strategy: LlmRouterComboStrategy;
  readonly compression_preset: LlmRouterCompressionPreset;
  readonly fallback_on_json: string;
  readonly steps_json: string;
  readonly enabled: number;
}

interface SqlVirtualKeyRow {
  readonly id: string;
  readonly name: string;
  readonly key_prefix: string;
  readonly key_hash: string;
  readonly allowed_models_json: string | null;
  readonly rpm_limit: number | null;
  readonly tpm_limit: number | null;
  readonly daily_budget_usd: number | null;
  readonly monthly_budget_usd: number | null;
  readonly enabled: number;
  readonly expires_at: string | null;
  readonly revoked_at: string | null;
  readonly last_used_at: string | null;
  readonly created_at: string;
  readonly spent_today_usd: number | null;
  readonly spent_month_usd: number | null;
}

interface SqlRequestLogRow {
  readonly id: string;
  readonly created_at: string;
  readonly request_model: string;
  readonly resolved_model: string | null;
  readonly provider_id: string | null;
  readonly account_id: string | null;
  readonly combo_id: string | null;
  readonly virtual_key_id: string | null;
  readonly protocol: LlmRouterProtocol | null;
  readonly status: LlmRouterRequestLogStatus;
  readonly http_status: number | null;
  readonly error_category: LlmRouterErrorCategory | null;
  readonly latency_ms: number;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cached_tokens: number;
  readonly tokens_saved_by_compression: number;
  readonly estimated_cost_usd: number;
  readonly cache_hit: number;
  readonly fallback_attempts: number;
  readonly secrets_redacted_count: number;
  readonly prompt_injection_flagged: number;
}

interface SqlTruthBanditRow {
  readonly repo_key: string;
  readonly language: string;
  readonly task_kind: string;
  readonly model_key: string;
  readonly alpha: number;
  readonly beta: number;
  readonly ewma_score: number;
  readonly ewma_latency_ms: number;
  readonly ewma_retries: number;
  readonly observations: number;
  readonly passes: number;
  readonly failures: number;
  readonly reverts: number;
  readonly updated_at: string;
}

function mapProviderRow(row: SqlProviderRow): LlmRouterProviderConfig {
  return {
    id: row.id,
    name: row.name,
    protocol: row.protocol,
    baseUrl: row.base_url,
    locality: row.locality,
    enabled: row.enabled === 1,
    defaultHeaders: decodeHeadersJson(row.default_headers_json),
    customModels: decodeStringArrayJson(row.custom_models_json),
    pricingOverrides: decodePricingOverridesJson(row.pricing_overrides_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAccountRow(row: SqlAccountRow): StoredAccountRow {
  return {
    id: row.id,
    providerId: row.provider_id,
    label: row.label,
    authType: row.auth_type,
    secretKeyRef: row.secret_key_ref,
    weight: row.weight,
    priority: row.priority,
    enabled: row.enabled === 1,
    circuitState: row.circuit_state,
    cooldownUntil: row.cooldown_until,
    consecutiveFailures: row.consecutive_failures,
    lastErrorCategory: row.last_error_category,
    quotaResetAt: row.quota_reset_at,
    ewmaLatencyMs: row.ewma_latency_ms,
    ewmaSuccessRate: row.ewma_success_rate,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toAccountMetadata(
  row: StoredAccountRow,
  hasCredential: boolean,
): LlmRouterAccountMetadata {
  return {
    id: row.id,
    providerId: row.providerId,
    label: row.label,
    authType: row.authType,
    weight: row.weight,
    priority: row.priority,
    enabled: row.enabled,
    circuitState: row.circuitState,
    cooldownUntil: row.cooldownUntil,
    consecutiveFailures: row.consecutiveFailures,
    lastErrorCategory: row.lastErrorCategory,
    quotaResetAt: row.quotaResetAt,
    ewmaLatencyMs: row.ewmaLatencyMs,
    ewmaSuccessRate: row.ewmaSuccessRate,
    hasCredential,
  };
}

function mapComboRow(row: SqlComboRow): LlmRouterCombo {
  return {
    id: row.id,
    name: row.name,
    strategy: row.strategy,
    compressionPreset: row.compression_preset,
    fallbackOn: decodeFallbackTriggersJson(row.fallback_on_json),
    steps: decodeComboStepsJson(row.steps_json),
    enabled: row.enabled === 1,
  };
}

function mapVirtualKeyRow(row: SqlVirtualKeyRow): StoredVirtualKeyRecord {
  return {
    keyHash: row.key_hash,
    metadata: {
      id: row.id,
      name: row.name,
      keyPrefix: row.key_prefix,
      allowedModels:
        row.allowed_models_json === null ? null : decodeStringArrayJson(row.allowed_models_json),
      rpmLimit: row.rpm_limit,
      tpmLimit: row.tpm_limit,
      dailyBudgetUsd: row.daily_budget_usd,
      monthlyBudgetUsd: row.monthly_budget_usd,
      spentTodayUsd: row.spent_today_usd ?? 0,
      spentMonthUsd: row.spent_month_usd ?? 0,
      enabled: row.enabled === 1,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      lastUsedAt: row.last_used_at,
      createdAt: row.created_at,
    },
  };
}

function mapRequestLogRow(row: SqlRequestLogRow): LlmRouterRequestLogEntry {
  return {
    id: row.id,
    timestamp: row.created_at,
    requestModel: row.request_model,
    resolvedModel: row.resolved_model,
    providerId: row.provider_id,
    accountId: row.account_id,
    comboId: row.combo_id,
    virtualKeyId: row.virtual_key_id,
    protocol: row.protocol,
    status: row.status,
    httpStatus: row.http_status,
    errorCategory: row.error_category,
    latencyMs: row.latency_ms,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    cachedTokens: row.cached_tokens,
    tokensSavedByCompression: row.tokens_saved_by_compression,
    estimatedCostUsd: row.estimated_cost_usd,
    cacheHit: row.cache_hit === 1,
    fallbackAttempts: row.fallback_attempts,
    secretsRedactedCount: row.secrets_redacted_count,
    promptInjectionFlagged: row.prompt_injection_flagged === 1,
  };
}

function mapTruthBanditRow(row: SqlTruthBanditRow): StoredTruthBanditRow {
  return {
    repoKey: row.repo_key,
    language: row.language,
    taskKind: row.task_kind,
    modelKey: row.model_key,
    alpha: row.alpha,
    beta: row.beta,
    ewmaScore: row.ewma_score,
    ewmaLatencyMs: row.ewma_latency_ms,
    ewmaRetries: row.ewma_retries,
    observations: row.observations,
    passes: row.passes,
    failures: row.failures,
    reverts: row.reverts,
    updatedAt: row.updated_at,
  };
}

export function toTruthBanditContractStats(row: StoredTruthBanditRow): LlmRouterTruthBanditStats {
  return {
    repoKey: row.repoKey,
    language: row.language,
    taskKind: row.taskKind,
    providerModelKey: row.modelKey,
    alpha: row.alpha,
    beta: row.beta,
    ewmaScore: row.ewmaScore,
    totalObservations: row.observations,
    successCount: row.passes,
    failureCount: row.failures,
    lastUpdatedAt: row.updatedAt,
  };
}

function computeBudgetWindowIso(nowMs: number): {
  readonly todayStartIso: string;
  readonly monthStartIso: string;
} {
  const dt = DateTime.makeUnsafe(nowMs);
  return {
    todayStartIso: DateTime.formatIso(DateTime.startOf(dt, "day")),
    monthStartIso: DateTime.formatIso(DateTime.startOf(dt, "month")),
  };
}

const LOG_BATCH_SIZE = 32;
const LOG_FLUSH_INTERVAL = Duration.millis(100);

export class LlmRouterStore extends Context.Service<
  LlmRouterStore,
  {
    readonly getSettings: Effect.Effect<PersistedRouterSettings, LlmRouterStoreError>;
    readonly updateSettings: (
      patch: Partial<PersistedRouterSettings>,
    ) => Effect.Effect<PersistedRouterSettings, LlmRouterStoreError>;
    readonly listProviders: Effect.Effect<
      ReadonlyArray<LlmRouterProviderConfig>,
      LlmRouterStoreError
    >;
    readonly getProvider: (
      providerId: string,
    ) => Effect.Effect<LlmRouterProviderConfig | null, LlmRouterStoreError>;
    readonly upsertProvider: (
      input: Omit<LlmRouterProviderConfig, "createdAt" | "updatedAt">,
    ) => Effect.Effect<LlmRouterProviderConfig, LlmRouterStoreError>;
    readonly deleteProvider: (providerId: string) => Effect.Effect<boolean, LlmRouterStoreError>;
    readonly listAccounts: Effect.Effect<ReadonlyArray<StoredAccountRow>, LlmRouterStoreError>;
    readonly getAccount: (
      accountId: string,
    ) => Effect.Effect<StoredAccountRow | null, LlmRouterStoreError>;
    readonly upsertAccount: (
      input: UpsertAccountRowInput,
    ) => Effect.Effect<StoredAccountRow, LlmRouterStoreError>;
    readonly updateAccountRuntimeState: (
      input: UpdateAccountRuntimeStateInput,
    ) => Effect.Effect<StoredAccountRow | null, LlmRouterStoreError>;
    readonly deleteAccount: (accountId: string) => Effect.Effect<boolean, LlmRouterStoreError>;
    readonly listCombos: Effect.Effect<ReadonlyArray<LlmRouterCombo>, LlmRouterStoreError>;
    readonly getCombo: (
      comboId: string,
    ) => Effect.Effect<LlmRouterCombo | null, LlmRouterStoreError>;
    readonly upsertCombo: (
      combo: LlmRouterCombo,
    ) => Effect.Effect<LlmRouterCombo, LlmRouterStoreError>;
    readonly deleteCombo: (comboId: string) => Effect.Effect<boolean, LlmRouterStoreError>;
    readonly listVirtualKeys: Effect.Effect<
      ReadonlyArray<LlmRouterVirtualKeyMetadata>,
      LlmRouterStoreError
    >;
    readonly getVirtualKey: (
      id: string,
    ) => Effect.Effect<StoredVirtualKeyRecord | null, LlmRouterStoreError>;
    readonly getVirtualKeyByHash: (
      keyHash: string,
    ) => Effect.Effect<StoredVirtualKeyRecord | null, LlmRouterStoreError>;
    readonly createVirtualKey: (
      input: CreateVirtualKeyRowInput,
    ) => Effect.Effect<LlmRouterVirtualKeyMetadata, LlmRouterStoreError>;
    readonly updateVirtualKey: (
      input: UpdateVirtualKeyRowInput,
    ) => Effect.Effect<LlmRouterVirtualKeyMetadata | null, LlmRouterStoreError>;
    readonly revokeVirtualKey: (
      id: string,
    ) => Effect.Effect<LlmRouterVirtualKeyMetadata | null, LlmRouterStoreError>;
    readonly touchVirtualKeyLastUsed: (id: string) => Effect.Effect<void, LlmRouterStoreError>;
    readonly getVirtualKeySpend: (
      virtualKeyId: string,
    ) => Effect.Effect<
      { readonly spentTodayUsd: number; readonly spentMonthUsd: number },
      LlmRouterStoreError
    >;
    readonly enqueueLog: (entry: LlmRouterRequestLogEntry) => Effect.Effect<void>;
    readonly flushLogs: Effect.Effect<number, LlmRouterStoreError>;
    readonly listLogs: (input?: {
      readonly limit?: number | undefined;
      readonly providerId?: string | undefined;
      readonly status?: LlmRouterRequestLogStatus | undefined;
      readonly since?: string | undefined;
    }) => Effect.Effect<ReadonlyArray<LlmRouterRequestLogEntry>, LlmRouterStoreError>;
    readonly pruneLogs: (olderThanIso: string) => Effect.Effect<number, LlmRouterStoreError>;
    readonly getMetricsSummary: (input: {
      readonly windowStartIso: string;
      readonly windowEndIso: string;
    }) => Effect.Effect<LlmRouterMetricsSummary, LlmRouterStoreError>;
    readonly getCachedResponse: (
      cacheKey: string,
      nowIso: string,
    ) => Effect.Effect<StoredCacheEntry | null, LlmRouterStoreError>;
    readonly putCachedResponse: (input: {
      readonly cacheKey: string;
      readonly requestModel: string;
      readonly responseJson: string;
      readonly byteSize: number;
      readonly createdAt: string;
      readonly expiresAt: string;
      readonly maxEntries: number;
      readonly maxBytes: number;
    }) => Effect.Effect<void, LlmRouterStoreError>;
    readonly pruneExpiredCache: (nowIso: string) => Effect.Effect<number, LlmRouterStoreError>;
    readonly clearCache: Effect.Effect<number, LlmRouterStoreError>;
    readonly listTruthBanditRows: Effect.Effect<
      ReadonlyArray<StoredTruthBanditRow>,
      LlmRouterStoreError
    >;
    readonly upsertTruthBanditRow: (
      row: Omit<StoredTruthBanditRow, "updatedAt">,
    ) => Effect.Effect<StoredTruthBanditRow, LlmRouterStoreError>;
  }
>()("thesubject/llmRouter/LlmRouterStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const writeMutex = yield* Semaphore.make(1);
  const pendingLogs: LlmRouterRequestLogEntry[] = [];
  const logWakeup = yield* Queue.sliding<void>(1);

  const nowIso = Effect.map(Clock.currentTimeMillis, (ms) =>
    DateTime.formatIso(DateTime.makeUnsafe(ms)),
  );

  const mapSqlError =
    (operation: string, entityId?: string) =>
    (cause: unknown): LlmRouterStoreError =>
      new LlmRouterStoreError({
        operation,
        ...(entityId !== undefined ? { entityId } : {}),
        cause,
      });

  const insertLogBatch = Effect.fn("LlmRouterStore.insertLogBatch")(function* (
    entries: ReadonlyArray<LlmRouterRequestLogEntry>,
  ) {
    if (entries.length === 0) return 0;
    yield* sql
      .withTransaction(
        Effect.forEach(
          entries,
          (entry) =>
            sql`
              INSERT INTO llm_router_request_logs (
                id,
                created_at,
                request_model,
                resolved_model,
                provider_id,
                account_id,
                combo_id,
                virtual_key_id,
                protocol,
                status,
                http_status,
                error_category,
                latency_ms,
                input_tokens,
                output_tokens,
                cached_tokens,
                tokens_saved_by_compression,
                estimated_cost_usd,
                cache_hit,
                fallback_attempts,
                secrets_redacted_count,
                prompt_injection_flagged
              ) VALUES (
                ${entry.id},
                ${entry.timestamp},
                ${entry.requestModel},
                ${entry.resolvedModel},
                ${entry.providerId},
                ${entry.accountId},
                ${entry.comboId},
                ${entry.virtualKeyId},
                ${entry.protocol},
                ${entry.status},
                ${entry.httpStatus},
                ${entry.errorCategory},
                ${entry.latencyMs},
                ${entry.inputTokens},
                ${entry.outputTokens},
                ${entry.cachedTokens},
                ${entry.tokensSavedByCompression},
                ${entry.estimatedCostUsd},
                ${entry.cacheHit ? 1 : 0},
                ${entry.fallbackAttempts},
                ${entry.secretsRedactedCount},
                ${entry.promptInjectionFlagged ? 1 : 0}
              )
            `,
          { discard: true },
        ),
      )
      .pipe(Effect.mapError(mapSqlError("flush_logs")));
    return entries.length;
  });

  const flushLogs: LlmRouterStore["Service"]["flushLogs"] = writeMutex
    .withPermit(
      Effect.gen(function* () {
        if (pendingLogs.length === 0) return 0;
        const batch = pendingLogs.splice(0, pendingLogs.length);
        return yield* insertLogBatch(batch);
      }),
    )
    .pipe(Effect.withSpan("LlmRouterStore.flushLogs"));

  // Batch log inserts asynchronously so high-frequency gateway requests do not stall on SQLite fsyncs.
  yield* Effect.forever(
    Effect.gen(function* () {
      yield* Queue.take(logWakeup).pipe(Effect.timeoutOption(LOG_FLUSH_INTERVAL));
      if (pendingLogs.length === 0) return;
      if (pendingLogs.length < LOG_BATCH_SIZE) {
        yield* Effect.sleep(LOG_FLUSH_INTERVAL);
      }
      yield* writeMutex.withPermit(
        Effect.gen(function* () {
          while (pendingLogs.length > 0) {
            const batch = pendingLogs.splice(0, LOG_BATCH_SIZE);
            yield* insertLogBatch(batch);
          }
        }),
      );
    }).pipe(Effect.ignoreCause),
  ).pipe(Effect.forkScoped);

  yield* Effect.addFinalizer(() => flushLogs.pipe(Effect.ignore));

  const enqueueLog: LlmRouterStore["Service"]["enqueueLog"] = (entry) =>
    Effect.sync(() => {
      pendingLogs.push(entry);
    }).pipe(Effect.andThen(Queue.offer(logWakeup, undefined).pipe(Effect.asVoid)));

  const getSettings: LlmRouterStore["Service"]["getSettings"] = Effect.gen(function* () {
    const rows = yield* sql<{ readonly config_json: string }>`
      SELECT config_json FROM llm_router_settings WHERE id = 1
    `.pipe(Effect.mapError(mapSqlError("get_settings")));
    const row = rows[0];
    if (!row) {
      return DEFAULT_LLM_ROUTER_SETTINGS;
    }
    return yield* decodePersistedSettings(row.config_json).pipe(
      Effect.mapError(mapSqlError("decode_settings")),
    );
  }).pipe(Effect.withSpan("LlmRouterStore.getSettings"));

  const updateSettings: LlmRouterStore["Service"]["updateSettings"] = Effect.fn(
    "LlmRouterStore.updateSettings",
  )(function* (patch) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const current = yield* getSettings;
        const next: PersistedRouterSettings = {
          autoPolicy: patch.autoPolicy ?? current.autoPolicy,
          guardrails: patch.guardrails ?? current.guardrails,
          cache: patch.cache ?? current.cache,
          compression: patch.compression ?? current.compression,
          gatewayPort: patch.gatewayPort !== undefined ? patch.gatewayPort : current.gatewayPort,
          gatewayEnabled: patch.gatewayEnabled ?? current.gatewayEnabled,
        };
        const json = yield* encodePersistedSettings(next).pipe(
          Effect.mapError(mapSqlError("encode_settings")),
        );
        const ts = yield* nowIso;
        yield* sql`
          INSERT INTO llm_router_settings (id, config_json, updated_at)
          VALUES (1, ${json}, ${ts})
          ON CONFLICT (id) DO UPDATE SET
            config_json = excluded.config_json,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError(mapSqlError("update_settings")));
        return next;
      }),
    );
  });

  const listProviders: LlmRouterStore["Service"]["listProviders"] = Effect.gen(function* () {
    const rows = yield* sql<SqlProviderRow>`
      SELECT
        id,
        name,
        protocol,
        base_url,
        locality,
        enabled,
        default_headers_json,
        custom_models_json,
        pricing_overrides_json,
        created_at,
        updated_at
      FROM llm_router_providers
      ORDER BY created_at ASC, id ASC
    `.pipe(Effect.mapError(mapSqlError("list_providers")));
    return rows.map(mapProviderRow);
  }).pipe(Effect.withSpan("LlmRouterStore.listProviders"));

  const getProvider: LlmRouterStore["Service"]["getProvider"] = Effect.fn(
    "LlmRouterStore.getProvider",
  )(function* (providerId) {
    const rows = yield* sql<SqlProviderRow>`
      SELECT
        id,
        name,
        protocol,
        base_url,
        locality,
        enabled,
        default_headers_json,
        custom_models_json,
        pricing_overrides_json,
        created_at,
        updated_at
      FROM llm_router_providers
      WHERE id = ${providerId}
      LIMIT 1
    `.pipe(Effect.mapError(mapSqlError("get_provider", providerId)));
    return rows[0] ? mapProviderRow(rows[0]) : null;
  });

  const upsertProvider: LlmRouterStore["Service"]["upsertProvider"] = Effect.fn(
    "LlmRouterStore.upsertProvider",
  )(function* (input) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const ts = yield* nowIso;
        const headersJson = encodeHeadersJson(input.defaultHeaders);
        const modelsJson = encodeStringArrayJson(input.customModels);
        const pricingJson = encodePricingOverridesJson(input.pricingOverrides);
        yield* sql`
          INSERT INTO llm_router_providers (
            id,
            name,
            protocol,
            base_url,
            locality,
            enabled,
            default_headers_json,
            custom_models_json,
            pricing_overrides_json,
            created_at,
            updated_at
          ) VALUES (
            ${input.id},
            ${input.name},
            ${input.protocol},
            ${input.baseUrl},
            ${input.locality},
            ${input.enabled ? 1 : 0},
            ${headersJson},
            ${modelsJson},
            ${pricingJson},
            ${ts},
            ${ts}
          )
          ON CONFLICT (id) DO UPDATE SET
            name = excluded.name,
            protocol = excluded.protocol,
            base_url = excluded.base_url,
            locality = excluded.locality,
            enabled = excluded.enabled,
            default_headers_json = excluded.default_headers_json,
            custom_models_json = excluded.custom_models_json,
            pricing_overrides_json = excluded.pricing_overrides_json,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError(mapSqlError("upsert_provider", input.id)));
        const saved = yield* getProvider(input.id);
        if (!saved) {
          return yield* new LlmRouterStoreError({
            operation: "upsert_provider",
            entityId: input.id,
          });
        }
        return saved;
      }),
    );
  });

  const deleteProvider: LlmRouterStore["Service"]["deleteProvider"] = Effect.fn(
    "LlmRouterStore.deleteProvider",
  )(function* (providerId) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const existing = yield* getProvider(providerId);
        if (!existing) return false;
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`DELETE FROM llm_router_accounts WHERE provider_id = ${providerId}`;
              yield* sql`DELETE FROM llm_router_providers WHERE id = ${providerId}`;
            }),
          )
          .pipe(Effect.mapError(mapSqlError("delete_provider", providerId)));
        return true;
      }),
    );
  });

  const listAccounts: LlmRouterStore["Service"]["listAccounts"] = Effect.gen(function* () {
    const rows = yield* sql<SqlAccountRow>`
      SELECT
        id,
        provider_id,
        label,
        auth_type,
        secret_key_ref,
        weight,
        priority,
        enabled,
        circuit_state,
        cooldown_until,
        consecutive_failures,
        last_error_category,
        quota_reset_at,
        ewma_latency_ms,
        ewma_success_rate,
        created_at,
        updated_at
      FROM llm_router_accounts
      ORDER BY priority ASC, created_at ASC, id ASC
    `.pipe(Effect.mapError(mapSqlError("list_accounts")));
    return rows.map(mapAccountRow);
  }).pipe(Effect.withSpan("LlmRouterStore.listAccounts"));

  const getAccount: LlmRouterStore["Service"]["getAccount"] = Effect.fn(
    "LlmRouterStore.getAccount",
  )(function* (accountId) {
    const rows = yield* sql<SqlAccountRow>`
      SELECT
        id,
        provider_id,
        label,
        auth_type,
        secret_key_ref,
        weight,
        priority,
        enabled,
        circuit_state,
        cooldown_until,
        consecutive_failures,
        last_error_category,
        quota_reset_at,
        ewma_latency_ms,
        ewma_success_rate,
        created_at,
        updated_at
      FROM llm_router_accounts
      WHERE id = ${accountId}
      LIMIT 1
    `.pipe(Effect.mapError(mapSqlError("get_account", accountId)));
    return rows[0] ? mapAccountRow(rows[0]) : null;
  });

  const upsertAccount: LlmRouterStore["Service"]["upsertAccount"] = Effect.fn(
    "LlmRouterStore.upsertAccount",
  )(function* (input) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const ts = yield* nowIso;
        yield* sql`
          INSERT INTO llm_router_accounts (
            id,
            provider_id,
            label,
            auth_type,
            secret_key_ref,
            weight,
            priority,
            enabled,
            created_at,
            updated_at
          ) VALUES (
            ${input.id},
            ${input.providerId},
            ${input.label},
            ${input.authType},
            ${input.secretKeyRef},
            ${input.weight},
            ${input.priority},
            ${input.enabled ? 1 : 0},
            ${ts},
            ${ts}
          )
          ON CONFLICT (id) DO UPDATE SET
            provider_id = excluded.provider_id,
            label = excluded.label,
            auth_type = excluded.auth_type,
            secret_key_ref = excluded.secret_key_ref,
            weight = excluded.weight,
            priority = excluded.priority,
            enabled = excluded.enabled,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError(mapSqlError("upsert_account", input.id)));
        const saved = yield* getAccount(input.id);
        if (!saved) {
          return yield* new LlmRouterStoreError({
            operation: "upsert_account",
            entityId: input.id,
          });
        }
        return saved;
      }),
    );
  });

  const updateAccountRuntimeState: LlmRouterStore["Service"]["updateAccountRuntimeState"] =
    Effect.fn("LlmRouterStore.updateAccountRuntimeState")(function* (input) {
      return yield* writeMutex.withPermit(
        Effect.gen(function* () {
          const ts = yield* nowIso;
          if (input.secretKeyRef !== undefined) {
            yield* sql`
              UPDATE llm_router_accounts
              SET
                circuit_state = ${input.circuitState},
                cooldown_until = ${input.cooldownUntil},
                consecutive_failures = ${input.consecutiveFailures},
                last_error_category = ${input.lastErrorCategory},
                quota_reset_at = ${input.quotaResetAt},
                ewma_latency_ms = ${input.ewmaLatencyMs},
                ewma_success_rate = ${input.ewmaSuccessRate},
                secret_key_ref = ${input.secretKeyRef},
                updated_at = ${ts}
              WHERE id = ${input.accountId}
            `.pipe(Effect.mapError(mapSqlError("update_account_runtime_state", input.accountId)));
          } else {
            yield* sql`
              UPDATE llm_router_accounts
              SET
                circuit_state = ${input.circuitState},
                cooldown_until = ${input.cooldownUntil},
                consecutive_failures = ${input.consecutiveFailures},
                last_error_category = ${input.lastErrorCategory},
                quota_reset_at = ${input.quotaResetAt},
                ewma_latency_ms = ${input.ewmaLatencyMs},
                ewma_success_rate = ${input.ewmaSuccessRate},
                updated_at = ${ts}
              WHERE id = ${input.accountId}
            `.pipe(Effect.mapError(mapSqlError("update_account_runtime_state", input.accountId)));
          }
          return yield* getAccount(input.accountId);
        }),
      );
    });

  const deleteAccount: LlmRouterStore["Service"]["deleteAccount"] = Effect.fn(
    "LlmRouterStore.deleteAccount",
  )(function* (accountId) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const existing = yield* getAccount(accountId);
        if (!existing) return false;
        yield* sql`DELETE FROM llm_router_accounts WHERE id = ${accountId}`.pipe(
          Effect.mapError(mapSqlError("delete_account", accountId)),
        );
        return true;
      }),
    );
  });

  const listCombos: LlmRouterStore["Service"]["listCombos"] = Effect.gen(function* () {
    const rows = yield* sql<SqlComboRow>`
      SELECT id, name, strategy, compression_preset, fallback_on_json, steps_json, enabled
      FROM llm_router_combos
      ORDER BY created_at ASC, id ASC
    `.pipe(Effect.mapError(mapSqlError("list_combos")));
    return rows.map(mapComboRow);
  }).pipe(Effect.withSpan("LlmRouterStore.listCombos"));

  const getCombo: LlmRouterStore["Service"]["getCombo"] = Effect.fn("LlmRouterStore.getCombo")(
    function* (comboId) {
      const rows = yield* sql<SqlComboRow>`
        SELECT id, name, strategy, compression_preset, fallback_on_json, steps_json, enabled
        FROM llm_router_combos
        WHERE id = ${comboId}
        LIMIT 1
      `.pipe(Effect.mapError(mapSqlError("get_combo", comboId)));
      return rows[0] ? mapComboRow(rows[0]) : null;
    },
  );

  const upsertCombo: LlmRouterStore["Service"]["upsertCombo"] = Effect.fn(
    "LlmRouterStore.upsertCombo",
  )(function* (combo) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const ts = yield* nowIso;
        const fallbackJson = encodeFallbackTriggersJson(combo.fallbackOn);
        const stepsJson = encodeComboStepsJson(combo.steps);
        yield* sql`
          INSERT INTO llm_router_combos (
            id,
            name,
            strategy,
            compression_preset,
            fallback_on_json,
            steps_json,
            enabled,
            created_at,
            updated_at
          ) VALUES (
            ${combo.id},
            ${combo.name},
            ${combo.strategy},
            ${combo.compressionPreset},
            ${fallbackJson},
            ${stepsJson},
            ${combo.enabled ? 1 : 0},
            ${ts},
            ${ts}
          )
          ON CONFLICT (id) DO UPDATE SET
            name = excluded.name,
            strategy = excluded.strategy,
            compression_preset = excluded.compression_preset,
            fallback_on_json = excluded.fallback_on_json,
            steps_json = excluded.steps_json,
            enabled = excluded.enabled,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError(mapSqlError("upsert_combo", combo.id)));
        const saved = yield* getCombo(combo.id);
        if (!saved) {
          return yield* new LlmRouterStoreError({
            operation: "upsert_combo",
            entityId: combo.id,
          });
        }
        return saved;
      }),
    );
  });

  const deleteCombo: LlmRouterStore["Service"]["deleteCombo"] = Effect.fn(
    "LlmRouterStore.deleteCombo",
  )(function* (comboId) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const existing = yield* getCombo(comboId);
        if (!existing) return false;
        yield* sql`DELETE FROM llm_router_combos WHERE id = ${comboId}`.pipe(
          Effect.mapError(mapSqlError("delete_combo", comboId)),
        );
        return true;
      }),
    );
  });

  const listVirtualKeys: LlmRouterStore["Service"]["listVirtualKeys"] = Effect.gen(function* () {
    const nowMs = yield* Clock.currentTimeMillis;
    const { todayStartIso, monthStartIso } = computeBudgetWindowIso(nowMs);
    const rows = yield* sql<SqlVirtualKeyRow>`
      SELECT
        k.id,
        k.name,
        k.key_prefix,
        k.key_hash,
        k.allowed_models_json,
        k.rpm_limit,
        k.tpm_limit,
        k.daily_budget_usd,
        k.monthly_budget_usd,
        k.enabled,
        k.expires_at,
        k.revoked_at,
        k.last_used_at,
        k.created_at,
        COALESCE((
          SELECT SUM(l.estimated_cost_usd)
          FROM llm_router_request_logs l
          WHERE l.virtual_key_id = k.id AND l.created_at >= ${todayStartIso}
        ), 0) AS spent_today_usd,
        COALESCE((
          SELECT SUM(l.estimated_cost_usd)
          FROM llm_router_request_logs l
          WHERE l.virtual_key_id = k.id AND l.created_at >= ${monthStartIso}
        ), 0) AS spent_month_usd
      FROM llm_router_virtual_keys k
      ORDER BY k.created_at DESC, k.id ASC
    `.pipe(Effect.mapError(mapSqlError("list_virtual_keys")));
    return rows.map((row) => mapVirtualKeyRow(row).metadata);
  }).pipe(Effect.withSpan("LlmRouterStore.listVirtualKeys"));

  const getVirtualKey: LlmRouterStore["Service"]["getVirtualKey"] = Effect.fn(
    "LlmRouterStore.getVirtualKey",
  )(function* (id) {
    const nowMs = yield* Clock.currentTimeMillis;
    const { todayStartIso, monthStartIso } = computeBudgetWindowIso(nowMs);
    const rows = yield* sql<SqlVirtualKeyRow>`
      SELECT
        k.id,
        k.name,
        k.key_prefix,
        k.key_hash,
        k.allowed_models_json,
        k.rpm_limit,
        k.tpm_limit,
        k.daily_budget_usd,
        k.monthly_budget_usd,
        k.enabled,
        k.expires_at,
        k.revoked_at,
        k.last_used_at,
        k.created_at,
        COALESCE((
          SELECT SUM(l.estimated_cost_usd)
          FROM llm_router_request_logs l
          WHERE l.virtual_key_id = k.id AND l.created_at >= ${todayStartIso}
        ), 0) AS spent_today_usd,
        COALESCE((
          SELECT SUM(l.estimated_cost_usd)
          FROM llm_router_request_logs l
          WHERE l.virtual_key_id = k.id AND l.created_at >= ${monthStartIso}
        ), 0) AS spent_month_usd
      FROM llm_router_virtual_keys k
      WHERE k.id = ${id}
      LIMIT 1
    `.pipe(Effect.mapError(mapSqlError("get_virtual_key", id)));
    return rows[0] ? mapVirtualKeyRow(rows[0]) : null;
  });

  const getVirtualKeyByHash: LlmRouterStore["Service"]["getVirtualKeyByHash"] = Effect.fn(
    "LlmRouterStore.getVirtualKeyByHash",
  )(function* (keyHash) {
    const nowMs = yield* Clock.currentTimeMillis;
    const { todayStartIso, monthStartIso } = computeBudgetWindowIso(nowMs);
    const rows = yield* sql<SqlVirtualKeyRow>`
      SELECT
        k.id,
        k.name,
        k.key_prefix,
        k.key_hash,
        k.allowed_models_json,
        k.rpm_limit,
        k.tpm_limit,
        k.daily_budget_usd,
        k.monthly_budget_usd,
        k.enabled,
        k.expires_at,
        k.revoked_at,
        k.last_used_at,
        k.created_at,
        COALESCE((
          SELECT SUM(l.estimated_cost_usd)
          FROM llm_router_request_logs l
          WHERE l.virtual_key_id = k.id AND l.created_at >= ${todayStartIso}
        ), 0) AS spent_today_usd,
        COALESCE((
          SELECT SUM(l.estimated_cost_usd)
          FROM llm_router_request_logs l
          WHERE l.virtual_key_id = k.id AND l.created_at >= ${monthStartIso}
        ), 0) AS spent_month_usd
      FROM llm_router_virtual_keys k
      WHERE k.key_hash = ${keyHash}
      LIMIT 1
    `.pipe(Effect.mapError(mapSqlError("get_virtual_key_by_hash")));
    return rows[0] ? mapVirtualKeyRow(rows[0]) : null;
  });

  const createVirtualKey: LlmRouterStore["Service"]["createVirtualKey"] = Effect.fn(
    "LlmRouterStore.createVirtualKey",
  )(function* (input) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const ts = yield* nowIso;
        const allowedJson =
          input.allowedModels === null ? null : encodeStringArrayJson(input.allowedModels);
        yield* sql`
          INSERT INTO llm_router_virtual_keys (
            id,
            name,
            key_prefix,
            key_hash,
            allowed_models_json,
            rpm_limit,
            tpm_limit,
            daily_budget_usd,
            monthly_budget_usd,
            enabled,
            expires_at,
            revoked_at,
            last_used_at,
            created_at,
            updated_at
          ) VALUES (
            ${input.id},
            ${input.name},
            ${input.keyPrefix},
            ${input.keyHash},
            ${allowedJson},
            ${input.rpmLimit},
            ${input.tpmLimit},
            ${input.dailyBudgetUsd},
            ${input.monthlyBudgetUsd},
            1,
            ${input.expiresAt},
            NULL,
            NULL,
            ${ts},
            ${ts}
          )
        `.pipe(Effect.mapError(mapSqlError("create_virtual_key", input.id)));
        const created = yield* getVirtualKey(input.id);
        if (!created) {
          return yield* new LlmRouterStoreError({
            operation: "create_virtual_key",
            entityId: input.id,
          });
        }
        return created.metadata;
      }),
    );
  });

  const updateVirtualKey: LlmRouterStore["Service"]["updateVirtualKey"] = Effect.fn(
    "LlmRouterStore.updateVirtualKey",
  )(function* (input) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const existing = yield* getVirtualKey(input.id);
        if (!existing) return null;
        const meta = existing.metadata;
        const ts = yield* nowIso;
        const nextAllowedModels =
          input.allowedModels !== undefined ? input.allowedModels : meta.allowedModels;
        const allowedJson =
          nextAllowedModels === null ? null : encodeStringArrayJson(nextAllowedModels);
        yield* sql`
          UPDATE llm_router_virtual_keys
          SET
            name = ${input.name ?? meta.name},
            allowed_models_json = ${allowedJson},
            rpm_limit = ${input.rpmLimit !== undefined ? input.rpmLimit : meta.rpmLimit},
            tpm_limit = ${input.tpmLimit !== undefined ? input.tpmLimit : meta.tpmLimit},
            daily_budget_usd = ${input.dailyBudgetUsd !== undefined ? input.dailyBudgetUsd : meta.dailyBudgetUsd},
            monthly_budget_usd = ${input.monthlyBudgetUsd !== undefined ? input.monthlyBudgetUsd : meta.monthlyBudgetUsd},
            enabled = ${(input.enabled ?? meta.enabled) ? 1 : 0},
            expires_at = ${input.expiresAt !== undefined ? input.expiresAt : meta.expiresAt},
            updated_at = ${ts}
          WHERE id = ${input.id}
        `.pipe(Effect.mapError(mapSqlError("update_virtual_key", input.id)));
        const updated = yield* getVirtualKey(input.id);
        return updated ? updated.metadata : null;
      }),
    );
  });

  const revokeVirtualKey: LlmRouterStore["Service"]["revokeVirtualKey"] = Effect.fn(
    "LlmRouterStore.revokeVirtualKey",
  )(function* (id) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const existing = yield* getVirtualKey(id);
        if (!existing) return null;
        const ts = yield* nowIso;
        yield* sql`
          UPDATE llm_router_virtual_keys
          SET enabled = 0, revoked_at = COALESCE(revoked_at, ${ts}), updated_at = ${ts}
          WHERE id = ${id}
        `.pipe(Effect.mapError(mapSqlError("revoke_virtual_key", id)));
        const updated = yield* getVirtualKey(id);
        return updated ? updated.metadata : null;
      }),
    );
  });

  const touchVirtualKeyLastUsed: LlmRouterStore["Service"]["touchVirtualKeyLastUsed"] = Effect.fn(
    "LlmRouterStore.touchVirtualKeyLastUsed",
  )(function* (id) {
    const ts = yield* nowIso;
    yield* sql`
      UPDATE llm_router_virtual_keys SET last_used_at = ${ts} WHERE id = ${id}
    `.pipe(Effect.mapError(mapSqlError("touch_virtual_key", id)));
  });

  const getVirtualKeySpend: LlmRouterStore["Service"]["getVirtualKeySpend"] = Effect.fn(
    "LlmRouterStore.getVirtualKeySpend",
  )(function* (virtualKeyId) {
    const nowMs = yield* Clock.currentTimeMillis;
    const { todayStartIso, monthStartIso } = computeBudgetWindowIso(nowMs);
    const rows = yield* sql<{
      readonly spent_today_usd: number | null;
      readonly spent_month_usd: number | null;
    }>`
      SELECT
        COALESCE(SUM(CASE WHEN created_at >= ${todayStartIso} THEN estimated_cost_usd ELSE 0 END), 0) AS spent_today_usd,
        COALESCE(SUM(estimated_cost_usd), 0) AS spent_month_usd
      FROM llm_router_request_logs
      WHERE virtual_key_id = ${virtualKeyId} AND created_at >= ${monthStartIso}
    `.pipe(Effect.mapError(mapSqlError("get_virtual_key_spend", virtualKeyId)));
    let pendingToday = 0;
    let pendingMonth = 0;
    for (const entry of pendingLogs) {
      if (entry.virtualKeyId !== virtualKeyId) continue;
      if (entry.timestamp >= monthStartIso) pendingMonth += entry.estimatedCostUsd;
      if (entry.timestamp >= todayStartIso) pendingToday += entry.estimatedCostUsd;
    }
    return {
      spentTodayUsd: (rows[0]?.spent_today_usd ?? 0) + pendingToday,
      spentMonthUsd: (rows[0]?.spent_month_usd ?? 0) + pendingMonth,
    };
  });

  const listLogs: LlmRouterStore["Service"]["listLogs"] = Effect.fn("LlmRouterStore.listLogs")(
    function* (input) {
      yield* flushLogs;
      const limit = Math.min(Math.max(1, input?.limit ?? 100), 1000);
      const conditions = [sql`1 = 1`];
      if (input?.providerId !== undefined) {
        conditions.push(sql`provider_id = ${input.providerId}`);
      }
      if (input?.status !== undefined) {
        conditions.push(sql`status = ${input.status}`);
      }
      if (input?.since !== undefined) {
        conditions.push(sql`created_at >= ${input.since}`);
      }
      const rows = yield* sql<SqlRequestLogRow>`
        SELECT
          id,
          created_at,
          request_model,
          resolved_model,
          provider_id,
          account_id,
          combo_id,
          virtual_key_id,
          protocol,
          status,
          http_status,
          error_category,
          latency_ms,
          input_tokens,
          output_tokens,
          cached_tokens,
          tokens_saved_by_compression,
          estimated_cost_usd,
          cache_hit,
          fallback_attempts,
          secrets_redacted_count,
          prompt_injection_flagged
        FROM llm_router_request_logs
        WHERE ${sql.and(conditions)}
        ORDER BY created_at DESC
        LIMIT ${limit}
      `.pipe(Effect.mapError(mapSqlError("list_logs")));
      return rows.map(mapRequestLogRow);
    },
  );

  const pruneLogs: LlmRouterStore["Service"]["pruneLogs"] = Effect.fn("LlmRouterStore.pruneLogs")(
    function* (olderThanIso) {
      return yield* writeMutex.withPermit(
        Effect.gen(function* () {
          const countRows = yield* sql<{ readonly cnt: number }>`
            SELECT COUNT(*) AS cnt FROM llm_router_request_logs WHERE created_at < ${olderThanIso}
          `.pipe(Effect.mapError(mapSqlError("prune_logs_count")));
          const count = countRows[0]?.cnt ?? 0;
          if (count > 0) {
            yield* sql`
              DELETE FROM llm_router_request_logs WHERE created_at < ${olderThanIso}
            `.pipe(Effect.mapError(mapSqlError("prune_logs_delete")));
          }
          return count;
        }),
      );
    },
  );

  const getMetricsSummary: LlmRouterStore["Service"]["getMetricsSummary"] = Effect.fn(
    "LlmRouterStore.getMetricsSummary",
  )(function* ({ windowStartIso, windowEndIso }) {
    yield* flushLogs;
    const aggRows = yield* sql<{
      readonly total_requests: number;
      readonly successful_requests: number;
      readonly failed_requests: number;
      readonly cached_requests: number;
      readonly blocked_requests: number;
      readonly total_input_tokens: number;
      readonly total_output_tokens: number;
      readonly total_cached_tokens: number;
      readonly total_tokens_saved: number;
      readonly total_cost_usd: number;
      readonly avg_latency_ms: number;
    }>`
      SELECT
        COUNT(*) AS total_requests,
        COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS successful_requests,
        COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS failed_requests,
        COALESCE(SUM(CASE WHEN status = 'cached' THEN 1 ELSE 0 END), 0) AS cached_requests,
        COALESCE(SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END), 0) AS blocked_requests,
        COALESCE(SUM(input_tokens), 0) AS total_input_tokens,
        COALESCE(SUM(output_tokens), 0) AS total_output_tokens,
        COALESCE(SUM(cached_tokens), 0) AS total_cached_tokens,
        COALESCE(SUM(tokens_saved_by_compression), 0) AS total_tokens_saved,
        COALESCE(SUM(estimated_cost_usd), 0) AS total_cost_usd,
        COALESCE(AVG(latency_ms), 0) AS avg_latency_ms
      FROM llm_router_request_logs
      WHERE created_at >= ${windowStartIso} AND created_at <= ${windowEndIso}
    `.pipe(Effect.mapError(mapSqlError("get_metrics_agg")));
    const latencies = yield* sql<{ readonly latency_ms: number }>`
      SELECT latency_ms
      FROM llm_router_request_logs
      WHERE created_at >= ${windowStartIso} AND created_at <= ${windowEndIso}
      ORDER BY latency_ms ASC
    `.pipe(Effect.mapError(mapSqlError("get_metrics_latencies")));
    const cacheRows = yield* sql<{ readonly entries: number; readonly bytes: number }>`
      SELECT COUNT(*) AS entries, COALESCE(SUM(byte_size), 0) AS bytes
      FROM llm_router_response_cache
    `.pipe(Effect.mapError(mapSqlError("get_metrics_cache")));
    const openRows = yield* sql<{ readonly cnt: number }>`
      SELECT COUNT(*) AS cnt FROM llm_router_accounts WHERE circuit_state = 'open'
    `.pipe(Effect.mapError(mapSqlError("get_metrics_breakers")));

    const p95Index =
      latencies.length === 0
        ? 0
        : Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95));
    const p95LatencyMs = latencies[p95Index]?.latency_ms ?? 0;
    const agg = aggRows[0];
    return {
      windowStart: windowStartIso,
      windowEnd: windowEndIso,
      totalRequests: agg?.total_requests ?? 0,
      successfulRequests: agg?.successful_requests ?? 0,
      failedRequests: agg?.failed_requests ?? 0,
      cachedRequests: agg?.cached_requests ?? 0,
      blockedRequests: agg?.blocked_requests ?? 0,
      totalInputTokens: agg?.total_input_tokens ?? 0,
      totalOutputTokens: agg?.total_output_tokens ?? 0,
      totalCachedTokens: agg?.total_cached_tokens ?? 0,
      totalTokensSavedByCompression: agg?.total_tokens_saved ?? 0,
      totalEstimatedCostUsd: agg?.total_cost_usd ?? 0,
      averageLatencyMs: agg?.avg_latency_ms ?? 0,
      p95LatencyMs,
      cacheEntries: cacheRows[0]?.entries ?? 0,
      cacheBytes: cacheRows[0]?.bytes ?? 0,
      activeCircuitBreakersOpen: openRows[0]?.cnt ?? 0,
    };
  });

  const getCachedResponse: LlmRouterStore["Service"]["getCachedResponse"] = Effect.fn(
    "LlmRouterStore.getCachedResponse",
  )(function* (cacheKey, nowIsoValue) {
    const rows = yield* sql<{
      readonly cache_key: string;
      readonly request_model: string;
      readonly response_json: string;
      readonly byte_size: number;
      readonly created_at: string;
      readonly expires_at: string;
    }>`
      SELECT cache_key, request_model, response_json, byte_size, created_at, expires_at
      FROM llm_router_response_cache
      WHERE cache_key = ${cacheKey} AND expires_at > ${nowIsoValue}
      LIMIT 1
    `.pipe(Effect.mapError(mapSqlError("get_cached_response", cacheKey)));
    const row = rows[0];
    if (!row) return null;
    return {
      cacheKey: row.cache_key,
      requestModel: row.request_model,
      responseJson: row.response_json,
      byteSize: row.byte_size,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  });

  const putCachedResponse: LlmRouterStore["Service"]["putCachedResponse"] = Effect.fn(
    "LlmRouterStore.putCachedResponse",
  )(function* (input) {
    if (input.byteSize > input.maxBytes) return;
    yield* writeMutex.withPermit(
      Effect.gen(function* () {
        yield* sql`
          DELETE FROM llm_router_response_cache WHERE expires_at <= ${input.createdAt}
        `.pipe(Effect.mapError(mapSqlError("prune_expired_cache")));
        yield* sql`
          INSERT INTO llm_router_response_cache (
            cache_key,
            request_model,
            response_json,
            byte_size,
            created_at,
            expires_at
          ) VALUES (
            ${input.cacheKey},
            ${input.requestModel},
            ${input.responseJson},
            ${input.byteSize},
            ${input.createdAt},
            ${input.expiresAt}
          )
          ON CONFLICT (cache_key) DO UPDATE SET
            request_model = excluded.request_model,
            response_json = excluded.response_json,
            byte_size = excluded.byte_size,
            created_at = excluded.created_at,
            expires_at = excluded.expires_at
        `.pipe(Effect.mapError(mapSqlError("put_cached_response", input.cacheKey)));

        // Evict oldest entries if over maxEntries or maxBytes.
        const statsRows = yield* sql<{ readonly cnt: number; readonly bytes: number }>`
          SELECT COUNT(*) AS cnt, COALESCE(SUM(byte_size), 0) AS bytes
          FROM llm_router_response_cache
        `.pipe(Effect.mapError(mapSqlError("cache_stats")));
        const count = statsRows[0]?.cnt ?? 0;
        const totalBytes = statsRows[0]?.bytes ?? 0;
        if (count > input.maxEntries || totalBytes > input.maxBytes) {
          const toDelete = Math.max(count - input.maxEntries, totalBytes > input.maxBytes ? 1 : 0);
          yield* sql`
            DELETE FROM llm_router_response_cache
            WHERE cache_key IN (
              SELECT cache_key FROM llm_router_response_cache
              ORDER BY created_at ASC
              LIMIT ${toDelete}
            )
          `.pipe(Effect.mapError(mapSqlError("evict_cache")));
        }
      }),
    );
  });

  const pruneExpiredCache: LlmRouterStore["Service"]["pruneExpiredCache"] = Effect.fn(
    "LlmRouterStore.pruneExpiredCache",
  )(function* (nowIsoValue) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const countRows = yield* sql<{ readonly cnt: number }>`
          SELECT COUNT(*) AS cnt FROM llm_router_response_cache WHERE expires_at <= ${nowIsoValue}
        `.pipe(Effect.mapError(mapSqlError("prune_expired_cache_count")));
        const cnt = countRows[0]?.cnt ?? 0;
        if (cnt > 0) {
          yield* sql`
            DELETE FROM llm_router_response_cache WHERE expires_at <= ${nowIsoValue}
          `.pipe(Effect.mapError(mapSqlError("prune_expired_cache_delete")));
        }
        return cnt;
      }),
    );
  });

  const clearCache: LlmRouterStore["Service"]["clearCache"] = writeMutex.withPermit(
    Effect.gen(function* () {
      const countRows = yield* sql<{ readonly cnt: number }>`
        SELECT COUNT(*) AS cnt FROM llm_router_response_cache
      `.pipe(Effect.mapError(mapSqlError("clear_cache_count")));
      const cnt = countRows[0]?.cnt ?? 0;
      if (cnt > 0) {
        yield* sql`DELETE FROM llm_router_response_cache`.pipe(
          Effect.mapError(mapSqlError("clear_cache_delete")),
        );
      }
      return cnt;
    }),
  );

  const listTruthBanditRows: LlmRouterStore["Service"]["listTruthBanditRows"] = Effect.gen(
    function* () {
      const rows = yield* sql<SqlTruthBanditRow>`
        SELECT
          repo_key,
          language,
          task_kind,
          model_key,
          alpha,
          beta,
          ewma_score,
          ewma_latency_ms,
          ewma_retries,
          observations,
          passes,
          failures,
          reverts,
          updated_at
        FROM llm_router_truth_bandit
        ORDER BY observations DESC, updated_at DESC
      `.pipe(Effect.mapError(mapSqlError("list_truth_bandit")));
      return rows.map(mapTruthBanditRow);
    },
  ).pipe(Effect.withSpan("LlmRouterStore.listTruthBanditRows"));

  const upsertTruthBanditRow: LlmRouterStore["Service"]["upsertTruthBanditRow"] = Effect.fn(
    "LlmRouterStore.upsertTruthBanditRow",
  )(function* (row) {
    return yield* writeMutex.withPermit(
      Effect.gen(function* () {
        const ts = yield* nowIso;
        yield* sql`
          INSERT INTO llm_router_truth_bandit (
            repo_key,
            language,
            task_kind,
            model_key,
            alpha,
            beta,
            ewma_score,
            ewma_latency_ms,
            ewma_retries,
            observations,
            passes,
            failures,
            reverts,
            updated_at
          ) VALUES (
            ${row.repoKey},
            ${row.language},
            ${row.taskKind},
            ${row.modelKey},
            ${row.alpha},
            ${row.beta},
            ${row.ewmaScore},
            ${row.ewmaLatencyMs},
            ${row.ewmaRetries},
            ${row.observations},
            ${row.passes},
            ${row.failures},
            ${row.reverts},
            ${ts}
          )
          ON CONFLICT (repo_key, language, task_kind, model_key) DO UPDATE SET
            alpha = excluded.alpha,
            beta = excluded.beta,
            ewma_score = excluded.ewma_score,
            ewma_latency_ms = excluded.ewma_latency_ms,
            ewma_retries = excluded.ewma_retries,
            observations = excluded.observations,
            passes = excluded.passes,
            failures = excluded.failures,
            reverts = excluded.reverts,
            updated_at = excluded.updated_at
        `.pipe(Effect.mapError(mapSqlError("upsert_truth_bandit", row.modelKey)));
        return { ...row, updatedAt: ts };
      }),
    );
  });

  return LlmRouterStore.of({
    getSettings,
    updateSettings,
    listProviders,
    getProvider,
    upsertProvider,
    deleteProvider,
    listAccounts,
    getAccount,
    upsertAccount,
    updateAccountRuntimeState,
    deleteAccount,
    listCombos,
    getCombo,
    upsertCombo,
    deleteCombo,
    listVirtualKeys,
    getVirtualKey,
    getVirtualKeyByHash,
    createVirtualKey,
    updateVirtualKey,
    revokeVirtualKey,
    touchVirtualKeyLastUsed,
    getVirtualKeySpend,
    enqueueLog,
    flushLogs,
    listLogs,
    pruneLogs,
    getMetricsSummary,
    getCachedResponse,
    putCachedResponse,
    pruneExpiredCache,
    clearCache,
    listTruthBanditRows,
    upsertTruthBanditRow,
  });
});

export const layer = Layer.effect(LlmRouterStore, make);
