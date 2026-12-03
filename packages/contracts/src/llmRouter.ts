import * as Schema from "effect/Schema";
import {
  IsoDateTime,
  NonNegativeInt,
  PortSchema,
  PositiveInt,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { SignInUrl } from "./providerSetup.ts";

const NonNegativeNumber = Schema.Number.check(Schema.isGreaterThanOrEqualTo(0));
const UnitIntervalNumber = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
const LlmRouterRoleKey = TrimmedNonEmptyString.check(Schema.isMaxLength(64));
const LlmRouterRoleTierDelta = Schema.Number.check(Schema.isBetween({ minimum: -4, maximum: 4 }));
const LlmRouterIdentifier = TrimmedNonEmptyString.check(Schema.isMaxLength(128));
const LlmRouterModelId = TrimmedNonEmptyString.check(Schema.isMaxLength(256));
const LlmRouterHeaderKey = TrimmedNonEmptyString.check(Schema.isMaxLength(128));
const LlmRouterHeaderValue = Schema.String.check(Schema.isMaxLength(4_096));
const LlmRouterBaseUrl = TrimmedNonEmptyString.check(Schema.isMaxLength(2_048));

export const LlmRouterProtocol = Schema.Literals([
  "openai-compatible",
  "anthropic",
  "gemini",
  "ollama",
  "lmstudio",
  "oauth-openai",
  "oauth-anthropic",
  "oauth-gemini",
  "oauth-copilot",
  "oauth-oidc",
]);
export type LlmRouterProtocol = typeof LlmRouterProtocol.Type;

export const LlmRouterLocality = Schema.Literals(["local", "remote"]);
export type LlmRouterLocality = typeof LlmRouterLocality.Type;

export const LlmRouterAuthType = Schema.Literals(["api-key", "oauth", "none"]);
export type LlmRouterAuthType = typeof LlmRouterAuthType.Type;

export const LlmRouterCircuitState = Schema.Literals(["closed", "open", "half-open"]);
export type LlmRouterCircuitState = typeof LlmRouterCircuitState.Type;

export const LlmRouterErrorCategory = Schema.Literals([
  "transient_rpm",
  "daily_quota",
  "billing_exhausted",
  "context_overflow",
  "auth_error",
  "server_error",
]);
export type LlmRouterErrorCategory = typeof LlmRouterErrorCategory.Type;

export const LlmRouterComboStrategy = Schema.Literals([
  "priority-fallback",
  "weighted",
  "round-robin",
  "least-latency",
]);
export type LlmRouterComboStrategy = typeof LlmRouterComboStrategy.Type;

export const LlmRouterCompressionPreset = Schema.Literals([
  "off",
  "lite",
  "balanced",
  "aggressive",
]);
export type LlmRouterCompressionPreset = typeof LlmRouterCompressionPreset.Type;

export const LlmRouterFallbackTrigger = Schema.Literals([
  "transient_rpm",
  "daily_quota",
  "billing_exhausted",
  "context_overflow",
  "auth_error",
  "server_error",
  "timeout",
  "network_error",
]);
export type LlmRouterFallbackTrigger = typeof LlmRouterFallbackTrigger.Type;

export const LlmRouterRoutingMode = Schema.Literals([
  "local-first",
  "local-only",
  "hybrid",
  "remote-first",
  "remote-only",
  "airgapped",
]);
export type LlmRouterRoutingMode = typeof LlmRouterRoutingMode.Type;

export const LlmRouterSecretMaskingMode = Schema.Literals(["off", "audit", "redact", "block"]);
export type LlmRouterSecretMaskingMode = typeof LlmRouterSecretMaskingMode.Type;

export const LlmRouterPromptInjectionMode = Schema.Literals(["off", "warn", "block"]);
export type LlmRouterPromptInjectionMode = typeof LlmRouterPromptInjectionMode.Type;

export const LlmRouterPricingOverride = Schema.Struct({
  inputPer1MTokensUsd: NonNegativeNumber,
  outputPer1MTokensUsd: NonNegativeNumber,
  cachedInputPer1MTokensUsd: Schema.optionalKey(NonNegativeNumber),
  cacheWritePer1MTokensUsd: Schema.optionalKey(NonNegativeNumber),
  contextWindow: Schema.optionalKey(PositiveInt),
  maxOutputTokens: Schema.optionalKey(PositiveInt),
});
export type LlmRouterPricingOverride = typeof LlmRouterPricingOverride.Type;

export const LlmRouterProviderConfig = Schema.Struct({
  id: LlmRouterIdentifier,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  protocol: LlmRouterProtocol,
  baseUrl: LlmRouterBaseUrl,
  locality: LlmRouterLocality,
  enabled: Schema.Boolean,
  defaultHeaders: Schema.Record(LlmRouterHeaderKey, LlmRouterHeaderValue),
  customModels: Schema.Array(LlmRouterModelId),
  pricingOverrides: Schema.Record(LlmRouterModelId, LlmRouterPricingOverride),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type LlmRouterProviderConfig = typeof LlmRouterProviderConfig.Type;

/** Secret-free account runtime and credential presence metadata; raw secrets stay on the server. */
export const LlmRouterAccountMetadata = Schema.Struct({
  id: LlmRouterIdentifier,
  providerId: LlmRouterIdentifier,
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  authType: LlmRouterAuthType,
  weight: NonNegativeNumber,
  priority: NonNegativeInt,
  enabled: Schema.Boolean,
  circuitState: LlmRouterCircuitState,
  cooldownUntil: Schema.NullOr(IsoDateTime),
  consecutiveFailures: NonNegativeInt,
  lastErrorCategory: Schema.NullOr(LlmRouterErrorCategory),
  quotaResetAt: Schema.NullOr(IsoDateTime),
  ewmaLatencyMs: NonNegativeNumber,
  ewmaSuccessRate: UnitIntervalNumber,
  hasCredential: Schema.Boolean,
});
export type LlmRouterAccountMetadata = typeof LlmRouterAccountMetadata.Type;

export const LlmRouterComboStep = Schema.Struct({
  providerId: LlmRouterIdentifier,
  accountId: Schema.optionalKey(LlmRouterIdentifier),
  modelId: LlmRouterModelId,
  timeoutMs: Schema.optionalKey(PositiveInt),
  maxRetries: Schema.optionalKey(NonNegativeInt),
  weight: Schema.optionalKey(NonNegativeNumber),
});
export type LlmRouterComboStep = typeof LlmRouterComboStep.Type;

export const LlmRouterCombo = Schema.Struct({
  id: LlmRouterIdentifier,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  strategy: LlmRouterComboStrategy,
  compressionPreset: LlmRouterCompressionPreset,
  fallbackOn: Schema.Array(LlmRouterFallbackTrigger),
  steps: Schema.Array(LlmRouterComboStep),
  enabled: Schema.Boolean,
});
export type LlmRouterCombo = typeof LlmRouterCombo.Type;

export const LlmRouterAutoPolicy = Schema.Struct({
  cacheAffinityWeight: NonNegativeNumber,
  truthBanditWeight: NonNegativeNumber,
  latencyWeight: NonNegativeNumber,
  costWeight: NonNegativeNumber,
  reliabilityWeight: NonNegativeNumber,
  routingMode: LlmRouterRoutingMode,
  maxLatencyMs: Schema.optionalKey(PositiveInt),
  roleTierOffsets: Schema.optionalKey(Schema.Record(LlmRouterRoleKey, LlmRouterRoleTierDelta)),
  offloadFirst: Schema.optionalKey(Schema.Boolean),
});
export type LlmRouterAutoPolicy = typeof LlmRouterAutoPolicy.Type;

export const LlmRouterGuardrailConfig = Schema.Struct({
  secretMaskingMode: LlmRouterSecretMaskingMode,
  reversibleRedaction: Schema.Boolean,
  promptInjectionMode: LlmRouterPromptInjectionMode,
  customRedactionPatterns: Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
});
export type LlmRouterGuardrailConfig = typeof LlmRouterGuardrailConfig.Type;

export const LlmRouterCacheConfig = Schema.Struct({
  enabled: Schema.Boolean,
  ttlSeconds: PositiveInt,
  maxEntries: PositiveInt,
  maxBytes: PositiveInt,
  idempotencyTtlSeconds: PositiveInt,
});
export type LlmRouterCacheConfig = typeof LlmRouterCacheConfig.Type;

export const LlmRouterCompressionConfig = Schema.Struct({
  defaultPreset: LlmRouterCompressionPreset,
  toolOutputMaxChars: PositiveInt,
  deduplicateFileReads: Schema.Boolean,
  rollingSummaryThresholdRatio: Schema.Number.check(
    Schema.isGreaterThan(0),
    Schema.isLessThanOrEqualTo(1),
  ),
  summaryModelId: Schema.optionalKey(LlmRouterModelId),
});
export type LlmRouterCompressionConfig = typeof LlmRouterCompressionConfig.Type;

export const LlmRouterVirtualKeyMetadata = Schema.Struct({
  id: LlmRouterIdentifier,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  keyPrefix: TrimmedNonEmptyString.check(Schema.isMaxLength(32)),
  allowedModels: Schema.NullOr(Schema.Array(LlmRouterModelId)),
  rpmLimit: Schema.NullOr(PositiveInt),
  tpmLimit: Schema.NullOr(PositiveInt),
  dailyBudgetUsd: Schema.NullOr(NonNegativeNumber),
  monthlyBudgetUsd: Schema.NullOr(NonNegativeNumber),
  spentTodayUsd: NonNegativeNumber,
  spentMonthUsd: NonNegativeNumber,
  enabled: Schema.Boolean,
  expiresAt: Schema.NullOr(IsoDateTime),
  revokedAt: Schema.NullOr(IsoDateTime),
  lastUsedAt: Schema.NullOr(IsoDateTime),
  createdAt: IsoDateTime,
});
export type LlmRouterVirtualKeyMetadata = typeof LlmRouterVirtualKeyMetadata.Type;

export const LlmRouterVirtualKeyCreateResult = Schema.Struct({
  ...LlmRouterVirtualKeyMetadata.fields,
  rawKey: Schema.String,
});
export type LlmRouterVirtualKeyCreateResult = typeof LlmRouterVirtualKeyCreateResult.Type;

export const LlmRouterRequestLogStatus = Schema.Literals(["success", "error", "cached", "blocked"]);
export type LlmRouterRequestLogStatus = typeof LlmRouterRequestLogStatus.Type;

export const LlmRouterRequestLogEntry = Schema.Struct({
  id: LlmRouterIdentifier,
  timestamp: IsoDateTime,
  requestModel: LlmRouterModelId,
  resolvedModel: Schema.NullOr(LlmRouterModelId),
  providerId: Schema.NullOr(LlmRouterIdentifier),
  accountId: Schema.NullOr(LlmRouterIdentifier),
  comboId: Schema.NullOr(LlmRouterIdentifier),
  virtualKeyId: Schema.NullOr(LlmRouterIdentifier),
  protocol: Schema.NullOr(LlmRouterProtocol),
  status: LlmRouterRequestLogStatus,
  httpStatus: Schema.NullOr(Schema.Int),
  errorCategory: Schema.NullOr(LlmRouterErrorCategory),
  latencyMs: NonNegativeNumber,
  inputTokens: NonNegativeInt,
  outputTokens: NonNegativeInt,
  cachedTokens: NonNegativeInt,
  tokensSavedByCompression: NonNegativeInt,
  estimatedCostUsd: NonNegativeNumber,
  cacheHit: Schema.Boolean,
  fallbackAttempts: NonNegativeInt,
  secretsRedactedCount: NonNegativeInt,
  promptInjectionFlagged: Schema.Boolean,
});
export type LlmRouterRequestLogEntry = typeof LlmRouterRequestLogEntry.Type;

export const LlmRouterTruthBanditStats = Schema.Struct({
  repoKey: TrimmedNonEmptyString,
  language: TrimmedNonEmptyString,
  taskKind: TrimmedNonEmptyString,
  role: Schema.optionalKey(LlmRouterRoleKey),
  providerModelKey: TrimmedNonEmptyString,
  alpha: Schema.Number.check(Schema.isGreaterThan(0)),
  beta: Schema.Number.check(Schema.isGreaterThan(0)),
  ewmaScore: UnitIntervalNumber,
  totalObservations: NonNegativeInt,
  successCount: NonNegativeInt,
  failureCount: NonNegativeInt,
  lastUpdatedAt: IsoDateTime,
});
export type LlmRouterTruthBanditStats = typeof LlmRouterTruthBanditStats.Type;

export const LlmRouterMetricsSummary = Schema.Struct({
  windowStart: IsoDateTime,
  windowEnd: IsoDateTime,
  totalRequests: NonNegativeInt,
  successfulRequests: NonNegativeInt,
  failedRequests: NonNegativeInt,
  cachedRequests: NonNegativeInt,
  blockedRequests: NonNegativeInt,
  totalInputTokens: NonNegativeInt,
  totalOutputTokens: NonNegativeInt,
  totalCachedTokens: NonNegativeInt,
  totalTokensSavedByCompression: NonNegativeInt,
  totalEstimatedCostUsd: NonNegativeNumber,
  averageLatencyMs: NonNegativeNumber,
  p95LatencyMs: NonNegativeNumber,
  cacheEntries: NonNegativeInt,
  cacheBytes: NonNegativeInt,
  activeCircuitBreakersOpen: NonNegativeInt,
});
export type LlmRouterMetricsSummary = typeof LlmRouterMetricsSummary.Type;

export const LlmRouterSettingsSnapshot = Schema.Struct({
  providers: Schema.Array(LlmRouterProviderConfig),
  accounts: Schema.Array(LlmRouterAccountMetadata),
  combos: Schema.Array(LlmRouterCombo),
  virtualKeys: Schema.Array(LlmRouterVirtualKeyMetadata),
  autoPolicy: LlmRouterAutoPolicy,
  guardrails: LlmRouterGuardrailConfig,
  cache: LlmRouterCacheConfig,
  compression: LlmRouterCompressionConfig,
  gatewayPort: Schema.NullOr(PortSchema),
  gatewayEnabled: Schema.Boolean,
});
export type LlmRouterSettingsSnapshot = typeof LlmRouterSettingsSnapshot.Type;

export const LlmRouterOperationErrorReason = Schema.Literals([
  "provider_not_found",
  "account_not_found",
  "combo_not_found",
  "virtual_key_not_found",
  "oauth_flow_not_found",
  "oauth_failed",
  "connection_test_failed",
  "validation_failed",
  "secret_storage_failed",
  "persistence_failed",
  "invalid_state",
]);
export type LlmRouterOperationErrorReason = typeof LlmRouterOperationErrorReason.Type;

export class LlmRouterOperationError extends Schema.TaggedError<LlmRouterOperationError>()(
  "LlmRouterOperationError",
  {
    reason: LlmRouterOperationErrorReason,
    message: Schema.String,
    providerId: Schema.optionalKey(LlmRouterIdentifier),
    accountId: Schema.optionalKey(LlmRouterIdentifier),
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {}

export const LlmRouterModelInfo = Schema.Struct({
  id: LlmRouterModelId,
  providerId: LlmRouterIdentifier,
  providerName: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  protocol: LlmRouterProtocol,
  locality: LlmRouterLocality,
  contextWindow: Schema.NullOr(PositiveInt),
  maxOutputTokens: Schema.NullOr(PositiveInt),
  isAutoAlias: Schema.Boolean,
  isCombo: Schema.Boolean,
});
export type LlmRouterModelInfo = typeof LlmRouterModelInfo.Type;

export const LlmRouterGetSnapshotInput = Schema.Struct({});
export type LlmRouterGetSnapshotInput = typeof LlmRouterGetSnapshotInput.Type;

export const LlmRouterListModelsInput = Schema.Struct({
  providerId: Schema.optionalKey(LlmRouterIdentifier),
  includeDisabled: Schema.optionalKey(Schema.Boolean),
});
export type LlmRouterListModelsInput = typeof LlmRouterListModelsInput.Type;

export const LlmRouterListModelsResult = Schema.Struct({
  models: Schema.Array(LlmRouterModelInfo),
});
export type LlmRouterListModelsResult = typeof LlmRouterListModelsResult.Type;

export const LlmRouterListLogsInput = Schema.Struct({
  limit: Schema.optionalKey(PositiveInt),
  providerId: Schema.optionalKey(LlmRouterIdentifier),
  status: Schema.optionalKey(LlmRouterRequestLogStatus),
  since: Schema.optionalKey(IsoDateTime),
});
export type LlmRouterListLogsInput = typeof LlmRouterListLogsInput.Type;

export const LlmRouterListLogsResult = Schema.Struct({
  logs: Schema.Array(LlmRouterRequestLogEntry),
});
export type LlmRouterListLogsResult = typeof LlmRouterListLogsResult.Type;

export const LlmRouterGetMetricsInput = Schema.Struct({
  windowHours: Schema.optionalKey(PositiveInt),
});
export type LlmRouterGetMetricsInput = typeof LlmRouterGetMetricsInput.Type;

export const LlmRouterGetMetricsResult = Schema.Struct({
  summary: LlmRouterMetricsSummary,
  banditStats: Schema.Array(LlmRouterTruthBanditStats),
});
export type LlmRouterGetMetricsResult = typeof LlmRouterGetMetricsResult.Type;

export const LlmRouterTestConnectionInput = Schema.Struct({
  providerId: LlmRouterIdentifier,
  accountId: Schema.optionalKey(LlmRouterIdentifier),
  modelId: Schema.optionalKey(LlmRouterModelId),
});
export type LlmRouterTestConnectionInput = typeof LlmRouterTestConnectionInput.Type;

export const LlmRouterTestConnectionResult = Schema.Struct({
  ok: Schema.Boolean,
  latencyMs: NonNegativeNumber,
  httpStatus: Schema.NullOr(Schema.Int),
  errorCategory: Schema.NullOr(LlmRouterErrorCategory),
  message: Schema.NullOr(Schema.String),
  discoveredModels: Schema.Array(LlmRouterModelId),
});
export type LlmRouterTestConnectionResult = typeof LlmRouterTestConnectionResult.Type;

export const LlmRouterUpdateSettingsInput = Schema.Struct({
  autoPolicy: Schema.optionalKey(LlmRouterAutoPolicy),
  guardrails: Schema.optionalKey(LlmRouterGuardrailConfig),
  cache: Schema.optionalKey(LlmRouterCacheConfig),
  compression: Schema.optionalKey(LlmRouterCompressionConfig),
  gatewayPort: Schema.optionalKey(Schema.NullOr(PortSchema)),
  gatewayEnabled: Schema.optionalKey(Schema.Boolean),
});
export type LlmRouterUpdateSettingsInput = typeof LlmRouterUpdateSettingsInput.Type;

export const LlmRouterUpsertComboInput = Schema.Struct({
  id: Schema.optionalKey(LlmRouterIdentifier),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  strategy: LlmRouterComboStrategy,
  compressionPreset: LlmRouterCompressionPreset,
  fallbackOn: Schema.Array(LlmRouterFallbackTrigger),
  steps: Schema.Array(LlmRouterComboStep),
  enabled: Schema.Boolean,
});
export type LlmRouterUpsertComboInput = typeof LlmRouterUpsertComboInput.Type;

export const LlmRouterDeleteComboInput = Schema.Struct({
  comboId: LlmRouterIdentifier,
});
export type LlmRouterDeleteComboInput = typeof LlmRouterDeleteComboInput.Type;

export const LlmRouterDeleteResult = Schema.Struct({
  deleted: Schema.Boolean,
});
export type LlmRouterDeleteResult = typeof LlmRouterDeleteResult.Type;

export const LlmRouterClearCacheInput = Schema.Struct({});
export type LlmRouterClearCacheInput = typeof LlmRouterClearCacheInput.Type;

export const LlmRouterClearCacheResult = Schema.Struct({
  clearedEntries: NonNegativeInt,
});
export type LlmRouterClearCacheResult = typeof LlmRouterClearCacheResult.Type;

export const LlmRouterResetCircuitBreakerInput = Schema.Struct({
  accountId: LlmRouterIdentifier,
});
export type LlmRouterResetCircuitBreakerInput = typeof LlmRouterResetCircuitBreakerInput.Type;

export const LlmRouterUpsertProviderInput = Schema.Struct({
  id: Schema.optionalKey(LlmRouterIdentifier),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  protocol: LlmRouterProtocol,
  baseUrl: LlmRouterBaseUrl,
  locality: LlmRouterLocality,
  enabled: Schema.Boolean,
  defaultHeaders: Schema.optionalKey(Schema.Record(LlmRouterHeaderKey, LlmRouterHeaderValue)),
  customModels: Schema.optionalKey(Schema.Array(LlmRouterModelId)),
  pricingOverrides: Schema.optionalKey(Schema.Record(LlmRouterModelId, LlmRouterPricingOverride)),
});
export type LlmRouterUpsertProviderInput = typeof LlmRouterUpsertProviderInput.Type;

export const LlmRouterDeleteProviderInput = Schema.Struct({
  providerId: LlmRouterIdentifier,
});
export type LlmRouterDeleteProviderInput = typeof LlmRouterDeleteProviderInput.Type;

export const LlmRouterUpsertAccountInput = Schema.Struct({
  id: Schema.optionalKey(LlmRouterIdentifier),
  providerId: LlmRouterIdentifier,
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  authType: LlmRouterAuthType,
  weight: NonNegativeNumber,
  priority: NonNegativeInt,
  enabled: Schema.Boolean,
  /** Write-only secret stored in the server vault; never returned in LlmRouterAccountMetadata. */
  apiKey: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(16_384))),
  clearCredential: Schema.optionalKey(Schema.Boolean),
});
export type LlmRouterUpsertAccountInput = typeof LlmRouterUpsertAccountInput.Type;

export const LlmRouterDeleteAccountInput = Schema.Struct({
  accountId: LlmRouterIdentifier,
});
export type LlmRouterDeleteAccountInput = typeof LlmRouterDeleteAccountInput.Type;

export const LlmRouterOAuthFlowPhase = Schema.Literals([
  "waiting",
  "verifying",
  "succeeded",
  "failed",
  "cancelled",
]);
export type LlmRouterOAuthFlowPhase = typeof LlmRouterOAuthFlowPhase.Type;

export const LlmRouterOAuthStartInput = Schema.Struct({
  providerId: LlmRouterIdentifier,
  accountId: Schema.optionalKey(LlmRouterIdentifier),
  label: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(160))),
  returnUrl: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(2_048))),
  scopes: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
});
export type LlmRouterOAuthStartInput = typeof LlmRouterOAuthStartInput.Type;

