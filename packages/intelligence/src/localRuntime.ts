// @effect-diagnostics extendsNativeError:off globalDate:off globalTimers:off globalFetch:off
import type { LocalAiRuntimeContract, RuntimeHealthStatus } from "./contracts.ts";
import { isLoopbackEndpoint } from "./router.ts";

export const LOCAL_AI_MIN_TIMEOUT_MS = 100 as const;
export const LOCAL_AI_MAX_TIMEOUT_MS = 120_000 as const;
export const LOCAL_AI_DEFAULT_TIMEOUT_MS = 15_000 as const;

export interface LoopbackLocalAiRuntimeConfig {
  readonly id: string;
  readonly provider: string;
  readonly modelId: string;
  readonly endpointUrl: string;
  readonly contextWindow: number;
  readonly supportsStreaming?: boolean;
  readonly healthPath?: string;
  readonly timeoutMs?: number;
}

export interface LoopbackLocalAiRuntimeAdapter {
  readonly runtime: LocalAiRuntimeContract;
  readonly probeHealth: () => Promise<RuntimeHealthStatus>;
}

export class LocalAiRuntimeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalAiRuntimeConfigError";
  }
}

function parseTimeout(timeoutMs: number | undefined): number {
  const timeout = timeoutMs ?? LOCAL_AI_DEFAULT_TIMEOUT_MS;
  if (
    !Number.isInteger(timeout) ||
    timeout < LOCAL_AI_MIN_TIMEOUT_MS ||
    timeout > LOCAL_AI_MAX_TIMEOUT_MS
  ) {
    throw new LocalAiRuntimeConfigError(
      `timeoutMs must be an integer from ${LOCAL_AI_MIN_TIMEOUT_MS} to ${LOCAL_AI_MAX_TIMEOUT_MS}`,
    );
  }
  return timeout;
}

function validateEndpoint(endpointUrl: string): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(endpointUrl);
  } catch {
    throw new LocalAiRuntimeConfigError(`endpointUrl is not a valid URL: ${endpointUrl}`);
  }
  if (
    endpoint.protocol !== "http:" ||
    !isLoopbackEndpoint(endpointUrl) ||
    endpoint.username.length > 0 ||
    endpoint.password.length > 0 ||
    endpoint.search.length > 0 ||
    endpoint.hash.length > 0
  ) {
    throw new LocalAiRuntimeConfigError(
      "endpointUrl must be a credential-free loopback http URL (localhost/127.0.0.1/[::1])",
    );
  }
  return endpoint;
}

/**
 * mw-moonwitness-style fail-closed loopback local AI runtime adapter.
 * Only credential-free loopback http endpoints are accepted, mirroring the
 * airgapped routing rules of the hybrid intelligence router.
 */
export function createLoopbackLocalAiRuntime(
  config: LoopbackLocalAiRuntimeConfig,
): LoopbackLocalAiRuntimeAdapter {
  const timeoutMs = parseTimeout(config.timeoutMs);
  const endpoint = validateEndpoint(config.endpointUrl);
  const healthUrl = new URL(config.healthPath ?? "/", endpoint);

  const runtime: LocalAiRuntimeContract = {
    id: config.id,
    provider: config.provider,
    modelId: config.modelId,
    endpointUrl: endpoint.toString(),
    supportsStreaming: config.supportsStreaming ?? false,
    contextWindow: config.contextWindow,
    locality: "local",
  };

  const probeHealth = async (): Promise<RuntimeHealthStatus> => {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(healthUrl, {
        method: "GET",
        signal: controller.signal,
        redirect: "error",
      });
      return {
        healthy: response.ok,
        latencyMs: Date.now() - startedAt,
      };
    } catch {
      return { healthy: false, latencyMs: Date.now() - startedAt };
    } finally {
      clearTimeout(timeout);
    }
  };

  return { runtime, probeHealth };
}
