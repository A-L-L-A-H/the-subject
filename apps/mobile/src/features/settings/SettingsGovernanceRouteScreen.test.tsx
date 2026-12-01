import {
  AuthAccessReadScope,
  AuthDiagnosticsReadScope,
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  EnvironmentId,
} from "@thesubject/contracts";
import { GovernanceClientError } from "@thesubject/client-runtime/governance";
import * as Option from "effect/Option";
import type { ReactNode } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const { mocks } = vi.hoisted(() => ({
  mocks: {
    connection: {
      httpBaseUrl: "http://127.0.0.1:3773",
      httpAuthorization: { _tag: "Bearer", token: "test-token" },
    } as {
      readonly httpBaseUrl: string;
      readonly httpAuthorization: { readonly _tag: "Bearer"; readonly token: string };
    } | null,
    scopes: new Set<string>([
      "diagnostics:read",
      "access:read",
      "settings:write",
      "orchestration:operate",
    ]),
    actionRows: new Map<string, { readonly disabled?: boolean; readonly onPress: () => void }>(),
    chips: new Map<string, { readonly selected?: boolean; readonly onPress?: () => void }>(),
    fetchGovernanceAudit: vi.fn(),
    verifyGovernanceAuditChain: vi.fn(),
    evaluateGovernancePolicy: vi.fn(),
    fetchCircuitBreakerState: vi.fn(),
    upsertCircuitBreakerPolicy: vi.fn(),
    resetCircuitBreaker: vi.fn(),
    fetchWorktreeRuntimeLeases: vi.fn(),
  },
}));

vi.mock("@thesubject/client-runtime/governance", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@thesubject/client-runtime/governance")>();
  return {
    ...actual,
    fetchGovernanceAudit: mocks.fetchGovernanceAudit,
    verifyGovernanceAuditChain: mocks.verifyGovernanceAuditChain,
    evaluateGovernancePolicy: mocks.evaluateGovernancePolicy,
    fetchCircuitBreakerState: mocks.fetchCircuitBreakerState,
    upsertCircuitBreakerPolicy: mocks.upsertCircuitBreakerPolicy,
    resetCircuitBreaker: mocks.resetCircuitBreaker,
    fetchWorktreeRuntimeLeases: mocks.fetchWorktreeRuntimeLeases,
  };
});