export const LlmRouterOAuthStartResult = Schema.Struct({
  flowId: LlmRouterIdentifier,
  providerId: LlmRouterIdentifier,
  accountId: LlmRouterIdentifier,
  authorizationUrl: Schema.NullOr(SignInUrl),
  userCode: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  expiresAt: Schema.NullOr(IsoDateTime),
  phase: LlmRouterOAuthFlowPhase,
});
export type LlmRouterOAuthStartResult = typeof LlmRouterOAuthStartResult.Type;

export const LlmRouterOAuthCompleteInput = Schema.Struct({
  flowId: LlmRouterIdentifier,
  callbackUrl: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(16_384))),
  code: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(4_096))),
  state: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(1_024))),
});
export type LlmRouterOAuthCompleteInput = typeof LlmRouterOAuthCompleteInput.Type;

export const LlmRouterOAuthCompleteResult = Schema.Struct({
  flowId: LlmRouterIdentifier,
  account: LlmRouterAccountMetadata,
  phase: LlmRouterOAuthFlowPhase,
});
export type LlmRouterOAuthCompleteResult = typeof LlmRouterOAuthCompleteResult.Type;

export const LlmRouterOAuthCancelInput = Schema.Struct({
  flowId: LlmRouterIdentifier,
});
export type LlmRouterOAuthCancelInput = typeof LlmRouterOAuthCancelInput.Type;

