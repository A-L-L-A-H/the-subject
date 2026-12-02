import type {
  LlmRouterComboStep,
  LlmRouterCompressionPreset,
  LlmRouterFallbackTrigger,
  LlmRouterLocality,
  LlmRouterMetricsSummary,
  LlmRouterPromptInjectionMode,
  LlmRouterProtocol,
  LlmRouterRequestLogEntry,
  LlmRouterRoutingMode,
  LlmRouterSecretMaskingMode,
  LlmRouterTruthBanditStats,
} from "@thesubject/contracts";
import { msg } from "gt-react";

export type GatewayCliTool = "codex" | "claude-code" | "opencode" | "curl";

export const DEFAULT_LOOPBACK_GATEWAY_PORT = 20128;

export interface ProtocolPreset {
  readonly protocol: LlmRouterProtocol;
  readonly label: string;
  readonly defaultBaseUrl: string;
  readonly defaultLocality: LlmRouterLocality;
  readonly isOAuth: boolean;
  readonly oauthFlowMode?: "pkce" | "device-code";
  readonly localDiscoverHint?: string;
}

export const PROTOCOL_PRESETS: ReadonlyArray<ProtocolPreset> = [
  {
    protocol: "openai-compatible",
    label: msg("OpenAI-compatible"),
    defaultBaseUrl: "https://api.openai.com",
    defaultLocality: "remote",
    isOAuth: false,
  },
  {
    protocol: "anthropic",
    label: msg("Anthropic"),
    defaultBaseUrl: "https://api.anthropic.com",
    defaultLocality: "remote",
    isOAuth: false,
  },
  {
    protocol: "gemini",
    label: msg("Gemini"),
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    defaultLocality: "remote",
    isOAuth: false,
  },
  {
    protocol: "ollama",
    label: msg("Ollama (Local)"),
    defaultBaseUrl: "http://127.0.0.1:11434",
    defaultLocality: "local",
    isOAuth: false,
    localDiscoverHint: msg(
      "Default local endpoint: http://127.0.0.1:11434. Save and click Test Connection to discover installed models.",
    ),
  },
  {
    protocol: "lmstudio",
    label: msg("LM Studio (Local)"),
    defaultBaseUrl: "http://127.0.0.1:1234",
    defaultLocality: "local",
    isOAuth: false,
    localDiscoverHint: msg(
      "Default local endpoint: http://127.0.0.1:1234. Start the local server, then click Test Connection to discover models.",
    ),
  },
  {
    protocol: "oauth-openai",
    label: msg("OpenAI OAuth (PKCE)"),
    defaultBaseUrl: "https://api.openai.com",
    defaultLocality: "remote",
    isOAuth: true,
    oauthFlowMode: "pkce",
  },
  {
    protocol: "oauth-anthropic",
    label: msg("Anthropic OAuth (PKCE)"),
    defaultBaseUrl: "https://api.anthropic.com",
    defaultLocality: "remote",
    isOAuth: true,
    oauthFlowMode: "pkce",
  },
  {
    protocol: "oauth-gemini",
    label: msg("Gemini OAuth (PKCE)"),
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    defaultLocality: "remote",
    isOAuth: true,
    oauthFlowMode: "pkce",
  },
  {
    protocol: "oauth-copilot",
    label: msg("GitHub Copilot OAuth (Device Code)"),
    defaultBaseUrl: "https://api.githubcopilot.com",
    defaultLocality: "remote",
    isOAuth: true,
    oauthFlowMode: "device-code",
  },
  {
    protocol: "oauth-oidc",
    label: msg("Generic OIDC OAuth (PKCE)"),
    defaultBaseUrl: "https://api.openai.com",
    defaultLocality: "remote",
    isOAuth: true,
    oauthFlowMode: "pkce",
  },
];

export const PROTOCOL_PRESET_BY_ID: Readonly<Record<LlmRouterProtocol, ProtocolPreset>> =
  Object.fromEntries(PROTOCOL_PRESETS.map((preset) => [preset.protocol, preset])) as Readonly<
    Record<LlmRouterProtocol, ProtocolPreset>
  >;

export const COMBO_STRATEGY_LABELS: Readonly<
  Record<"priority-fallback" | "weighted" | "round-robin" | "least-latency", string>
> = {
  "priority-fallback": msg("Priority fallback"),
  weighted: msg("Weighted"),
  "round-robin": msg("Round robin"),
  "least-latency": msg("Least latency"),
};

export const ROUTING_MODE_LABELS: Readonly<Record<LlmRouterRoutingMode, string>> = {
  "local-first": msg("Local-first"),
  "local-only": msg("Local-only"),
  hybrid: msg("Hybrid"),
  "remote-first": msg("Remote-first"),
  "remote-only": msg("Remote-only"),
  airgapped: msg("Airgapped (strict local)"),
};

export const COMPRESSION_PRESET_LABELS: Readonly<Record<LlmRouterCompressionPreset, string>> = {
  off: msg("Off"),
  lite: msg("Lite"),
  balanced: msg("Balanced"),
  aggressive: msg("Aggressive"),
};

