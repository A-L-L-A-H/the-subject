import {
  AuditQueryInput,
  AuditQueryResult,
  AuditVerifyResult,
  CircuitBreakerEvaluationResult,
  CircuitBreakerPolicy,
  CircuitBreakerPolicyInput,
  CircuitBreakerResetInput,
  CircuitBreakerScopeKind,
  PolicyEvaluationInput,
  PolicyEvaluationResult,
  WorktreeLeaseStatus,
  WorktreeRuntimeLease,
} from "@thesubject/contracts";
import * as Schema from "effect/Schema";

import type { PreparedConnection } from "./connection/model.ts";

export type GovernanceClientConnection = Pick<
  PreparedConnection,
  "httpBaseUrl" | "httpAuthorization"
>;

export interface GovernanceRequestOptions {
  readonly fetch?: typeof globalThis.fetch;
  readonly signal?: AbortSignal;
  readonly dpopProof?: string;
}

export class GovernanceClientError extends Schema.TaggedError<
  GovernanceClientError,
  { readonly brand: unique symbol }
>()("GovernanceClientError", {
  status: Schema.Number,
  code: Schema.String,
  reason: Schema.String,
  detail: Schema.String,
  requiredScope: Schema.optional(Schema.String),
  isOffline: Schema.Boolean,
}) {
  override get message(): string {
    return this.detail || this.reason || this.code;
  }
}

export const isGovernanceClientError = Schema.is(GovernanceClientError);

export interface CircuitBreakerStatusView {
  readonly policy: CircuitBreakerPolicy | null;
  readonly evaluation: CircuitBreakerEvaluationResult;
  readonly recentEvents: ReadonlyArray<{
    readonly eventId: string;
    readonly policyId: string;
    readonly threadId: string;
    readonly prevState: string;
    readonly nextState: string;
    readonly reason: string;
    readonly actorId: string;
    readonly createdAt: string;
  }>;
}

const decodeAuditQueryInput = Schema.decodeUnknownSync(AuditQueryInput);
const decodeAuditQueryResult = Schema.decodeUnknownSync(AuditQueryResult);
const decodeAuditVerifyResult = Schema.decodeUnknownSync(AuditVerifyResult);
const decodePolicyInput = Schema.decodeUnknownSync(PolicyEvaluationInput);
const decodePolicyResult = Schema.decodeUnknownSync(PolicyEvaluationResult);
const decodeScopeKind = Schema.decodeUnknownSync(CircuitBreakerScopeKind);
const decodeBreakerPolicyInput = Schema.decodeUnknownSync(CircuitBreakerPolicyInput);
const decodeBreakerPolicy = Schema.decodeUnknownSync(CircuitBreakerPolicy);
const decodeBreakerEvalResult = Schema.decodeUnknownSync(CircuitBreakerEvaluationResult);
const decodeLeaseStatus = Schema.decodeUnknownSync(WorktreeLeaseStatus);
const decodeWorktreeLeasesResponse = Schema.decodeUnknownSync(
  Schema.Struct({ leases: Schema.Array(WorktreeRuntimeLease) }),
);

const decodeBreakerStatusView = Schema.decodeUnknownSync(
  Schema.Struct({
    policy: Schema.NullOr(CircuitBreakerPolicy),
    evaluation: CircuitBreakerEvaluationResult,
    recentEvents: Schema.Array(
      Schema.Struct({
        eventId: Schema.String,
        policyId: Schema.String,
        threadId: Schema.String,
        prevState: Schema.String,
        nextState: Schema.String,
        reason: Schema.String,
        actorId: Schema.String,
        createdAt: Schema.String,
      }),
    ),
  }),
);

function buildUrl(httpBaseUrl: string, pathname: string): string {
  const base = httpBaseUrl.replace(/\/+$/, "");
  return `${base}${pathname}`;
}

export function buildGovernanceRequestInit(
  connection: GovernanceClientConnection,
  method: "GET" | "POST" | "PUT",
  options?: GovernanceRequestOptions,
  jsonBody?: unknown,
): RequestInit {
  const headers: Record<string, string> = {};
  if (jsonBody !== undefined) {
    headers["content-type"] = "application/json";
  }
  const auth = connection.httpAuthorization;
  if (auth?._tag === "Bearer") {
    headers.authorization = `Bearer ${auth.token}`;
  } else if (auth?._tag === "Dpop") {
    headers.authorization = `DPoP ${auth.accessToken}`;
    if (options?.dpopProof) {
      headers.dpop = options.dpopProof;
    }
  }

  return {
    method,
    headers,
    ...(auth === null ? { credentials: "include" as const } : {}),
    ...(jsonBody !== undefined ? { body: JSON.stringify(jsonBody) } : {}),
    ...(options?.signal !== undefined ? { signal: options.signal } : {}),
  };
}