export const LlmRouterOAuthCancelResult = Schema.Struct({
  flowId: LlmRouterIdentifier,
  cancelled: Schema.Boolean,
});
export type LlmRouterOAuthCancelResult = typeof LlmRouterOAuthCancelResult.Type;

export const LlmRouterOAuthLogoutInput = Schema.Struct({
  accountId: LlmRouterIdentifier,
});
export type LlmRouterOAuthLogoutInput = typeof LlmRouterOAuthLogoutInput.Type;

export const LlmRouterCreateVirtualKeyInput = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  allowedModels: Schema.optionalKey(Schema.NullOr(Schema.Array(LlmRouterModelId))),
  rpmLimit: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  tpmLimit: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  dailyBudgetUsd: Schema.optionalKey(Schema.NullOr(NonNegativeNumber)),
  monthlyBudgetUsd: Schema.optionalKey(Schema.NullOr(NonNegativeNumber)),
  expiresAt: Schema.optionalKey(Schema.NullOr(IsoDateTime)),
});
export type LlmRouterCreateVirtualKeyInput = typeof LlmRouterCreateVirtualKeyInput.Type;

export const LlmRouterUpdateVirtualKeyInput = Schema.Struct({
  id: LlmRouterIdentifier,
  name: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(160))),
  allowedModels: Schema.optionalKey(Schema.NullOr(Schema.Array(LlmRouterModelId))),
  rpmLimit: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  tpmLimit: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  dailyBudgetUsd: Schema.optionalKey(Schema.NullOr(NonNegativeNumber)),
  monthlyBudgetUsd: Schema.optionalKey(Schema.NullOr(NonNegativeNumber)),
  enabled: Schema.optionalKey(Schema.Boolean),
  expiresAt: Schema.optionalKey(Schema.NullOr(IsoDateTime)),
});
export type LlmRouterUpdateVirtualKeyInput = typeof LlmRouterUpdateVirtualKeyInput.Type;

export const LlmRouterRevokeVirtualKeyInput = Schema.Struct({
  id: LlmRouterIdentifier,
});
export type LlmRouterRevokeVirtualKeyInput = typeof LlmRouterRevokeVirtualKeyInput.Type;
