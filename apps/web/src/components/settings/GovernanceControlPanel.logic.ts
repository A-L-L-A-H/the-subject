import { isGovernanceClientError } from "@thesubject/client-runtime/governance";
import type {
  CircuitBreakerOnTripAction,
  CircuitBreakerPolicyInput,
  CircuitBreakerScopeKind,
  CircuitBreakerState,
  PolicyEvaluationInput,
  PolicyToolKind,
} from "@thesubject/contracts";
import { msg } from "gt-react";
import { m as defaultMessageResolver, type MessageResolver } from "../../i18n/messages";

export interface GovernanceScopeFlags {
  readonly canReadDiagnostics: boolean;
  readonly canReadAccess: boolean;
  readonly canWriteSettings: boolean;
  readonly canOperateOrchestration: boolean;
}

export interface GovernancePermissions {
  readonly canReadAudit: boolean;
  readonly canVerifyAudit: boolean;
  readonly canEvaluatePolicy: boolean;
  readonly canReadBreaker: boolean;
  readonly canWriteBreakerPolicy: boolean;
  readonly canResetBreaker: boolean;
  readonly canReadWorktreeLeases: boolean;
}

export function resolveGovernancePermissions(flags: GovernanceScopeFlags): GovernancePermissions {
  return {
    canReadAudit: flags.canReadDiagnostics && flags.canReadAccess,
    canVerifyAudit: flags.canReadDiagnostics,
    canEvaluatePolicy: flags.canReadDiagnostics,
    canReadBreaker: flags.canReadDiagnostics,
    canWriteBreakerPolicy: flags.canWriteSettings,
    canResetBreaker: flags.canOperateOrchestration,
    canReadWorktreeLeases: flags.canReadDiagnostics,
  };
}

export interface PolicyEvaluationFormInput {
  readonly actorId: string;
  readonly threadId: string;
  readonly toolKind: PolicyToolKind;
  readonly target: string;
}

export type FormValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

export function validatePolicyEvaluationForm(
  form: PolicyEvaluationFormInput,
  resolve: MessageResolver = defaultMessageResolver,
): FormValidationResult<PolicyEvaluationInput> {
  const actorId = form.actorId.trim();
  if (!actorId) {
    return {
      ok: false,
      message: resolve(msg("Actor ID is required to evaluate policy rules.")),
    };
  }
  const target = form.target.trim();
  if (!target) {
    return {
      ok: false,
      message: resolve(msg("Target command, path, or resource is required.")),
    };
  }
  const threadId = form.threadId.trim();
  return {
    ok: true,
    value: {
      actorId,
      toolKind: form.toolKind,
      target,
      ...(threadId ? { threadId } : {}),
    },
  };
}

export interface BreakerPolicyFormInput {
  readonly scopeKind: CircuitBreakerScopeKind;
  readonly scopeId: string;
  readonly maxTurns: string;
  readonly maxEstimatedUsd: string;
  readonly maxIdenticalFailures: string;
  readonly onTripAction: CircuitBreakerOnTripAction;
}

export function validateBreakerPolicyForm(
  form: BreakerPolicyFormInput,
  resolve: MessageResolver = defaultMessageResolver,
): FormValidationResult<CircuitBreakerPolicyInput> {
  const scopeId = form.scopeId.trim();
  if (!scopeId) {
    return {
      ok: false,
      message: resolve(msg("Scope ID is required for circuit breaker policy.")),
    };
  }
  const maxTurns = Number(form.maxTurns);
  if (!Number.isInteger(maxTurns) || maxTurns < 1) {
    return {
      ok: false,
      message: resolve(msg("Max turns must be a positive whole number.")),
    };
  }
  const maxEstimatedUsd = Number(form.maxEstimatedUsd);
  if (!Number.isFinite(maxEstimatedUsd) || maxEstimatedUsd <= 0) {
    return {
      ok: false,
      message: resolve(msg("Max estimated USD budget must be greater than 0.")),
    };
  }
  const maxIdenticalFailures = Number(form.maxIdenticalFailures);
  if (!Number.isInteger(maxIdenticalFailures) || maxIdenticalFailures < 2) {
    return {
      ok: false,
      message: resolve(msg("Max identical failures must be an integer of at least 2.")),
    };
  }
  return {
    ok: true,
    value: {
      scopeKind: form.scopeKind,
      scopeId,
      maxTurns,
      maxEstimatedUsd,
      maxIdenticalFailures,
      onTripAction: form.onTripAction,
    },
  };
}