export const SECRET_MASKING_MODE_LABELS: Readonly<Record<LlmRouterSecretMaskingMode, string>> = {
  off: msg("Off"),
  audit: msg("Audit only"),
  redact: msg("Redact & restore"),
  block: msg("Block request"),
};

export const PROMPT_INJECTION_MODE_LABELS: Readonly<Record<LlmRouterPromptInjectionMode, string>> =
  {
    off: msg("Off"),
    warn: msg("Warn"),
    block: msg("Block request"),
  };

export const FALLBACK_TRIGGER_OPTIONS: ReadonlyArray<{
  readonly value: LlmRouterFallbackTrigger;
  readonly label: string;
}> = [
  { value: "transient_rpm", label: msg("Rate limit (RPM)") },
  { value: "daily_quota", label: msg("Daily quota") },
  { value: "billing_exhausted", label: msg("Billing exhausted") },
  { value: "context_overflow", label: msg("Context overflow") },
  { value: "auth_error", label: msg("Auth error") },
  { value: "server_error", label: msg("Server error") },
  { value: "timeout", label: msg("Timeout") },
  { value: "network_error", label: msg("Network error") },
];

export function resolveGatewayOrigin(input: {
  readonly environmentHttpBaseUrl?: string | null;
  readonly gatewayEnabled: boolean;
  readonly gatewayPort: number | null;
  readonly fallbackOrigin?: string | null;
}): string {
  if (input.gatewayEnabled && input.gatewayPort !== null) {
    return `http://127.0.0.1:${input.gatewayPort}`;
  }
  const raw =
    input.environmentHttpBaseUrl?.trim() ||
    input.fallbackOrigin?.trim() ||
    `http://127.0.0.1:${DEFAULT_LOOPBACK_GATEWAY_PORT}`;
  return raw.replace(/\/+$/u, "");
}

export function buildGatewayEndpoints(origin: string) {
  const cleanOrigin = origin.replace(/\/+$/u, "");
  return {
    openAiBaseUrl: `${cleanOrigin}/v1`,
    anthropicBaseUrl: cleanOrigin,
    anthropicMessagesUrl: `${cleanOrigin}/v1/messages`,
  } as const;
}

export function buildCliSnippet(
  tool: GatewayCliTool,
  origin: string,
  sampleKey = "<sk-subj-your-key>",
): string {
  const endpoints = buildGatewayEndpoints(origin);
  switch (tool) {
    case "codex":
      return `OPENAI_BASE_URL=${endpoints.openAiBaseUrl} OPENAI_API_KEY=${sampleKey} codex`;
    case "claude-code":
      return `ANTHROPIC_BASE_URL=${endpoints.anthropicBaseUrl} ANTHROPIC_AUTH_TOKEN=${sampleKey} claude`;
    case "opencode":
      return `OPENAI_BASE_URL=${endpoints.openAiBaseUrl} OPENAI_API_KEY=${sampleKey} opencode`;
    case "curl":
      return [
        `curl -sS ${endpoints.openAiBaseUrl}/chat/completions \\`,
        `  -H "Authorization: Bearer ${sampleKey}" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '{"model":"auto/coding","messages":[{"role":"user","content":"Hello"}]}'`,
      ].join("\n");
  }
}

export function parseCommaSeparatedList(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function mergeModelLists(
  existing: ReadonlyArray<string>,
  discovered: ReadonlyArray<string>,
): string[] {
  return [...new Set([...existing, ...discovered].map((m) => m.trim()).filter(Boolean))];
}

export function moveComboStep<T extends LlmRouterComboStep>(
  steps: ReadonlyArray<T>,
  index: number,
  direction: -1 | 1,
): T[] {
  const target = index + direction;
  if (index < 0 || index >= steps.length || target < 0 || target >= steps.length) {
    return [...steps];
  }
  const next = [...steps];
  const current = next[index]!;
  next[index] = next[target]!;
  next[target] = current;
  return next;
}

export function computeP50LatencyMs(logs: ReadonlyArray<LlmRouterRequestLogEntry>): number | null {
  if (logs.length === 0) return null;
  const sorted = logs.map((entry) => entry.latencyMs).toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const low = sorted[mid - 1] ?? 0;
  const high = sorted[mid] ?? 0;
  return (low + high) / 2;
}

export function computeCacheHitRate(summary: LlmRouterMetricsSummary): number {
  if (summary.totalRequests <= 0) return 0;
  return (summary.cachedRequests / summary.totalRequests) * 100;
}

export function paginateItems<T>(
  items: ReadonlyArray<T>,
  requestedPage: number,
  pageSize: number,
): {
  readonly items: ReadonlyArray<T>;
  readonly page: number;
  readonly totalPages: number;
  readonly totalItems: number;
} {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const page = Math.min(Math.max(0, requestedPage), totalPages - 1);
  const start = page * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page,
    totalPages,
    totalItems: items.length,
  };
}

export function sortTruthBanditRows(
  rows: ReadonlyArray<LlmRouterTruthBanditStats>,
): ReadonlyArray<LlmRouterTruthBanditStats> {
  return rows.toSorted(
    (a, b) => b.ewmaScore - a.ewmaScore || b.totalObservations - a.totalObservations,
  );
}

export function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) {
    return `$${amount.toFixed(4)}`;
  }
  return `$${amount.toFixed(2)}`;
}
