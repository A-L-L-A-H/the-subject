import {
  AuthAccessReadScope,
  AuthDiagnosticsReadScope,
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  EnvironmentHttpApi,
  EnvironmentOperationForbiddenError,
} from "@thesubject/contracts";
import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import {
  annotateEnvironmentRequest,
  failEnvironmentInternal,
  requireEnvironmentScope,
} from "../auth/http.ts";
import { traceLocalHandlerWork } from "../cloud/traceRelayRequest.ts";
import * as CircuitBreakerService from "../usage/CircuitBreakerService.ts";
import * as WorktreeRuntimeService from "../workspace/WorktreeRuntimeService.ts";
import * as AuditSinkService from "./AuditSinkService.ts";
import * as PolicyEngineV2 from "./PolicyEngineV2.ts";

const failHumanResetRequired = Effect.currentParentSpan.pipe(
  Effect.map((span) => span.traceId),
  Effect.orElseSucceed(() => "unavailable"),
  Effect.flatMap((traceId) =>
    Effect.fail(
      new EnvironmentOperationForbiddenError({
        code: "operation_forbidden",
        reason: "human_reset_required",
        traceId,
      }),
    ),
  ),
);

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "governance",
  Effect.fnUntraced(function* (handlers) {
    const auditSink = yield* AuditSinkService.AuditSinkService;
    const policyEngine = yield* PolicyEngineV2.PolicyEngineV2;
    const breaker = yield* CircuitBreakerService.CircuitBreakerService;
    const worktrees = yield* WorktreeRuntimeService.WorktreeRuntimeService;

    return handlers
      .handle(
        "auditQuery",
        Effect.fn("environment.governance.auditQuery")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* requireEnvironmentScope(AuthDiagnosticsReadScope);
          yield* requireEnvironmentScope(AuthAccessReadScope);
          return yield* auditSink.query(args.query).pipe(
            traceLocalHandlerWork,
            Effect.catch((error) => failEnvironmentInternal("internal_error", error)),
          );
        }),
      )
      .handle(
        "auditVerify",
        Effect.fn("environment.governance.auditVerify")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* requireEnvironmentScope(AuthDiagnosticsReadScope);
          return yield* auditSink.verifyChain().pipe(
            traceLocalHandlerWork,
            Effect.catch((error) => failEnvironmentInternal("internal_error", error)),
          );
        }),
      )
      .handle(
        "policyEvaluate",
        Effect.fn("environment.governance.policyEvaluate")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* requireEnvironmentScope(AuthDiagnosticsReadScope);
          return yield* policyEngine.evaluate(args.payload).pipe(traceLocalHandlerWork);
        }),
      )
      .handle(
        "breakerGet",
        Effect.fn("environment.governance.breakerGet")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* requireEnvironmentScope(AuthDiagnosticsReadScope);
          return yield* breaker.getState(args.params.scopeKind, args.params.scopeId).pipe(
            traceLocalHandlerWork,
            Effect.catch((error) => failEnvironmentInternal("internal_error", error)),
          );
        }),
      )
      .handle(
        "breakerUpsert",
        Effect.fn("environment.governance.breakerUpsert")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* requireEnvironmentScope(AuthSettingsWriteScope);
          return yield* breaker.upsertPolicy(args.payload).pipe(
            traceLocalHandlerWork,
            Effect.catch((error) => failEnvironmentInternal("internal_error", error)),
          );
        }),
      )
      .handle(
        "breakerReset",
        Effect.fn("environment.governance.breakerReset")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          const session = yield* requireEnvironmentScope(AuthOrchestrationOperateScope);
          return yield* breaker
            .reset({
              ...args.payload,
              actorId: session.sessionId,
            })
            .pipe(
              traceLocalHandlerWork,
              Effect.catchTags({
                CircuitBreakerResetForbiddenError: () => failHumanResetRequired,
                CircuitBreakerPersistenceError: (error) =>
                  failEnvironmentInternal("internal_error", error),
              }),
            );
        }),
      )
      .handle(
        "worktreeLeases",
        Effect.fn("environment.governance.worktreeLeases")(function* (args) {
          yield* annotateEnvironmentRequest(args.endpoint.name);
          yield* requireEnvironmentScope(AuthDiagnosticsReadScope);
          const leases = yield* worktrees.listLeases(args.query.status).pipe(
            traceLocalHandlerWork,
            Effect.catch((error) => failEnvironmentInternal("internal_error", error)),
          );
          return { leases };
        }),
      );
  }),
);
