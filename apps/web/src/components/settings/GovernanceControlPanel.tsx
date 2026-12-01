import {
  type CircuitBreakerStatusView,
  evaluateGovernancePolicy,
  fetchCircuitBreakerState,
  fetchGovernanceAudit,
  fetchWorktreeRuntimeLeases,
  resetCircuitBreaker,
  upsertCircuitBreakerPolicy,
  verifyGovernanceAuditChain,
} from "@thesubject/client-runtime/state/governance";
import {
  type AuditQueryResult,
  type AuditVerifyResult,
  AuthAccessReadScope,
  AuthDiagnosticsReadScope,
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type CircuitBreakerEvaluationResult,
  type CircuitBreakerOnTripAction,
  type CircuitBreakerScopeKind,
  type EnvironmentId,
  type PolicyDecision,
  type PolicyEvaluationResult,
  type PolicyRiskTier,
  type PolicyToolKind,
  type WorktreeLeaseStatus,
  type WorktreeRuntimeLease,
} from "@thesubject/contracts";
import {
  EmptyZineState,
  KeycapHint,
  PaneFrame,
  SectionStamp,
  StatusBanner,
} from "@thesubject/design-ui";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import * as Option from "effect/Option";
import { AtomRegistry } from "effect/reactivity";
import { useState } from "react";
import { T, useGT, useMessages } from "gt-react";
import { connectionAtomRuntime } from "~/connection/runtime";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useEnvironmentScope, usePreparedConnection } from "~/state/session";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { RefreshIcon } from "../ui/refresh-icon";
import {
  formatGovernanceError,
  formatPortRange,
  type GovernanceErrorBannerModel,
  resolveBreakerTone,
  resolveGovernancePermissions,
  validateBreakerPolicyForm,
  validateBreakerResetForm,
  validatePolicyEvaluationForm,
} from "./GovernanceControlPanel.logic";

type FilterDecision = PolicyDecision | "all";
type FilterRiskTier = PolicyRiskTier | "all";
type FilterLeaseStatus = WorktreeLeaseStatus | "all";

function runGovernanceEffect<A, E>(effect: Effect.Effect<A, E, HttpClient.HttpClient>): Promise<A> {
  return Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, connectionAtomRuntime).pipe(
      Effect.flatMap((context) => Effect.provide(effect, context)),
    ),
  );
}