async function requestGovernanceJson(
  connection: GovernanceClientConnection,
  method: "GET" | "POST" | "PUT",
  pathname: string,
  options?: GovernanceRequestOptions,
  jsonBody?: unknown,
): Promise<unknown> {
  const fetchFn = options?.fetch ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetchFn(
      buildUrl(connection.httpBaseUrl, pathname),
      buildGovernanceRequestInit(connection, method, options, jsonBody),
    );
  } catch (error) {
    throw new GovernanceClientError({
      status: 0,
      code: "network_offline",
      reason: "environment_unreachable",
      detail: error instanceof Error ? error.message : "Could not reach environment server.",
      isOffline: true,
    });
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const rec =
      typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
    const requiredScope =
      typeof rec.requiredPermission === "string"
        ? rec.requiredPermission
        : typeof rec.requiredScope === "string"
          ? rec.requiredScope
          : undefined;
    throw new GovernanceClientError({
      status: response.status,
      code: typeof rec.code === "string" ? rec.code : `http_${response.status}`,
      reason: typeof rec.reason === "string" ? rec.reason : response.statusText || "request_failed",
      detail:
        typeof rec.detail === "string"
          ? rec.detail
          : typeof rec.message === "string"
            ? rec.message
            : `Request failed with HTTP ${response.status}.`,
      ...(requiredScope !== undefined ? { requiredScope } : {}),
      isOffline: false,
    });
  }

  return payload;
}

export async function fetchGovernanceAudit(
  connection: GovernanceClientConnection,
  query: AuditQueryInput = {},
  options?: GovernanceRequestOptions,
): Promise<AuditQueryResult> {
  const validQuery = decodeAuditQueryInput(query);
  const params = new URLSearchParams();
  if (validQuery.limit !== undefined) params.set("limit", String(validQuery.limit));
  if (validQuery.offset !== undefined) params.set("offset", String(validQuery.offset));
  if (validQuery.threadId !== undefined) params.set("threadId", validQuery.threadId);
  if (validQuery.decision !== undefined) params.set("decision", validQuery.decision);
  if (validQuery.riskTier !== undefined) params.set("riskTier", validQuery.riskTier);
  const qs = params.toString();
  const raw = await requestGovernanceJson(
    connection,
    "GET",
    `/api/governance/audit${qs ? `?${qs}` : ""}`,
    options,
  );
  return decodeAuditQueryResult(raw);
}

export async function verifyGovernanceAuditChain(
  connection: GovernanceClientConnection,
  options?: GovernanceRequestOptions,
): Promise<AuditVerifyResult> {
  const raw = await requestGovernanceJson(
    connection,
    "POST",
    "/api/governance/audit/verify",
    options,
  );
  return decodeAuditVerifyResult(raw);
}

export async function evaluateGovernancePolicy(
  connection: GovernanceClientConnection,
  input: PolicyEvaluationInput,
  options?: GovernanceRequestOptions,
): Promise<PolicyEvaluationResult> {
  const validInput = decodePolicyInput(input);
  const raw = await requestGovernanceJson(
    connection,
    "POST",
    "/api/governance/policy/evaluate",
    options,
    validInput,
  );
  return decodePolicyResult(raw);
}

export async function fetchCircuitBreakerState(
  connection: GovernanceClientConnection,
  scopeKind: CircuitBreakerScopeKind,
  scopeId: string,
  options?: GovernanceRequestOptions,
): Promise<CircuitBreakerStatusView> {
  const validKind = decodeScopeKind(scopeKind);
  const trimmedId = scopeId.trim();
  if (!trimmedId) {
    throw new GovernanceClientError({
      status: 400,
      code: "invalid_request",
      reason: "invalid_scope_params",
      detail: "Scope ID is required.",
      isOffline: false,
    });
  }
  const raw = await requestGovernanceJson(
    connection,
    "GET",
    `/api/governance/circuit-breakers/${validKind}/${encodeURIComponent(trimmedId)}`,
    options,
  );
  return decodeBreakerStatusView(raw);
}

export async function upsertCircuitBreakerPolicy(
  connection: GovernanceClientConnection,
  input: CircuitBreakerPolicyInput,
  options?: GovernanceRequestOptions,
): Promise<CircuitBreakerPolicy> {
  const validInput = decodeBreakerPolicyInput(input);
  const raw = await requestGovernanceJson(
    connection,
    "PUT",
    "/api/governance/circuit-breakers",
    options,
    validInput,
  );
  return decodeBreakerPolicy(raw);
}

export async function resetCircuitBreaker(
  connection: GovernanceClientConnection,
  input: Omit<CircuitBreakerResetInput, "actorId" | "actorType">,
  options?: GovernanceRequestOptions,
): Promise<CircuitBreakerEvaluationResult> {
  const validKind = decodeScopeKind(input.scopeKind);
  const scopeId = input.scopeId.trim();
  const threadId = input.threadId.trim();
  if (!scopeId || !threadId) {
    throw new GovernanceClientError({
      status: 400,
      code: "invalid_request",
      reason: "invalid_payload",
      detail: "Scope ID and Thread ID are required.",
      isOffline: false,
    });
  }
  const raw = await requestGovernanceJson(
    connection,
    "POST",
    "/api/governance/circuit-breakers/reset",
    options,
    {
      scopeKind: validKind,
      scopeId,
      threadId,
      actorType: "user",
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    },
  );
  return decodeBreakerEvalResult(raw);
}

export async function fetchWorktreeRuntimeLeases(
  connection: GovernanceClientConnection,
  status?: WorktreeLeaseStatus,
  options?: GovernanceRequestOptions,
): Promise<ReadonlyArray<WorktreeRuntimeLease>> {
  const qs = status === undefined ? "" : `?status=${decodeLeaseStatus(status)}`;
  const raw = await requestGovernanceJson(
    connection,
    "GET",
    `/api/governance/worktree-leases${qs}`,
    options,
  );
  return decodeWorktreeLeasesResponse(raw).leases;
}