vi.mock("react-native", () => ({
  View: ({ children }: { readonly children?: ReactNode }) => createElement("div", null, children),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("../../state/session", () => ({
  usePreparedConnection: () => (mocks.connection ? Option.some(mocks.connection) : Option.none()),
  useEnvironmentScope: (_environmentId: EnvironmentId, scope: string) => mocks.scopes.has(scope),
}));

vi.mock("./components/SettingsScreen", () => ({
  SettingsScreen: ({
    title,
    children,
  }: {
    readonly title: string;
    readonly children?: ReactNode;
  }) =>
    createElement("section", { "data-title": title }, createElement("h1", null, title), children),
}));

vi.mock("./components/SettingsSection", () => ({
  SettingsSection: ({
    title,
    children,
  }: {
    readonly title?: string;
    readonly children?: ReactNode;
  }) =>
    createElement(
      "section",
      { "data-section": title },
      title ? createElement("h2", null, title) : null,
      children,
    ),
}));

vi.mock("../../components/ui/ScreenScrollView", () => ({
  ScreenScrollView: ({ children }: { readonly children?: ReactNode }) =>
    createElement("div", null, children),
}));

vi.mock("../../components/ui/AppText", () => ({
  AppText: ({ children }: { readonly children?: ReactNode }) =>
    createElement("span", null, children),
  AppTextInput: ({
    accessibilityLabel,
    value,
    placeholder,
  }: {
    readonly accessibilityLabel?: string;
    readonly value?: string;
    readonly placeholder?: string;
  }) =>
    createElement("input", {
      "aria-label": accessibilityLabel,
      defaultValue: value,
      placeholder,
    }),
}));

vi.mock("../../components/ui/Chip", () => ({
  Chip: ({
    label,
    selected,
    onPress,
  }: {
    readonly label: string;
    readonly selected?: boolean;
    readonly onPress?: () => void;
  }) => {
    mocks.chips.set(label, { selected, onPress });
    return createElement("button", { "data-selected": selected ? "true" : "false" }, label);
  },
}));

vi.mock("../../components/ui/ListActionRow", () => ({
  ListActionRow: ({
    label,
    description,
    disabled,
    onPress,
  }: {
    readonly label: string;
    readonly description?: string;
    readonly disabled?: boolean;
    readonly onPress: () => void;
  }) => {
    mocks.actionRows.set(label, { disabled, onPress });
    return createElement(
      "button",
      { disabled: Boolean(disabled), "data-description": description },
      label,
    );
  },
}));

vi.mock("../../components/ui/EmptyState", () => ({
  EmptyState: ({ title, detail }: { readonly title: string; readonly detail: string }) =>
    createElement("div", { "data-empty-state": title }, title, " ", detail),
}));

vi.mock("../../components/ui/ErrorBanner", () => ({
  ErrorBanner: ({ message }: { readonly message: string }) =>
    createElement("div", { role: "alert" }, message),
}));

vi.mock("../../components/ui/Notice", () => ({
  Notice: ({ message }: { readonly message: string }) =>
    createElement("div", { "data-notice": "true" }, message),
}));

import {
  formatGovernanceErrorMessage,
  formatPortRange,
  SettingsGovernanceRouteScreen,
} from "./SettingsGovernanceRouteScreen";

const TEST_ENV_ID = EnvironmentId.make("env-mobile-test");

function renderScreen() {
  mocks.actionRows.clear();
  mocks.chips.clear();
  return renderToStaticMarkup(
    createElement(SettingsGovernanceRouteScreen, {
      route: {
        key: "SettingsGovernance-1",
        name: "SettingsGovernance",
        params: { environmentId: TEST_ENV_ID },
      } as never,
    }),
  );
}

describe("SettingsGovernanceRouteScreen", () => {
  beforeEach(() => {
    mocks.connection = {
      httpBaseUrl: "http://127.0.0.1:3773",
      httpAuthorization: { _tag: "Bearer", token: "test-token" },
    };
    mocks.scopes = new Set([
      AuthDiagnosticsReadScope,
      AuthAccessReadScope,
      AuthSettingsWriteScope,
      AuthOrchestrationOperateScope,
    ]);
    mocks.fetchGovernanceAudit.mockReset();
    mocks.verifyGovernanceAuditChain.mockReset();
    mocks.evaluateGovernancePolicy.mockReset();
    mocks.fetchCircuitBreakerState.mockReset();
    mocks.upsertCircuitBreakerPolicy.mockReset();
    mocks.resetCircuitBreaker.mockReset();
    mocks.fetchWorktreeRuntimeLeases.mockReset();
  });

  it("renders all four governance sections and enables actions when connected with full scopes", () => {
    const html = renderScreen();

    expect(html).toContain("Governance &amp; Isolation");
    expect(html).toContain("Audit Ledger");
    expect(html).toContain("Policy-as-Code Evaluator");
    expect(html).toContain("Circuit Breaker");
    expect(html).toContain("Worktree Runtime Leases");

    for (const tool of ["shell", "fs_write", "fs_read", "mcp", "git_push"]) {
      expect(mocks.chips.has(tool)).toBe(true);
    }

    expect(mocks.actionRows.get("Query Audit")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Verify SHA-256 Chain")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Evaluate Policy")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Inspect Breaker")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Save Policy")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Human Reset")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Load Leases")?.disabled).toBeFalsy();
  });

  it("shows disconnected empty state and disables all actions when connection is unavailable", () => {
    mocks.connection = null;
    const html = renderScreen();

    expect(html).toContain("Environment disconnected");
    for (const row of mocks.actionRows.values()) {
      expect(row.disabled).toBe(true);
    }
  });

  it("gates actions by environment scopes", () => {
    mocks.scopes = new Set([AuthDiagnosticsReadScope]);
    const html = renderScreen();

    expect(html).toContain("Querying audit events requires diagnostics:read and access:read.");
    expect(html).toContain("Saving budget policies requires settings:write.");
    expect(mocks.actionRows.get("Query Audit")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Verify SHA-256 Chain")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Evaluate Policy")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Inspect Breaker")?.disabled).toBeFalsy();
    expect(mocks.actionRows.get("Save Policy")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Human Reset")?.disabled).toBe(true);
    expect(mocks.actionRows.get("Load Leases")?.disabled).toBeFalsy();
  });

  it("invokes all governance client APIs with expected defaults from action rows", async () => {
    mocks.fetchGovernanceAudit.mockResolvedValue({ entries: [], total: 0 });
    mocks.verifyGovernanceAuditChain.mockResolvedValue({
      valid: true,
      checkedCount: 0,
      brokenAtSeq: null,
      reason: null,
    });
    mocks.evaluateGovernancePolicy.mockResolvedValue({
      decision: "allow",
      riskTier: "low",
      matchedRule: "default-allow",
      reason: "Allowed",
    });
    mocks.fetchCircuitBreakerState.mockResolvedValue({
      policy: null,
      evaluation: {
        state: "CLOSED",
        turnsUsed: 0,
        estimatedUsdUsed: 0,
        identicalFailureStreak: 0,
        warningTriggered: false,
        tripped: false,
        reason: null,
      },
      recentEvents: [],
    });
    mocks.upsertCircuitBreakerPolicy.mockResolvedValue({
      policyId: "pol-1",
      scopeKind: "thread",
      scopeId: "default-thread",
      maxTurns: 24,
      maxEstimatedUsd: 5,
      maxIdenticalFailures: 3,
      onTripAction: "pause",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    mocks.resetCircuitBreaker.mockResolvedValue({
      state: "CLOSED",
      turnsUsed: 0,
      estimatedUsdUsed: 0,
      identicalFailureStreak: 0,
      warningTriggered: false,
      tripped: false,
      reason: null,
    });
    mocks.fetchWorktreeRuntimeLeases.mockResolvedValue([]);

    renderScreen();

    await mocks.actionRows.get("Query Audit")?.onPress();
    expect(mocks.fetchGovernanceAudit).toHaveBeenCalledWith(expect.anything(), { limit: 25 });

    await mocks.actionRows.get("Verify SHA-256 Chain")?.onPress();
    expect(mocks.verifyGovernanceAuditChain).toHaveBeenCalledTimes(1);

    await mocks.actionRows.get("Evaluate Policy")?.onPress();
    expect(mocks.evaluateGovernancePolicy).toHaveBeenCalledWith(expect.anything(), {
      actorId: "operator",
      toolKind: "shell",
      target: "git status",
    });

    await mocks.actionRows.get("Inspect Breaker")?.onPress();
    expect(mocks.fetchCircuitBreakerState).toHaveBeenCalledWith(
      expect.anything(),
      "thread",
      "default-thread",
    );

    await mocks.actionRows.get("Save Policy")?.onPress();
    expect(mocks.upsertCircuitBreakerPolicy).toHaveBeenCalledWith(expect.anything(), {
      scopeKind: "thread",
      scopeId: "default-thread",
      maxTurns: 24,
      maxEstimatedUsd: 5,
      maxIdenticalFailures: 3,
      onTripAction: "pause",
    });

    await mocks.actionRows.get("Human Reset")?.onPress();
    expect(mocks.resetCircuitBreaker).toHaveBeenCalledWith(expect.anything(), {
      scopeKind: "thread",
      scopeId: "default-thread",
      threadId: "default-thread",
    });

    await mocks.actionRows.get("Load Leases")?.onPress();
    expect(mocks.fetchWorktreeRuntimeLeases).toHaveBeenCalledWith(expect.anything(), "active");
  });

  it("formats ephemeral port ranges and governance errors cleanly", () => {
    expect(formatPortRange(31000, 1)).toBe("31000");
    expect(formatPortRange(31000, 4)).toBe("31000–31003");

    const identityResolver = ((message: string, vars?: Record<string, unknown>) =>
      vars
        ? Object.entries(vars).reduce(
            (acc, [key, value]) => acc.replaceAll(`{${key}}`, String(value)),
            message,
          )
        : message) as never;

    const offlineError = new GovernanceClientError({
      status: 0,
      code: "network_offline",
      reason: "environment_unreachable",
      detail: "Timed out",
      isOffline: true,
    });
    expect(formatGovernanceErrorMessage(offlineError, identityResolver)).toContain("Timed out");

    const scopeError = new GovernanceClientError({
      status: 403,
      code: "missing_scope",
      reason: "scope_required",
      detail: "Missing scope",
      requiredScope: "settings:write",
      isOffline: false,
    });
    expect(formatGovernanceErrorMessage(scopeError, identityResolver)).toContain("settings:write");
  });
});
