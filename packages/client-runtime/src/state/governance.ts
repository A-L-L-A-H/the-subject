import {
  AuditQueryInput,
  type AuditQueryResult,
  type AuditVerifyResult,
  type CircuitBreakerEvaluationResult,
  type CircuitBreakerPolicy,
  CircuitBreakerPolicyInput,
  type CircuitBreakerResetInput,
  CircuitBreakerScopeKind,
  type CircuitBreakerStatusView,
  PolicyEvaluationInput,
  type PolicyEvaluationResult,
  WorktreeLeaseStatus,
  type WorktreeRuntimeLease,
} from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { HttpClient } from "effect/http";

import * as RemoteEnvironmentAuthorization from "../authorization/service.ts";
import type { PreparedConnection } from "../connection/model.ts";
import { GovernanceClientError } from "../governance.ts";
import * as ManagedRelay from "../relay/managedRelay.ts";
import type {
  makeEnvironmentHttpApiGroupClient,
  makeEnvironmentHttpApiUrlBuilder,
  RemoteEnvironmentRequestError,
} from "../rpc/http.ts";
import { executeAuthenticatedEnvironmentHttpRequest } from "./environmentHttpAuth.ts";

export type { CircuitBreakerStatusView };

const GOVERNANCE_REQUEST_TIMEOUT_MS = 15_000;

const decodeAuditQueryInput = Schema.decodeUnknownEffect(AuditQueryInput);
const decodePolicyInput = Schema.decodeUnknownEffect(PolicyEvaluationInput);
const decodeScopeKind = Schema.decodeUnknownEffect(CircuitBreakerScopeKind);
const decodeBreakerPolicyInput = Schema.decodeUnknownEffect(CircuitBreakerPolicyInput);
const decodeLeaseStatus = Schema.decodeUnknownEffect(WorktreeLeaseStatus);

const validationError = (reason: string, detail: string) =>
  new GovernanceClientError({
    status: 400,
    code: "invalid_request",
    reason,
    detail,
    isOffline: false,
  });

function toGovernanceClientError(error: RemoteEnvironmentRequestError): GovernanceClientError {
  switch (error._tag) {
    case "EnvironmentScopeRequiredError":
      return new GovernanceClientError({
        status: 403,
        code: error.code,
        reason: "insufficient_scope",
        detail: error.message,
        requiredScope: error.requiredPermission ?? error.requiredScope,
        isOffline: false,
      });
    case "EnvironmentOperationForbiddenError":
      return new GovernanceClientError({
        status: 403,
        code: error.code,
        reason: error.reason,
        detail: error.message,
        isOffline: false,
      });
    case "EnvironmentConnectApprovalPendingError":
      return new GovernanceClientError({
        status: 403,
        code: error.code,
        reason: error.code,
        detail: error.message,
        isOffline: false,
      });
    case "EnvironmentAuthInvalidError":
      return new GovernanceClientError({
        status: 401,
        code: error.code,
        reason: error.reason,
        detail: error.message,
        isOffline: false,
      });
    case "EnvironmentRequestInvalidError":
      return new GovernanceClientError({
        status: 400,
        code: error.code,
        reason: error.reason,
        detail: error.message,
        isOffline: false,
      });
    case "EnvironmentResourceNotFoundError":
      return new GovernanceClientError({
        status: 404,
        code: error.code,
        reason: error.reason,
        detail: error.message,
        isOffline: false,
      });
    case "EnvironmentInternalError":
      return new GovernanceClientError({
        status: 500,
        code: error.code,
        reason: error.reason,
        detail: error.detail ?? error.message,
        isOffline: false,
      });
    case "RemoteEnvironmentAuthUndeclaredStatusError":
      return new GovernanceClientError({
        status: error.status,
        code: `http_${error.status}`,
        reason: error.status === 400 ? "invalid_request" : "request_failed",
        detail: error.message,
        isOffline: false,
      });
    case "RemoteEnvironmentAuthTimeoutError":
      return new GovernanceClientError({
        status: 0,
        code: "request_timeout",
        reason: "timeout",
        detail: error.message,
        isOffline: true,
      });
    case "RemoteEnvironmentAuthFetchError":
      return new GovernanceClientError({
        status: 0,
        code: "network_offline",
        reason: "environment_unreachable",
        detail: error.message,
        isOffline: true,
      });
    case "RemoteEnvironmentAuthInvalidJsonError":
      return new GovernanceClientError({
        status: 502,
        code: "invalid_response",
        reason: "invalid_json",
        detail: error.message,
        isOffline: false,
      });
  }
}

const runAuthenticatedGovernance = Effect.fnUntraced(function* <A, E>(input: {
  readonly prepared: PreparedConnection;
  readonly method: "GET" | "POST" | "PUT";
  readonly url: (urls: ReturnType<typeof makeEnvironmentHttpApiUrlBuilder>["governance"]) => string;
  readonly request: (args: {
    readonly client: Effect.Success<
      ReturnType<typeof makeEnvironmentHttpApiGroupClient<"governance">>
    >;
    readonly headers: { readonly authorization?: string; readonly dpop?: string };
  }) => Effect.Effect<A, E>;
}) {
  return yield* executeAuthenticatedEnvironmentHttpRequest({
    prepared: input.prepared,
    signer: yield* Effect.serviceOption(ManagedRelay.ManagedRelayDpopSigner),
    remoteAuthorization: yield* Effect.serviceOption(
      RemoteEnvironmentAuthorization.RemoteEnvironmentAuthorization,
    ),
    group: "governance",
    method: input.method,
    url: input.url,
    timeoutMs: GOVERNANCE_REQUEST_TIMEOUT_MS,
    request: input.request,
  }).pipe(Effect.mapError(toGovernanceClientError));
});

