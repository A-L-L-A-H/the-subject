import {
  AuditQueryInput,
  AuthAccessReadScope,
  AuthDiagnosticsReadScope,
  type AuthEnvironmentScope,
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  CircuitBreakerPolicyInput,
  CircuitBreakerResetInput,
  CircuitBreakerScopeKind,
  EnvironmentAuthInvalidError,
  EnvironmentInternalError,
  EnvironmentScopeRequiredError,
  PolicyEvaluationInput,
  WorktreeLeaseStatus,
} from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import {
  failEnvironmentAuthInvalid,
  failEnvironmentInternal,
  failEnvironmentScopeRequired,
} from "../auth/http.ts";
import { requestUrl } from "../requestUrl.ts";
import * as CircuitBreakerService from "../usage/CircuitBreakerService.ts";
import * as WorktreeRuntimeService from "../workspace/WorktreeRuntimeService.ts";
import * as AuditSinkService from "./AuditSinkService.ts";
import * as PolicyEngineV2 from "./PolicyEngineV2.ts";

const decodeAuditQuery = Schema.decodeUnknownEffect(AuditQueryInput);
const decodePolicyEval = Schema.decodeUnknownEffect(PolicyEvaluationInput);
const decodeBreakerPolicy = Schema.decodeUnknownEffect(CircuitBreakerPolicyInput);
const decodeBreakerReset = Schema.decodeUnknownEffect(CircuitBreakerResetInput);
const decodeScopeKind = Schema.decodeUnknownEffect(CircuitBreakerScopeKind);
const decodeLeaseStatus = Schema.decodeUnknownEffect(WorktreeLeaseStatus);

const jsonResponse = (body: unknown, status: number) =>
  HttpServerResponse.json(body, { status }).pipe(
    Effect.catchTags({
      HttpBodyError: (error) => failEnvironmentInternal("internal_error", error),
    }),
  );

const badRequestJson = (reason: string, detail: string) =>
  jsonResponse({ code: "invalid_request", reason, detail }, 400);

const forbiddenJson = (reason: string, detail: string) =>
  jsonResponse({ code: "operation_forbidden", reason, detail }, 403);

const authenticateWithScopes =
  /* Preserves HTTP route trace span without allocating wrapper spans per check. */
  Effect.fnUntraced(function* (requiredScopes: ReadonlyArray<AuthEnvironmentScope>) {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
    const session = yield* serverAuth.authenticateHttpRequest(request).pipe(
      Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
        failEnvironmentAuthInvalid(
          EnvironmentAuth.serverAuthCredentialReason(error),
          EnvironmentAuth.serverAuthDpopFailureReason(error),
        ),
      ),
      Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
        failEnvironmentInternal("internal_error", error),
      ),
    );
    for (const scope of requiredScopes) {
      if (!session.scopes.includes(scope)) {
        return yield* failEnvironmentScopeRequired(scope);
      }
    }
    return session;
  });

const withAuthErrorResponse = <R>(
  effect: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    EnvironmentAuthInvalidError | EnvironmentInternalError | EnvironmentScopeRequiredError,
    R
  >,
) =>
  effect.pipe(
    Effect.catchTags({
      EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
      EnvironmentInternalError: HttpServerRespondable.toResponse,
      EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
    }),
  );

const parseJsonBody = (request: HttpServerRequest.HttpServerRequest) =>
  request.json.pipe(Effect.mapError(() => "Request body must be valid JSON."));

const auditQueryRoute = HttpRouter.add(
  "GET",
  "/api/governance/audit",
  withAuthErrorResponse(
    Effect.gen(function* () {
      yield* authenticateWithScopes([AuthDiagnosticsReadScope, AuthAccessReadScope]);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const auditSink = yield* AuditSinkService.AuditSinkService;
      const url = Option.getOrUndefined(requestUrl(request));
      const rawQuery = {
        ...(url?.searchParams.get("limit") !== null && url?.searchParams.get("limit") !== undefined
          ? { limit: Number(url.searchParams.get("limit")) }
          : {}),
        ...(url?.searchParams.get("offset") !== null &&
        url?.searchParams.get("offset") !== undefined
          ? { offset: Number(url.searchParams.get("offset")) }
          : {}),
        ...(url?.searchParams.get("threadId")
          ? { threadId: url.searchParams.get("threadId") ?? undefined }
          : {}),
        ...(url?.searchParams.get("decision")
          ? { decision: url.searchParams.get("decision") ?? undefined }
          : {}),
        ...(url?.searchParams.get("riskTier")
          ? { riskTier: url.searchParams.get("riskTier") ?? undefined }
          : {}),
      };
      const decoded = yield* decodeAuditQuery(rawQuery).pipe(Effect.result);
      if (Result.isFailure(decoded)) {
        return yield* badRequestJson("invalid_query", "Audit query parameters failed validation.");
      }
      const result = yield* auditSink
        .query(decoded.success)
        .pipe(Effect.catch((error) => failEnvironmentInternal("internal_error", error)));
      return yield* jsonResponse(result, 200);
    }),
  ),
);

const auditVerifyRoute = HttpRouter.add(
  "POST",
  "/api/governance/audit/verify",
  withAuthErrorResponse(
    Effect.gen(function* () {
      yield* authenticateWithScopes([AuthDiagnosticsReadScope]);
      const auditSink = yield* AuditSinkService.AuditSinkService;
      const result = yield* auditSink
        .verifyChain()
        .pipe(Effect.catch((error) => failEnvironmentInternal("internal_error", error)));
      return yield* jsonResponse(result, 200);
    }),
  ),
);