export function GovernanceControlPanel(props: { environmentId: EnvironmentId | null }) {
  const gt = useGT();
  const m = useMessages();
  const connection = Option.getOrNull(usePreparedConnection(props.environmentId));

  const canReadDiagnostics = useEnvironmentScope(props.environmentId, AuthDiagnosticsReadScope);
  const canReadAccess = useEnvironmentScope(props.environmentId, AuthAccessReadScope);
  const canWriteSettings = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const canOperateOrchestration = useEnvironmentScope(
    props.environmentId,
    AuthOrchestrationOperateScope,
  );

  const permissions = resolveGovernancePermissions({
    canReadDiagnostics,
    canReadAccess,
    canWriteSettings,
    canOperateOrchestration,
  });

  const [bannerError, setBannerError] = useState<GovernanceErrorBannerModel | null>(null);

  const [auditThreadFilter, setAuditThreadFilter] = useState("");
  const [auditDecisionFilter, setAuditDecisionFilter] = useState<FilterDecision>("all");
  const [auditRiskFilter, setAuditRiskFilter] = useState<FilterRiskTier>("all");
  const [auditResult, setAuditResult] = useState<AuditQueryResult | null>(null);
  const [auditVerify, setAuditVerify] = useState<AuditVerifyResult | null>(null);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [isVerifyingAudit, setIsVerifyingAudit] = useState(false);

  const [evalActorId, setEvalActorId] = useState("operator");
  const [evalThreadId, setEvalThreadId] = useState("");
  const [evalToolKind, setEvalToolKind] = useState<PolicyToolKind>("shell");
  const [evalTarget, setEvalTarget] = useState("git status");
  const [evalResult, setEvalResult] = useState<PolicyEvaluationResult | null>(null);
  const [isEvaluatingPolicy, setIsEvaluatingPolicy] = useState(false);

  const [breakerScopeKind, setBreakerScopeKind] = useState<CircuitBreakerScopeKind>("thread");
  const [breakerScopeId, setBreakerScopeId] = useState("default-thread");
  const [breakerResetThreadId, setBreakerResetThreadId] = useState("default-thread");
  const [breakerMaxTurns, setBreakerMaxTurns] = useState("24");
  const [breakerMaxUsd, setBreakerMaxUsd] = useState("5.00");
  const [breakerMaxFailures, setBreakerMaxFailures] = useState("3");
  const [breakerOnTripAction, setBreakerOnTripAction] =
    useState<CircuitBreakerOnTripAction>("pause");
  const [breakerResetReason, setBreakerResetReason] = useState("");
  const [breakerStatus, setBreakerStatus] = useState<CircuitBreakerStatusView | null>(null);
  const [breakerResetOutcome, setBreakerResetOutcome] =
    useState<CircuitBreakerEvaluationResult | null>(null);
  const [isLoadingBreaker, setIsLoadingBreaker] = useState(false);
  const [isSavingBreaker, setIsSavingBreaker] = useState(false);
  const [isResettingBreaker, setIsResettingBreaker] = useState(false);

  const [leaseFilter, setLeaseFilter] = useState<FilterLeaseStatus>("active");
  const [leases, setLeases] = useState<ReadonlyArray<WorktreeRuntimeLease> | null>(null);
  const [isLoadingLeases, setIsLoadingLeases] = useState(false);

  const runGovernanceAction = async (
    setPending: (pending: boolean) => void,
    action: () => Promise<void>,
  ) => {
    setPending(true);
    setBannerError(null);
    try {
      await action();
      setPending(false);
    } catch (error) {
      setBannerError(formatGovernanceError(error, m));
      setPending(false);
    }
  };

  const handleLoadAudit = async () => {
    if (!connection || !permissions.canReadAudit || isLoadingAudit) return;
    await runGovernanceAction(setIsLoadingAudit, async () => {
      const result = await runGovernanceEffect(
        fetchGovernanceAudit(connection, {
          limit: 25,
          ...(auditThreadFilter.trim() ? { threadId: auditThreadFilter.trim() } : {}),
          ...(auditDecisionFilter !== "all" ? { decision: auditDecisionFilter } : {}),
          ...(auditRiskFilter !== "all" ? { riskTier: auditRiskFilter } : {}),
        }),
      );
      setAuditResult(result);
    });
  };

  const handleVerifyAudit = async () => {
    if (!connection || !permissions.canVerifyAudit || isVerifyingAudit) return;
    await runGovernanceAction(setIsVerifyingAudit, async () => {
      const verified = await runGovernanceEffect(verifyGovernanceAuditChain(connection));
      setAuditVerify(verified);
    });
  };

  const handleEvaluatePolicy = async () => {
    if (!connection || !permissions.canEvaluatePolicy || isEvaluatingPolicy) return;
    const validation = validatePolicyEvaluationForm(
      {
        actorId: evalActorId,
        threadId: evalThreadId,
        toolKind: evalToolKind,
        target: evalTarget,
      },
      m,
    );
    if (!validation.ok) {
      setBannerError({
        tone: "warning",
        isOffline: false,
        title: gt("Invalid policy input"),
        message: validation.message,
      });
      return;
    }
    await runGovernanceAction(setIsEvaluatingPolicy, async () => {
      const evaluated = await runGovernanceEffect(
        evaluateGovernancePolicy(connection, validation.value),
      );
      setEvalResult(evaluated);
    });
  };

  const handleInspectBreaker = async () => {
    const scopeId = breakerScopeId.trim();
    if (!connection || !permissions.canReadBreaker || !scopeId || isLoadingBreaker) {
      if (!scopeId) {
        setBannerError({
          tone: "warning",
          isOffline: false,
          title: gt("Scope ID required"),
          message: gt("Enter a thread or workflow scope ID to inspect its circuit breaker."),
        });
      }
      return;
    }
    await runGovernanceAction(setIsLoadingBreaker, async () => {
      const status = await runGovernanceEffect(
        fetchCircuitBreakerState(connection, breakerScopeKind, scopeId),
      );
      setBreakerStatus(status);
      if (status.policy) {
        setBreakerMaxTurns(String(status.policy.maxTurns));
        setBreakerMaxUsd(String(status.policy.maxEstimatedUsd));
        setBreakerMaxFailures(String(status.policy.maxIdenticalFailures));
        setBreakerOnTripAction(status.policy.onTripAction);
      }
    });
  };

  const handleSaveBreakerPolicy = async () => {
    if (!connection || !permissions.canWriteBreakerPolicy || isSavingBreaker) return;
    const validation = validateBreakerPolicyForm(
      {
        scopeKind: breakerScopeKind,
        scopeId: breakerScopeId,
        maxTurns: breakerMaxTurns,
        maxEstimatedUsd: breakerMaxUsd,
        maxIdenticalFailures: breakerMaxFailures,
        onTripAction: breakerOnTripAction,
      },
      m,
    );
    if (!validation.ok) {
      setBannerError({
        tone: "warning",
        isOffline: false,
        title: gt("Invalid breaker budget"),
        message: validation.message,
      });
      return;
    }
    await runGovernanceAction(setIsSavingBreaker, async () => {
      await runGovernanceEffect(upsertCircuitBreakerPolicy(connection, validation.value));
      const refreshed = await runGovernanceEffect(
        fetchCircuitBreakerState(connection, validation.value.scopeKind, validation.value.scopeId),
      );
      setBreakerStatus(refreshed);
    });
  };

  const handleResetBreaker = async () => {
    if (!connection || !permissions.canResetBreaker || isResettingBreaker) return;
    const validation = validateBreakerResetForm(
      {
        scopeKind: breakerScopeKind,
        scopeId: breakerScopeId,
        threadId: breakerResetThreadId,
        reason: breakerResetReason,
      },
      m,
    );
    if (!validation.ok) {
      setBannerError({
        tone: "warning",
        isOffline: false,
        title: gt("Invalid human reset"),
        message: validation.message,
      });
      return;
    }
    await runGovernanceAction(setIsResettingBreaker, async () => {
      const outcome = await runGovernanceEffect(resetCircuitBreaker(connection, validation.value));
      setBreakerResetOutcome(outcome);
      if (permissions.canReadBreaker) {
        const refreshed = await runGovernanceEffect(
          fetchCircuitBreakerState(
            connection,
            validation.value.scopeKind,
            validation.value.scopeId,
          ),
        );
        setBreakerStatus(refreshed);
      }
    });
  };

  const handleLoadLeases = async () => {
    if (!connection || !permissions.canReadWorktreeLeases || isLoadingLeases) return;
    await runGovernanceAction(setIsLoadingLeases, async () => {
      const nextLeases = await runGovernanceEffect(
        fetchWorktreeRuntimeLeases(connection, leaseFilter === "all" ? undefined : leaseFilter),
      );
      setLeases(nextLeases);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionStamp index="07" label={gt("Governance & Isolation Control")} />
        <KeycapHint keys="SHA-256 · F1/F4/F6" />
      </div>

      {!connection ? (
        <StatusBanner
          tone="warning"
          title={gt("Environment disconnected")}
          message={gt("No active HTTP credential is available for this environment.")}
          recoveryHint={gt("Reconnect or select an online environment to run governance actions.")}
        />
      ) : null}

      {bannerError ? (
        <StatusBanner
          tone={bannerError.tone}
          title={bannerError.title}
          message={bannerError.message}
          recoveryHint={bannerError.recoveryHint}
        />
      ) : null}

      <PaneFrame
        title={gt("Audit Chain & Hash Verification (F4)")}
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={!connection || !permissions.canReadAudit || isLoadingAudit}
              onClick={() => void handleLoadAudit()}
            >
              <RefreshIcon refreshing={isLoadingAudit} />
              <span>{isLoadingAudit ? gt("Loading…") : gt("Query Audit")}</span>
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={!connection || !permissions.canVerifyAudit || isVerifyingAudit}
              onClick={() => void handleVerifyAudit()}
            >
              {isVerifyingAudit ? gt("Verifying…") : gt("Verify SHA-256 Chain")}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 p-3 sm:p-4">
          {!permissions.canReadAudit ? (
            <StatusBanner
              tone="info"
              title={gt("Audit read requires elevated scope")}
              message={gt(
                "Current session lacks access:read alongside diagnostics:read for raw audit listing.",
              )}
              recoveryHint={gt(
                "You can still verify SHA-256 chain integrity when diagnostics:read is granted.",
              )}
            />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="gov-audit-thread">{gt("Thread ID filter")}</Label>
              <Input
                id="gov-audit-thread"
                size="sm"
                value={auditThreadFilter}
                onChange={(e) => setAuditThreadFilter(e.target.value)}
                placeholder={gt("All threads")}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-audit-decision">{gt("Decision")}</Label>
              <Select
                value={auditDecisionFilter}
                onValueChange={(value) => {
                  if (value) setAuditDecisionFilter(value as FilterDecision);
                }}
              >
                <SelectTrigger id="gov-audit-decision" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="all">{gt("All decisions")}</SelectItem>
                  <SelectItem value="allow">allow</SelectItem>
                  <SelectItem value="deny">deny</SelectItem>
                  <SelectItem value="escalate">escalate</SelectItem>
                </SelectPopup>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-audit-risk">{gt("Risk Tier")}</Label>
              <Select
                value={auditRiskFilter}
                onValueChange={(value) => {
                  if (value) setAuditRiskFilter(value as FilterRiskTier);
                }}
              >
                <SelectTrigger id="gov-audit-risk" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="all">{gt("All risk tiers")}</SelectItem>
                  <SelectItem value="low">low</SelectItem>
                  <SelectItem value="medium">medium</SelectItem>
                  <SelectItem value="high">high</SelectItem>
                  <SelectItem value="critical">critical</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          </div>

          {auditVerify ? (
            <StatusBanner
              tone={auditVerify.valid ? "success" : "error"}
              title={
                auditVerify.valid
                  ? gt("SHA-256 chain intact")
                  : gt("Audit hash chain verification failed")
              }
              message={
                auditVerify.valid
                  ? gt("Verified {count} immutable ledger entries.", {
                      count: auditVerify.checkedCount,
                    })
                  : gt("Broken link detected at sequence #{seq}: {reason}", {
                      seq: auditVerify.brokenAtSeq ?? "?",
                      reason: auditVerify.reason ?? gt("Hash mismatch"),
                    })
              }
            />
          ) : null}

          {auditResult === null ? (
            <EmptyZineState
              stampIndex="07-A"
              stampLabel={gt("Audit Ledger")}
              title={gt("Audit ledger ready")}
              description={gt(
                "Query redacted policy events and verify their cryptographic SHA-256 chain from SQLite Migration #121.",
              )}
              action={
                <Button
                  size="sm"
                  disabled={!connection || !permissions.canReadAudit || isLoadingAudit}
                  onClick={() => void handleLoadAudit()}
                >
                  <T>Load Audit Events</T>
                </Button>
              }
            />
          ) : auditResult.entries.length === 0 ? (
            <EmptyZineState
              stampIndex="07-A"
              stampLabel={gt("No Matches")}
              title={gt("No audit entries match current filters")}
              description={gt("Try clearing the thread ID, decision, or risk tier filter.")}
            />
          ) : (
            <div className="overflow-x-auto border border-border/70">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border/70 bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-mono">#</th>
                    <th className="px-3 py-2">{gt("Decision")}</th>
                    <th className="px-3 py-2">{gt("Risk")}</th>
                    <th className="px-3 py-2">{gt("Tool")}</th>
                    <th className="px-3 py-2">{gt("Redacted Target")}</th>
                    <th className="px-3 py-2 font-mono">{gt("SHA-256")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {auditResult.entries.map((entry) => (
                    <tr key={entry.seq}>
                      <td className="px-3 py-2 font-mono">{entry.seq}</td>
                      <td className="px-3 py-2 font-mono font-medium">{entry.decision}</td>
                      <td className="px-3 py-2 font-mono">{entry.riskTier}</td>
                      <td className="px-3 py-2 font-mono">{entry.toolKind}</td>
                      <td className="max-w-xs truncate px-3 py-2 font-mono">
                        {entry.redactedTarget}
                      </td>
                      <td className="px-3 py-2 font-mono text-muted-foreground">
                        {entry.entrySha256.slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </PaneFrame>

      <PaneFrame
        title={gt("Policy-as-Code Evaluator (F4)")}
        headerAction={
          <Button
            size="xs"
            disabled={!connection || !permissions.canEvaluatePolicy || isEvaluatingPolicy}
            onClick={() => void handleEvaluatePolicy()}
          >
            {isEvaluatingPolicy ? gt("Evaluating…") : gt("Evaluate Policy")}
          </Button>
        }
      >
        <div className="space-y-3 p-3 sm:p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="gov-eval-actor">{gt("Actor ID")}</Label>
              <Input
                id="gov-eval-actor"
                size="sm"
                value={evalActorId}
                onChange={(e) => setEvalActorId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-eval-thread">{gt("Thread ID (optional)")}</Label>
              <Input
                id="gov-eval-thread"
                size="sm"
                value={evalThreadId}
                onChange={(e) => setEvalThreadId(e.target.value)}
                placeholder="thread-..."
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-eval-tool">{gt("Tool Kind")}</Label>
              <Select
                value={evalToolKind}
                onValueChange={(value) => {
                  if (value) setEvalToolKind(value as PolicyToolKind);
                }}
              >
                <SelectTrigger id="gov-eval-tool" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="shell">shell</SelectItem>
                  <SelectItem value="fs_write">fs_write</SelectItem>
                  <SelectItem value="fs_read">fs_read</SelectItem>
                  <SelectItem value="mcp">mcp</SelectItem>
                  <SelectItem value="git_push">git_push</SelectItem>
                </SelectPopup>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-eval-target">{gt("Target")}</Label>
              <Input
                id="gov-eval-target"
                size="sm"
                value={evalTarget}
                onChange={(e) => setEvalTarget(e.target.value)}
                placeholder={gt("rm -rf / or path")}
              />
            </div>
          </div>

          {evalResult ? (
            <StatusBanner
              tone={
                evalResult.decision === "allow"
                  ? "success"
                  : evalResult.decision === "deny"
                    ? "error"
                    : "warning"
              }
              title={gt("Decision: {decision} ({riskTier})", {
                decision: evalResult.decision.toUpperCase(),
                riskTier: evalResult.riskTier,
              })}
              message={evalResult.reason}
              recoveryHint={gt("Matched rule: {rule}", { rule: evalResult.matchedRule })}
            />
          ) : null}
        </div>
      </PaneFrame>

      <PaneFrame
        title={gt("Circuit Breaker & Spend Guardrails (F6)")}
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={!connection || !permissions.canReadBreaker || isLoadingBreaker}
              onClick={() => void handleInspectBreaker()}
            >
              <RefreshIcon refreshing={isLoadingBreaker} />
              <span>{isLoadingBreaker ? gt("Checking…") : gt("Inspect Breaker")}</span>
            </Button>
            <Button
              size="xs"
              disabled={!connection || !permissions.canWriteBreakerPolicy || isSavingBreaker}
              onClick={() => void handleSaveBreakerPolicy()}
            >
              {isSavingBreaker ? gt("Saving…") : gt("Save Policy")}
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={!connection || !permissions.canResetBreaker || isResettingBreaker}
              onClick={() => void handleResetBreaker()}
            >
              {isResettingBreaker ? gt("Resetting…") : gt("Human Reset")}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 p-3 sm:p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="gov-cb-kind">{gt("Scope Kind")}</Label>
              <Select
                value={breakerScopeKind}
                onValueChange={(value) => {
                  if (value) setBreakerScopeKind(value as CircuitBreakerScopeKind);
                }}
              >
                <SelectTrigger id="gov-cb-kind" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="thread">thread</SelectItem>
                  <SelectItem value="workflow">workflow</SelectItem>
                </SelectPopup>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-cb-scope">{gt("Scope ID")}</Label>
              <Input
                id="gov-cb-scope"
                size="sm"
                value={breakerScopeId}
                onChange={(e) => setBreakerScopeId(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-cb-thread">{gt("Reset Thread ID")}</Label>
              <Input
                id="gov-cb-thread"
                size="sm"
                value={breakerResetThreadId}
                onChange={(e) => setBreakerResetThreadId(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="gov-cb-turns">{gt("Max Turns")}</Label>
              <Input
                id="gov-cb-turns"
                type="number"
                size="sm"
                value={breakerMaxTurns}
                onChange={(e) => setBreakerMaxTurns(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-cb-usd">{gt("Max Estimated USD")}</Label>
              <Input
                id="gov-cb-usd"
                type="number"
                step="0.25"
                size="sm"
                value={breakerMaxUsd}
                onChange={(e) => setBreakerMaxUsd(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-cb-streak">{gt("Max Identical Failures")}</Label>
              <Input
                id="gov-cb-streak"
                type="number"
                size="sm"
                value={breakerMaxFailures}
                onChange={(e) => setBreakerMaxFailures(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gov-cb-action">{gt("On Trip Action")}</Label>
              <Select
                value={breakerOnTripAction}
                onValueChange={(value) => {
                  if (value) setBreakerOnTripAction(value as CircuitBreakerOnTripAction);
                }}
              >
                <SelectTrigger id="gov-cb-action" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="pause">pause</SelectItem>
                  <SelectItem value="downgrade_local">downgrade_local</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="gov-cb-reason">{gt("Human Reset Reason (optional)")}</Label>
            <Input
              id="gov-cb-reason"
              size="sm"
              value={breakerResetReason}
              onChange={(e) => setBreakerResetReason(e.target.value)}
              placeholder={gt("Operator verified budget increase and root cause.")}
            />
          </div>

          {!permissions.canWriteBreakerPolicy || !permissions.canResetBreaker ? (
            <StatusBanner
              tone="info"
              title={gt("Write scopes enforced server-side")}
              message={gt(
                "Policy updates require settings:write and human reset requires orchestration:operate.",
              )}
            />
          ) : null}

          {breakerResetOutcome ? (
            <StatusBanner
              tone={resolveBreakerTone(breakerResetOutcome.state)}
              title={gt("Human reset applied: {state}", {
                state: breakerResetOutcome.state,
              })}
              message={
                breakerResetOutcome.reason ?? gt("Counters cleared and scope returned to CLOSED.")
              }
            />
          ) : null}

          {breakerStatus ? (
            <div className="space-y-2 border border-border/70 p-3 text-xs">
              <StatusBanner
                tone={resolveBreakerTone(breakerStatus.evaluation.state)}
                title={gt("State: {state}", { state: breakerStatus.evaluation.state })}
                message={gt("Turns: {turns} · Estimated USD: ${usd} · Failure Streak: {streak}", {
                  turns: breakerStatus.evaluation.turnsUsed,
                  usd: breakerStatus.evaluation.estimatedUsdUsed.toFixed(4),
                  streak: breakerStatus.evaluation.identicalFailureStreak,
                })}
                recoveryHint={breakerStatus.evaluation.reason ?? undefined}
              />
              {breakerStatus.recentEvents.length > 0 ? (
                <div className="space-y-1 font-mono text-2xs text-muted-foreground">
                  {breakerStatus.recentEvents.slice(0, 5).map((event) => (
                    <div key={event.eventId} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {event.prevState} → {event.nextState}
                      </span>
                      <span className="truncate">{event.reason}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </PaneFrame>

      <PaneFrame
        title={gt("Isolated Worktree Runtime Leases (F1)")}
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={leaseFilter}
              onValueChange={(value) => {
                if (value) setLeaseFilter(value as FilterLeaseStatus);
              }}
            >
              <SelectTrigger size="xs" aria-label={gt("Lease status filter")}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="all">{gt("All leases")}</SelectItem>
                <SelectItem value="active">active</SelectItem>
                <SelectItem value="released">released</SelectItem>
                <SelectItem value="orphaned">orphaned</SelectItem>
              </SelectPopup>
            </Select>
            <Button
              size="xs"
              variant="outline"
              disabled={!connection || !permissions.canReadWorktreeLeases || isLoadingLeases}
              onClick={() => void handleLoadLeases()}
            >
              <RefreshIcon refreshing={isLoadingLeases} />
              <span>{isLoadingLeases ? gt("Loading…") : gt("Load Leases")}</span>
            </Button>
          </div>
        }
      >
        <div className="p-3 sm:p-4">
          {leases === null ? (
            <EmptyZineState
              stampIndex="07-B"
              stampLabel={gt("Worktree Runtime")}
              title={gt("Worktree runtime leases ready")}
              description={gt(
                "Inspect reserved ephemeral port ranges and environment hashes allocated per isolated thread worktree.",
              )}
              action={
                <Button
                  size="sm"
                  disabled={!connection || !permissions.canReadWorktreeLeases || isLoadingLeases}
                  onClick={() => void handleLoadLeases()}
                >
                  <T>Fetch Leases</T>
                </Button>
              }
            />
          ) : leases.length === 0 ? (
            <EmptyZineState
              stampIndex="07-B"
              stampLabel={gt("No Leases")}
              title={gt("No worktree leases found")}
              description={gt("No runtime leases match the selected status filter.")}
            />
          ) : (
            <div className="overflow-x-auto border border-border/70">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border/70 bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">{gt("Worktree")}</th>
                    <th className="px-3 py-2">{gt("Thread")}</th>
                    <th className="px-3 py-2 font-mono">{gt("Ports")}</th>
                    <th className="px-3 py-2 font-mono">{gt("Status")}</th>
                    <th className="px-3 py-2 font-mono">{gt("Env Hash")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {leases.map((lease) => (
                    <tr key={lease.worktreeId}>
                      <td className="px-3 py-2 font-mono">{lease.worktreeId}</td>
                      <td className="px-3 py-2 font-mono">{lease.threadId}</td>
                      <td className="px-3 py-2 font-mono">
                        {formatPortRange(lease.portBase, lease.portCount)}
                      </td>
                      <td className="px-3 py-2 font-mono font-medium">{lease.status}</td>
                      <td className="px-3 py-2 font-mono text-muted-foreground">
                        {lease.envHash.slice(0, 12)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </PaneFrame>
    </div>
  );
}