export const fetchGovernanceAudit = Effect.fn("clientRuntime.state.fetchGovernanceAudit")(
  function* (
    prepared: PreparedConnection,
    query: AuditQueryInput = {},
  ): Effect.fn.Return<AuditQueryResult, GovernanceClientError, HttpClient.HttpClient> {
    const validQuery = yield* decodeAuditQueryInput(query).pipe(
      Effect.mapError((error) => validationError("invalid_query", error.message)),
    );
    return yield* runAuthenticatedGovernance({
      prepared,
      method: "GET",
      url: (urls) => urls.auditQuery({ query: validQuery }),
      request: ({ client, headers }) => client.auditQuery({ headers, query: validQuery }),
    });
  },
);

export const verifyGovernanceAuditChain = Effect.fn(
  "clientRuntime.state.verifyGovernanceAuditChain",
)(function* (
  prepared: PreparedConnection,
): Effect.fn.Return<AuditVerifyResult, GovernanceClientError, HttpClient.HttpClient> {
  return yield* runAuthenticatedGovernance({
    prepared,
    method: "POST",
    url: (urls) => urls.auditVerify(),
    request: ({ client, headers }) => client.auditVerify({ headers }),
  });
});

export const evaluateGovernancePolicy = Effect.fn("clientRuntime.state.evaluateGovernancePolicy")(
  function* (
    prepared: PreparedConnection,
    input: PolicyEvaluationInput,
  ): Effect.fn.Return<PolicyEvaluationResult, GovernanceClientError, HttpClient.HttpClient> {
    const validInput = yield* decodePolicyInput(input).pipe(
      Effect.mapError((error) => validationError("invalid_payload", error.message)),
    );
    return yield* runAuthenticatedGovernance({
      prepared,
      method: "POST",
      url: (urls) => urls.policyEvaluate(),
      request: ({ client, headers }) => client.policyEvaluate({ headers, payload: validInput }),
    });
  },
);

export const fetchCircuitBreakerState = Effect.fn("clientRuntime.state.fetchCircuitBreakerState")(
  function* (
    prepared: PreparedConnection,
    scopeKind: CircuitBreakerScopeKind,
    scopeId: string,
  ): Effect.fn.Return<CircuitBreakerStatusView, GovernanceClientError, HttpClient.HttpClient> {
    const validKind = yield* decodeScopeKind(scopeKind).pipe(
      Effect.mapError((error) => validationError("invalid_scope_params", error.message)),
    );
    const trimmedId = scopeId.trim();
    if (!trimmedId) {
      return yield* validationError("invalid_scope_params", "Scope ID is required.");
    }
    return yield* runAuthenticatedGovernance({
      prepared,
      method: "GET",
      url: (urls) => urls.breakerGet({ params: { scopeKind: validKind, scopeId: trimmedId } }),
      request: ({ client, headers }) =>
        client.breakerGet({ headers, params: { scopeKind: validKind, scopeId: trimmedId } }),
    });
  },
);

export const upsertCircuitBreakerPolicy = Effect.fn(
  "clientRuntime.state.upsertCircuitBreakerPolicy",
)(function* (
  prepared: PreparedConnection,
  input: CircuitBreakerPolicyInput,
): Effect.fn.Return<CircuitBreakerPolicy, GovernanceClientError, HttpClient.HttpClient> {
  const validInput = yield* decodeBreakerPolicyInput(input).pipe(
    Effect.mapError((error) => validationError("invalid_payload", error.message)),
  );
  return yield* runAuthenticatedGovernance({
    prepared,
    method: "PUT",
    url: (urls) => urls.breakerUpsert(),
    request: ({ client, headers }) => client.breakerUpsert({ headers, payload: validInput }),
  });
});

export const resetCircuitBreaker = Effect.fn("clientRuntime.state.resetCircuitBreaker")(function* (
  prepared: PreparedConnection,
  input: Omit<CircuitBreakerResetInput, "actorId" | "actorType">,
): Effect.fn.Return<CircuitBreakerEvaluationResult, GovernanceClientError, HttpClient.HttpClient> {
  const validKind = yield* decodeScopeKind(input.scopeKind).pipe(
    Effect.mapError((error) => validationError("invalid_payload", error.message)),
  );
  const scopeId = input.scopeId.trim();
  const threadId = input.threadId.trim();
  if (!scopeId || !threadId) {
    return yield* validationError("invalid_payload", "Scope ID and Thread ID are required.");
  }
  const trimmedReason = input.reason?.trim();
  const payload = {
    scopeKind: validKind,
    scopeId,
    threadId,
    actorType: "user" as const,
    ...(trimmedReason ? { reason: trimmedReason } : {}),
  };
  return yield* runAuthenticatedGovernance({
    prepared,
    method: "POST",
    url: (urls) => urls.breakerReset(),
    request: ({ client, headers }) => client.breakerReset({ headers, payload }),
  });
});

export const fetchWorktreeRuntimeLeases = Effect.fn(
  "clientRuntime.state.fetchWorktreeRuntimeLeases",
)(function* (
  prepared: PreparedConnection,
  status?: WorktreeLeaseStatus,
): Effect.fn.Return<
  ReadonlyArray<WorktreeRuntimeLease>,
  GovernanceClientError,
  HttpClient.HttpClient
> {
  const validStatus =
    status === undefined
      ? undefined
      : yield* decodeLeaseStatus(status).pipe(
          Effect.mapError((error) => validationError("invalid_status", error.message)),
        );
  const query = validStatus === undefined ? {} : { status: validStatus };
  const result = yield* runAuthenticatedGovernance({
    prepared,
    method: "GET",
    url: (urls) => urls.worktreeLeases({ query }),
    request: ({ client, headers }) => client.worktreeLeases({ headers, query }),
  });
  return result.leases;
});