export interface BreakerResetFormInput {
  readonly scopeKind: CircuitBreakerScopeKind;
  readonly scopeId: string;
  readonly threadId: string;
  readonly reason: string;
}

export function validateBreakerResetForm(
  form: BreakerResetFormInput,
  resolve: MessageResolver = defaultMessageResolver,
): FormValidationResult<{
  readonly scopeKind: CircuitBreakerScopeKind;
  readonly scopeId: string;
  readonly threadId: string;
  readonly reason?: string;
}> {
  const scopeId = form.scopeId.trim();
  if (!scopeId) {
    return {
      ok: false,
      message: resolve(msg("Scope ID is required before issuing a human reset.")),
    };
  }
  const threadId = form.threadId.trim();
  if (!threadId) {
    return {
      ok: false,
      message: resolve(msg("Thread ID is required before issuing a human reset.")),
    };
  }
  const reason = form.reason.trim();
  return {
    ok: true,
    value: {
      scopeKind: form.scopeKind,
      scopeId,
      threadId,
      ...(reason ? { reason } : {}),
    },
  };
}

export interface GovernanceErrorBannerModel {
  readonly tone: "warning" | "error";
  readonly isOffline: boolean;
  readonly title: string;
  readonly message: string;
  readonly recoveryHint?: string;
}

export function formatGovernanceError(
  error: unknown,
  resolve: MessageResolver = defaultMessageResolver,
): GovernanceErrorBannerModel {
  if (isGovernanceClientError(error)) {
    if (error.isOffline) {
      return {
        tone: "warning",
        isOffline: true,
        title: resolve(msg("Environment offline")),
        message: error.detail,
        recoveryHint: resolve(msg("Verify the active environment connection and retry.")),
      };
    }
    if (error.status === 403 && error.requiredScope) {
      return {
        tone: "error",
        isOffline: false,
        title: resolve(msg("Missing environment scope")),
        message: error.detail,
        recoveryHint: resolve(msg("Required scope: {scope}", { scope: error.requiredScope })),
      };
    }
    if (error.status === 403 && error.reason === "human_reset_required") {
      return {
        tone: "error",
        isOffline: false,
        title: resolve(msg("Human reset required")),
        message: error.detail,
        recoveryHint: resolve(msg("Only a human session can reset a tripped circuit breaker.")),
      };
    }
    return {
      tone: "error",
      isOffline: false,
      title: resolve(
        msg("Governance error ({detail})", { detail: String(error.status || error.code) }),
      ),
      message: error.detail,
      ...(error.reason && error.reason !== error.code ? { recoveryHint: error.reason } : {}),
    };
  }
  if (error instanceof Error) {
    return {
      tone: "error",
      isOffline: false,
      title: resolve(msg("Governance request failed")),
      message: error.message,
    };
  }
  return {
    tone: "error",
    isOffline: false,
    title: resolve(msg("Governance request failed")),
    message: String(error),
  };
}

export function formatPortRange(portBase: number, portCount: number): string {
  if (portCount <= 1) {
    return String(portBase);
  }
  return `${portBase}–${portBase + portCount - 1}`;
}

export function resolveBreakerTone(state: CircuitBreakerState): "success" | "warning" | "error" {
  switch (state) {
    case "CLOSED":
      return "success";
    case "WARNING_80PCT":
    case "DEGRADED_LOCAL":
      return "warning";
    case "TRIPPED_PAUSED":
      return "error";
  }
}