const policyEvaluateRoute = HttpRouter.add(
  "POST",
  "/api/governance/policy/evaluate",
  withAuthErrorResponse(
    Effect.gen(function* () {
      yield* authenticateWithScopes([AuthDiagnosticsReadScope]);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const policyEngine = yield* PolicyEngineV2.PolicyEngineV2;
      const body = yield* parseJsonBody(request).pipe(Effect.result);
      if (Result.isFailure(body)) {
        return yield* badRequestJson("invalid_json", body.failure);
      }
      const decoded = yield* decodePolicyEval(body.success).pipe(Effect.result);
      if (Result.isFailure(decoded)) {
        return yield* badRequestJson("invalid_payload", "Policy evaluation payload is invalid.");
      }
      const result = yield* policyEngine.evaluate(decoded.success);
      return yield* jsonResponse(result, 200);
    }),
  ),
);

const breakerGetRoute = HttpRouter.add(
  "GET",
  "/api/governance/circuit-breakers/:scopeKind/:scopeId",
  withAuthErrorResponse(
    Effect.gen(function* () {
      yield* authenticateWithScopes([AuthDiagnosticsReadScope]);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = Option.getOrUndefined(requestUrl(request));
      const parts = url?.pathname.split("/").filter(Boolean) ?? [];
      const rawKind = parts[3];
      const scopeId = parts[4];
      const decodedKind = yield* decodeScopeKind(rawKind).pipe(Effect.result);
      if (Result.isFailure(decodedKind) || !scopeId) {
        return yield* badRequestJson("invalid_scope_params", "Invalid circuit breaker scope path.");
      }
      const breaker = yield* CircuitBreakerService.CircuitBreakerService;
      const result = yield* breaker
        .getState(decodedKind.success, decodeURIComponent(scopeId))
        .pipe(Effect.catch((error) => failEnvironmentInternal("internal_error", error)));
      return yield* jsonResponse(result, 200);
    }),
  ),
);

const breakerUpsertRoute = HttpRouter.add(
  "PUT",
  "/api/governance/circuit-breakers",
  withAuthErrorResponse(
    Effect.gen(function* () {
      yield* authenticateWithScopes([AuthSettingsWriteScope]);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const body = yield* parseJsonBody(request).pipe(Effect.result);
      if (Result.isFailure(body)) {
        return yield* badRequestJson("invalid_json", body.failure);
      }
      const decoded = yield* decodeBreakerPolicy(body.success).pipe(Effect.result);
      if (Result.isFailure(decoded)) {
        return yield* badRequestJson(
          "invalid_payload",
          "Circuit breaker policy payload is invalid.",
        );
      }
      const breaker = yield* CircuitBreakerService.CircuitBreakerService;
      const saved = yield* breaker
        .upsertPolicy(decoded.success)
        .pipe(Effect.catch((error) => failEnvironmentInternal("internal_error", error)));
      return yield* jsonResponse(saved, 200);
    }),
  ),
);

const breakerResetRoute = HttpRouter.add(
  "POST",
  "/api/governance/circuit-breakers/reset",
  withAuthErrorResponse(
    Effect.gen(function* () {
      const session = yield* authenticateWithScopes([AuthOrchestrationOperateScope]);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const body = yield* parseJsonBody(request).pipe(Effect.result);
      if (Result.isFailure(body)) {
        return yield* badRequestJson("invalid_json", body.failure);
      }
      const decoded = yield* decodeBreakerReset({
        ...(typeof body.success === "object" && body.success !== null ? body.success : {}),
        actorId: session.sessionId,
      }).pipe(Effect.result);
      if (Result.isFailure(decoded)) {
        return yield* badRequestJson(
          "invalid_payload",
          "Circuit breaker reset payload is invalid.",
        );
      }
      const breaker = yield* CircuitBreakerService.CircuitBreakerService;
      const outcome = yield* breaker.reset(decoded.success).pipe(Effect.result);
      if (Result.isFailure(outcome)) {
        if (outcome.failure._tag === "CircuitBreakerResetForbiddenError") {
          return yield* forbiddenJson("human_reset_required", outcome.failure.message);
        }
        return yield* failEnvironmentInternal("internal_error", outcome.failure);
      }
      return yield* jsonResponse(outcome.success, 200);
    }),
  ),
);

const worktreeLeasesRoute = HttpRouter.add(
  "GET",
  "/api/governance/worktree-leases",
  withAuthErrorResponse(
    Effect.gen(function* () {
      yield* authenticateWithScopes([AuthDiagnosticsReadScope]);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = Option.getOrUndefined(requestUrl(request));
      const statusParam = url?.searchParams.get("status");
      let statusFilter: WorktreeLeaseStatus | undefined;
      if (statusParam !== null && statusParam !== undefined) {
        const decodedStatus = yield* decodeLeaseStatus(statusParam).pipe(Effect.result);
        if (Result.isFailure(decodedStatus)) {
          return yield* badRequestJson("invalid_status", "Invalid worktree lease status filter.");
        }
        statusFilter = decodedStatus.success;
      }
      const service = yield* WorktreeRuntimeService.WorktreeRuntimeService;
      const leases = yield* service
        .listLeases(statusFilter)
        .pipe(Effect.catch((error) => failEnvironmentInternal("internal_error", error)));
      return yield* jsonResponse({ leases }, 200);
    }),
  ),
);

export const layer = Layer.mergeAll(
  auditQueryRoute,
  auditVerifyRoute,
  policyEvaluateRoute,
  breakerGetRoute,
  breakerUpsertRoute,
  breakerResetRoute,
  worktreeLeasesRoute,
);
