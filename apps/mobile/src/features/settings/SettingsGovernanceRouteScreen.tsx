import {
  type CircuitBreakerStatusView,
  evaluateGovernancePolicy,
  fetchCircuitBreakerState,
  fetchGovernanceAudit,
  fetchWorktreeRuntimeLeases,
  isGovernanceClientError,
  resetCircuitBreaker,
  upsertCircuitBreakerPolicy,
  verifyGovernanceAuditChain,
} from "@thesubject/client-runtime/governance";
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
import type { StaticScreenProps } from "@react-navigation/native";
import * as Option from "effect/Option";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { type MessageResolver } from "../../i18n/messages";
import { useEnvironmentScope, usePreparedConnection } from "../../state/session";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";

type FilterDecision = PolicyDecision | "all";
type FilterRiskTier = PolicyRiskTier | "all";
type FilterLeaseStatus = WorktreeLeaseStatus | "all";

const AUDIT_DECISIONS: ReadonlyArray<FilterDecision> = ["all", "allow", "deny", "escalate"];
const AUDIT_RISK_TIERS: ReadonlyArray<FilterRiskTier> = [
  "all",
  "low",
  "medium",
  "high",
  "critical",
];
const POLICY_TOOL_KINDS: ReadonlyArray<PolicyToolKind> = [
  "shell",
  "fs_write",
  "fs_read",
  "mcp",
  "git_push",
];
const BREAKER_SCOPE_KINDS: ReadonlyArray<CircuitBreakerScopeKind> = ["thread", "workflow"];
const BREAKER_TRIP_ACTIONS: ReadonlyArray<CircuitBreakerOnTripAction> = [
  "pause",
  "downgrade_local",
];
const WORKTREE_LEASE_STATUSES: ReadonlyArray<FilterLeaseStatus> = [
  "all",
  "active",
  "released",
  "orphaned",
];

type SettledGovernanceAction =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown };

async function settleGovernanceAction(
  action: () => Promise<void>,
): Promise<SettledGovernanceAction> {
  try {
    await action();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export function formatGovernanceErrorMessage(error: unknown, resolve: MessageResolver): string {
  if (isGovernanceClientError(error)) {
    if (error.isOffline) {
      return resolve(msg("Environment offline: {detail}", { detail: error.detail }));
    }
    if (error.status === 403 && error.requiredScope) {
      return resolve(
        msg("Missing environment scope ({scope}): {detail}", {
          scope: error.requiredScope,
          detail: error.detail,
        }),
      );
    }
    if (error.status === 403 && error.reason === "human_reset_required") {
      return resolve(
        msg("Human reset required: {detail}", {
          detail: error.detail,
        }),
      );
    }
    return error.detail || error.reason || error.code;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return resolve(msg("Governance request failed."));
}

export function formatPortRange(portBase: number, portCount: number): string {
  if (portCount <= 1) {
    return String(portBase);
  }
  return `${portBase}–${portBase + portCount - 1}`;
}

export function SettingsGovernanceRouteScreen({
  route,
}: StaticScreenProps<{
  readonly environmentId: EnvironmentId;
}>) {
  return (
    <GovernanceDetail key={route.params.environmentId} environmentId={route.params.environmentId} />
  );
}

function GovernanceDetail({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const resolve = useMessages();
  const insets = useSafeAreaInsets();
  const connection = Option.getOrNull(usePreparedConnection(environmentId));

  const canReadDiagnostics = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const canReadAccess = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const canOperateOrchestration = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);

  const canReadAudit = canReadDiagnostics && canReadAccess;
  const canVerifyAudit = canReadDiagnostics;
  const canEvaluatePolicy = canReadDiagnostics;
  const canReadBreaker = canReadDiagnostics;
  const canWriteBreakerPolicy = canWriteSettings;
  const canResetBreaker = canOperateOrchestration;
  const canReadWorktreeLeases = canReadDiagnostics;

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

  const runAction = async (setPending: (pending: boolean) => void, action: () => Promise<void>) => {
    setPending(true);
    setErrorMessage(null);
    const settled = await settleGovernanceAction(action);
    setPending(false);
    if (!settled.ok) {
      setErrorMessage(formatGovernanceErrorMessage(settled.error, resolve));
    }
  };

  const handleLoadAudit = async () => {
    if (!connection || !canReadAudit || isLoadingAudit) return;
    await runAction(setIsLoadingAudit, async () => {
      const nextAudit = await fetchGovernanceAudit(connection, {
        limit: 25,
        ...(auditThreadFilter.trim() ? { threadId: auditThreadFilter.trim() } : {}),
        ...(auditDecisionFilter !== "all" ? { decision: auditDecisionFilter } : {}),
        ...(auditRiskFilter !== "all" ? { riskTier: auditRiskFilter } : {}),
      });
      setAuditResult(nextAudit);
    });
  };

  const handleVerifyAudit = async () => {
    if (!connection || !canVerifyAudit || isVerifyingAudit) return;
    await runAction(setIsVerifyingAudit, async () => {
      const verified = await verifyGovernanceAuditChain(connection);
      setAuditVerify(verified);
    });
  };

  const handleEvaluatePolicy = async () => {
    if (!connection || !canEvaluatePolicy || isEvaluatingPolicy) return;
    const actorId = evalActorId.trim();
    if (!actorId) {
      setErrorMessage(gt("Actor ID is required to evaluate policy rules."));
      return;
    }
    const target = evalTarget.trim();
    if (!target) {
      setErrorMessage(gt("Target command, path, or resource is required."));
      return;
    }
    const threadId = evalThreadId.trim();
    await runAction(setIsEvaluatingPolicy, async () => {
      const evaluated = await evaluateGovernancePolicy(connection, {
        actorId,
        toolKind: evalToolKind,
        target,
        ...(threadId ? { threadId } : {}),
      });
      setEvalResult(evaluated);
    });
  };

  const handleInspectBreaker = async () => {
    if (!connection || !canReadBreaker || isLoadingBreaker) return;
    const scopeId = breakerScopeId.trim();
    if (!scopeId) {
      setErrorMessage(gt("Enter a thread or workflow scope ID to inspect its circuit breaker."));
      return;
    }
    await runAction(setIsLoadingBreaker, async () => {
      const status = await fetchCircuitBreakerState(connection, breakerScopeKind, scopeId);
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
    if (!connection || !canWriteBreakerPolicy || isSavingBreaker) return;
    const scopeId = breakerScopeId.trim();
    if (!scopeId) {
      setErrorMessage(gt("Scope ID is required for circuit breaker policy."));
      return;
    }
    const maxTurns = Number(breakerMaxTurns);
    if (!Number.isInteger(maxTurns) || maxTurns < 1) {
      setErrorMessage(gt("Max turns must be a positive whole number."));
      return;
    }
    const maxEstimatedUsd = Number(breakerMaxUsd);
    if (!Number.isFinite(maxEstimatedUsd) || maxEstimatedUsd <= 0) {
      setErrorMessage(gt("Max estimated USD budget must be greater than 0."));
      return;
    }
    const maxIdenticalFailures = Number(breakerMaxFailures);
    if (!Number.isInteger(maxIdenticalFailures) || maxIdenticalFailures < 2) {
      setErrorMessage(gt("Max identical failures must be an integer of at least 2."));
      return;
    }
    await runAction(setIsSavingBreaker, async () => {
      await upsertCircuitBreakerPolicy(connection, {
        scopeKind: breakerScopeKind,
        scopeId,
        maxTurns,
        maxEstimatedUsd,
        maxIdenticalFailures,
        onTripAction: breakerOnTripAction,
      });
      if (canReadBreaker) {
        const refreshed = await fetchCircuitBreakerState(connection, breakerScopeKind, scopeId);
        setBreakerStatus(refreshed);
      }
    });
  };

  const handleResetBreaker = async () => {
    if (!connection || !canResetBreaker || isResettingBreaker) return;
    const scopeId = breakerScopeId.trim();
    if (!scopeId) {
      setErrorMessage(gt("Scope ID is required before issuing a human reset."));
      return;
    }
    const threadId = breakerResetThreadId.trim();
    if (!threadId) {
      setErrorMessage(gt("Thread ID is required before issuing a human reset."));
      return;
    }
    const reason = breakerResetReason.trim();
    await runAction(setIsResettingBreaker, async () => {
      const outcome = await resetCircuitBreaker(connection, {
        scopeKind: breakerScopeKind,
        scopeId,
        threadId,
        ...(reason ? { reason } : {}),
      });
      setBreakerResetOutcome(outcome);
      if (canReadBreaker) {
        const refreshed = await fetchCircuitBreakerState(connection, breakerScopeKind, scopeId);
        setBreakerStatus(refreshed);
      }
    });
  };

  const handleLoadLeases = async () => {
    if (!connection || !canReadWorktreeLeases || isLoadingLeases) return;
    await runAction(setIsLoadingLeases, async () => {
      const nextLeases = await fetchWorktreeRuntimeLeases(
        connection,
        leaseFilter === "all" ? undefined : leaseFilter,
      );
      setLeases(nextLeases);
    });
  };

  return (
    <SettingsScreen title={gt("Governance & Isolation")}>
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {!connection ? (
          <EmptyState
            title={gt("Environment disconnected")}
            detail={gt(
              "Connect this environment to query the audit ledger, evaluate policies, manage circuit breakers, and inspect worktree leases.",
            )}
          />
        ) : null}

        {errorMessage ? <ErrorBanner message={errorMessage} /> : null}

        <SettingsSection title={gt("Audit Ledger")}>
          <View className="gap-3 p-4">
            {!canReadAudit ? (
              <Notice
                icon="info.circle"
                message={gt(
                  "Querying audit events requires diagnostics:read and access:read. SHA-256 verification requires diagnostics:read.",
                )}
              />
            ) : null}
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Thread ID filter")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Audit thread ID filter")}
                value={auditThreadFilter}
                onChangeText={setAuditThreadFilter}
                placeholder={gt("All threads")}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Decision")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {AUDIT_DECISIONS.map((decision) => (
                  <Chip
                    key={decision}
                    size="small"
                    label={decision === "all" ? gt("All decisions") : decision}
                    selected={auditDecisionFilter === decision}
                    onPress={() => setAuditDecisionFilter(decision)}
                  />
                ))}
              </View>
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Risk Tier")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {AUDIT_RISK_TIERS.map((riskTier) => (
                  <Chip
                    key={riskTier}
                    size="small"
                    label={riskTier === "all" ? gt("All risk tiers") : riskTier}
                    selected={auditRiskFilter === riskTier}
                    onPress={() => setAuditRiskFilter(riskTier)}
                  />
                ))}
              </View>
            </View>
            {auditVerify ? (
              <Notice
                tone={auditVerify.valid ? "default" : "danger"}
                icon={auditVerify.valid ? "checkmark.circle" : "exclamationmark.triangle"}
                message={
                  auditVerify.valid
                    ? gt("SHA-256 chain intact across {count} entries.", {
                        count: auditVerify.checkedCount,
                      })
                    : gt("SHA-256 chain broken at sequence #{seq}: {reason}", {
                        seq: auditVerify.brokenAtSeq ?? "?",
                        reason: auditVerify.reason ?? gt("Hash mismatch"),
                      })
                }
              />
            ) : null}
          </View>
          <ListActionRow
            icon="arrow.clockwise"
            label={isLoadingAudit ? gt("Loading audit events…") : gt("Query Audit")}
            description={gt("Fetch redacted policy decisions from the audit ledger")}
            disabled={!connection || !canReadAudit || isLoadingAudit}
            loading={isLoadingAudit}
            onPress={() => void handleLoadAudit()}
          />
          <View className="border-t border-border-subtle">
            <ListActionRow
              icon={{ ios: "checkmark.shield", android: "lock" }}
              label={isVerifyingAudit ? gt("Verifying chain…") : gt("Verify SHA-256 Chain")}
              description={gt("Validate cryptographic hash links across all audit entries")}
              disabled={!connection || !canVerifyAudit || isVerifyingAudit}
              loading={isVerifyingAudit}
              onPress={() => void handleVerifyAudit()}
            />
          </View>
          {auditResult === null ? (
            <View className="border-t border-border-subtle p-4">
              <EmptyState
                title={gt("Audit ledger ready")}
                detail={gt(
                  "Run a query to inspect recent policy events or verify SHA-256 chain integrity.",
                )}
              />
            </View>
          ) : auditResult.entries.length === 0 ? (
            <View className="border-t border-border-subtle p-4">
              <EmptyState
                title={gt("No audit entries match")}
                detail={gt("Clear or widen the thread ID, decision, or risk tier filters.")}
              />
            </View>
          ) : (
            auditResult.entries.map((entry) => (
              <View key={entry.seq} className="gap-1 border-t border-border-subtle px-4 py-3">
                <View className="flex-row items-center justify-between gap-2">
                  <Text
                    textRole="footnote"
                    className="font-mono font-thesubject-semibold text-foreground"
                  >
                    #{entry.seq} · {entry.decision} · {entry.riskTier}
                  </Text>
                  <Text textRole="caption" className="font-mono text-foreground-muted">
                    {entry.toolKind}
                  </Text>
                </View>
                <Text selectable textRole="footnote" className="font-mono text-foreground">
                  {entry.redactedTarget}
                </Text>
                <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                  {entry.entrySha256.slice(0, 12)}… · {entry.actorId}
                </Text>
              </View>
            ))
          )}
        </SettingsSection>

        <SettingsSection title={gt("Policy-as-Code Evaluator")}>
          <View className="gap-3 p-4">
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Tool Kind")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {POLICY_TOOL_KINDS.map((toolKind) => (
                  <Chip
                    key={toolKind}
                    size="small"
                    label={toolKind}
                    selected={evalToolKind === toolKind}
                    onPress={() => setEvalToolKind(toolKind)}
                  />
                ))}
              </View>
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Actor ID")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Actor ID")}
                value={evalActorId}
                onChangeText={setEvalActorId}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Thread ID (optional)")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Thread ID (optional)")}
                value={evalThreadId}
                onChangeText={setEvalThreadId}
                placeholder="thread-..."
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Target")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Policy target")}
                value={evalTarget}
                onChangeText={setEvalTarget}
                placeholder={gt("rm -rf / or file path")}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            {evalResult ? (
              <Notice
                tone={evalResult.decision === "deny" ? "danger" : "default"}
                icon={
                  evalResult.decision === "allow" ? "checkmark.circle" : "exclamationmark.triangle"
                }
                message={gt("{decision} ({riskTier}) · {reason} · Rule: {rule}", {
                  decision: evalResult.decision.toUpperCase(),
                  riskTier: evalResult.riskTier,
                  reason: evalResult.reason,
                  rule: evalResult.matchedRule,
                })}
              />
            ) : null}
          </View>
          <ListActionRow
            icon="exclamationmark.shield"
            label={isEvaluatingPolicy ? gt("Evaluating policy…") : gt("Evaluate Policy")}
            description={gt("Dry-run policy decision without executing a tool")}
            disabled={!connection || !canEvaluatePolicy || isEvaluatingPolicy}
            loading={isEvaluatingPolicy}
            onPress={() => void handleEvaluatePolicy()}
          />
        </SettingsSection>

        <SettingsSection title={gt("Circuit Breaker")}>
          <View className="gap-3 p-4">
            {!canWriteBreakerPolicy || !canResetBreaker ? (
              <Notice
                icon="info.circle"
                message={gt(
                  "Saving budget policies requires settings:write. Human reset requires orchestration:operate.",
                )}
              />
            ) : null}
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Scope Kind")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {BREAKER_SCOPE_KINDS.map((kind) => (
                  <Chip
                    key={kind}
                    size="small"
                    label={kind}
                    selected={breakerScopeKind === kind}
                    onPress={() => setBreakerScopeKind(kind)}
                  />
                ))}
              </View>
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Scope ID")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Circuit breaker scope ID")}
                value={breakerScopeId}
                onChangeText={setBreakerScopeId}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Reset Thread ID")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Reset thread ID")}
                value={breakerResetThreadId}
                onChangeText={setBreakerResetThreadId}
                autoCapitalize="none"
                autoCorrect={false}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            <View className="flex-row gap-3">
              <View className="min-w-0 flex-1 gap-1.5">
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt("Max Turns")}
                </Text>
                <AppTextInput
                  accessibilityLabel={gt("Max turns")}
                  value={breakerMaxTurns}
                  onChangeText={setBreakerMaxTurns}
                  keyboardType="number-pad"
                  className="min-h-11 rounded-xl px-3 py-2 text-base"
                />
              </View>
              <View className="min-w-0 flex-1 gap-1.5">
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt("Max USD")}
                </Text>
                <AppTextInput
                  accessibilityLabel={gt("Max estimated USD")}
                  value={breakerMaxUsd}
                  onChangeText={setBreakerMaxUsd}
                  keyboardType="decimal-pad"
                  className="min-h-11 rounded-xl px-3 py-2 text-base"
                />
              </View>
              <View className="min-w-0 flex-1 gap-1.5">
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt("Max Failures")}
                </Text>
                <AppTextInput
                  accessibilityLabel={gt("Max identical failures")}
                  value={breakerMaxFailures}
                  onChangeText={setBreakerMaxFailures}
                  keyboardType="number-pad"
                  className="min-h-11 rounded-xl px-3 py-2 text-base"
                />
              </View>
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("On Trip Action")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {BREAKER_TRIP_ACTIONS.map((tripAction) => (
                  <Chip
                    key={tripAction}
                    size="small"
                    label={tripAction}
                    selected={breakerOnTripAction === tripAction}
                    onPress={() => setBreakerOnTripAction(tripAction)}
                  />
                ))}
              </View>
            </View>
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Human Reset Reason (optional)")}
              </Text>
              <AppTextInput
                accessibilityLabel={gt("Human reset reason")}
                value={breakerResetReason}
                onChangeText={setBreakerResetReason}
                placeholder={gt("Verified root cause and budget increase")}
                className="min-h-11 rounded-xl px-3 py-2 text-base"
              />
            </View>
            {breakerResetOutcome ? (
              <Notice
                tone={breakerResetOutcome.state === "TRIPPED_PAUSED" ? "danger" : "default"}
                icon="checkmark.circle"
                message={gt("Human reset applied: {state} · {reason}", {
                  state: breakerResetOutcome.state,
                  reason:
                    breakerResetOutcome.reason ?? gt("Counters cleared and returned to CLOSED."),
                })}
              />
            ) : null}
            {breakerStatus ? (
              <View className="gap-2 rounded-xl border border-border p-3">
                <Text
                  textRole="footnote"
                  className="font-mono font-thesubject-semibold text-foreground"
                >
                  {gt("State: {state}", { state: breakerStatus.evaluation.state })}
                </Text>
                <Text textRole="footnote" className="text-foreground-muted">
                  {gt("Turns: {turns} · Estimated USD: ${usd} · Failure Streak: {streak}", {
                    turns: breakerStatus.evaluation.turnsUsed,
                    usd: breakerStatus.evaluation.estimatedUsdUsed.toFixed(4),
                    streak: breakerStatus.evaluation.identicalFailureStreak,
                  })}
                </Text>
                {breakerStatus.evaluation.reason ? (
                  <Text selectable textRole="footnote" className="text-foreground-muted">
                    {breakerStatus.evaluation.reason}
                  </Text>
                ) : null}
                {breakerStatus.recentEvents.slice(0, 5).map((event) => (
                  <Text
                    key={event.eventId}
                    selectable
                    textRole="caption"
                    className="font-mono text-foreground-muted"
                  >
                    {event.prevState} → {event.nextState}: {event.reason}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
          <ListActionRow
            icon="slider.horizontal.3"
            label={isLoadingBreaker ? gt("Inspecting breaker…") : gt("Inspect Breaker")}
            description={gt("Load current breaker state, usage counters, and recent transitions")}
            disabled={!connection || !canReadBreaker || isLoadingBreaker}
            loading={isLoadingBreaker}
            onPress={() => void handleInspectBreaker()}
          />
          <View className="border-t border-border-subtle">
            <ListActionRow
              icon="checkmark.circle"
              label={isSavingBreaker ? gt("Saving policy…") : gt("Save Policy")}
              description={gt("Update turn, USD, and failure streak thresholds (settings:write)")}
              disabled={!connection || !canWriteBreakerPolicy || isSavingBreaker}
              loading={isSavingBreaker}
              onPress={() => void handleSaveBreakerPolicy()}
            />
          </View>
          <View className="border-t border-border-subtle">
            <ListActionRow
              icon="arrow.uturn.backward"
              tone="danger"
              label={isResettingBreaker ? gt("Resetting breaker…") : gt("Human Reset")}
              description={gt("Clear a tripped circuit breaker (orchestration:operate)")}
              disabled={!connection || !canResetBreaker || isResettingBreaker}
              loading={isResettingBreaker}
              onPress={() => void handleResetBreaker()}
            />
          </View>
        </SettingsSection>

        <SettingsSection title={gt("Worktree Runtime Leases")}>
          <View className="gap-3 p-4">
            <View className="gap-1.5">
              <Text textRole="footnote" className="text-foreground-muted">
                {gt("Lease status")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {WORKTREE_LEASE_STATUSES.map((status) => (
                  <Chip
                    key={status}
                    size="small"
                    label={status === "all" ? gt("All leases") : status}
                    selected={leaseFilter === status}
                    onPress={() => setLeaseFilter(status)}
                  />
                ))}
              </View>
            </View>
          </View>
          <ListActionRow
            icon="arrow.clockwise"
            label={isLoadingLeases ? gt("Loading leases…") : gt("Load Leases")}
            description={gt("Inspect reserved ephemeral port ranges per isolated thread worktree")}
            disabled={!connection || !canReadWorktreeLeases || isLoadingLeases}
            loading={isLoadingLeases}
            onPress={() => void handleLoadLeases()}
          />
          {leases === null ? (
            <View className="border-t border-border-subtle p-4">
              <EmptyState
                title={gt("Worktree runtime leases ready")}
                detail={gt(
                  "Load leases to view ephemeral port blocks and environment hashes per worktree.",
                )}
              />
            </View>
          ) : leases.length === 0 ? (
            <View className="border-t border-border-subtle p-4">
              <EmptyState
                title={gt("No worktree leases found")}
                detail={gt("No isolated worktree runtime leases match the selected status filter.")}
              />
            </View>
          ) : (
            leases.map((lease) => (
              <View
                key={lease.worktreeId}
                className="gap-1 border-t border-border-subtle px-4 py-3"
              >
                <View className="flex-row items-center justify-between gap-2">
                  <Text
                    selectable
                    textRole="footnote"
                    className="font-mono font-thesubject-semibold text-foreground"
                  >
                    {lease.worktreeId}
                  </Text>
                  <Text textRole="caption" className="font-mono text-foreground-muted">
                    {lease.status}
                  </Text>
                </View>
                <Text selectable textRole="footnote" className="font-mono text-foreground">
                  {gt("Ports {range} ({count})", {
                    range: formatPortRange(lease.portBase, lease.portCount),
                    count: lease.portCount,
                  })}
                </Text>
                <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                  {gt("Thread {threadId} · Env {hash}", {
                    threadId: lease.threadId,
                    hash: lease.envHash.slice(0, 12),
                  })}
                </Text>
              </View>
            ))
          )}
        </SettingsSection>
      </ScreenScrollView>
    </SettingsScreen>
  );
}
