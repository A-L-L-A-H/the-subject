import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClientError from "effect/http/HttpClientError";
import { HttpClient } from "effect/http";

export const WELL_KNOWN_LOCAL_ROUTERS = [
  { id: "magpie", name: "Magpie", baseUrl: "http://127.0.0.1:3425/v1" },
  { id: "ollama", name: "Ollama", baseUrl: "http://127.0.0.1:11434/v1" },
  { id: "lm-studio", name: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1" },
] as const;

export const LocalRouterCandidate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  baseUrl: Schema.String,
});
export type LocalRouterCandidate = typeof LocalRouterCandidate.Type;

export const LocalRouterProbeErrorCategory = Schema.Literals([
  "timeout",
  "network",
  "http_status",
  "invalid_payload",
]);
export type LocalRouterProbeErrorCategory = typeof LocalRouterProbeErrorCategory.Type;

export const DiscoveredLocalRouter = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  baseUrl: Schema.String,
  reachable: Schema.Boolean,
  models: Schema.Array(Schema.String),
  latencyMs: Schema.Number,
  statusCode: Schema.optional(Schema.Number),
  errorCategory: Schema.optional(LocalRouterProbeErrorCategory),
  /** Compact summary of models for DB storage (e.g., "1000+ models: auto/*, group/*") */
  summary: Schema.optional(Schema.String),
});
export type DiscoveredLocalRouter = typeof DiscoveredLocalRouter.Type;

export interface LocalRouterProbeOptions {
  readonly timeoutMs?: number;
  readonly candidates?: ReadonlyArray<LocalRouterCandidate>;
}

const DEFAULT_PROBE_TIMEOUT_MS = 1_500;
const MIN_PROBE_TIMEOUT_MS = 50;
const MAX_PROBE_TIMEOUT_MS = 15_000;

const clampTimeoutMs = (timeoutMs: number | undefined, fallback: number): number => {
  const raw = timeoutMs ?? fallback;
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(MAX_PROBE_TIMEOUT_MS, Math.max(MIN_PROBE_TIMEOUT_MS, Math.trunc(raw)));
};

const extractModelIds = (payload: unknown): ReadonlyArray<string> | null => {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const rawList = Array.isArray(record["data"])
    ? record["data"]
    : Array.isArray(record["models"])
      ? record["models"]
      : null;
  if (rawList === null) {
    return null;
  }

  const seen = new Set<string>();
  const models: Array<string> = [];
  for (const entry of rawList) {
    if (typeof entry !== "object" || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const candidate =
      typeof item["id"] === "string"
        ? item["id"].trim()
        : typeof item["name"] === "string"
          ? item["name"].trim()
          : "";
    if (candidate.length > 0 && !seen.has(candidate)) {
      seen.add(candidate);
      models.push(candidate);
    }
  }
  return models;
};

const unreachable = (
  candidate: LocalRouterCandidate,
  latencyMs: number,
  errorCategory: LocalRouterProbeErrorCategory,
  statusCode?: number,
): DiscoveredLocalRouter => ({
  id: candidate.id,
  name: candidate.name,
  baseUrl: candidate.baseUrl,
  reachable: false,
  models: [],
  latencyMs,
  ...(statusCode === undefined ? {} : { statusCode }),
  errorCategory,
  summary: `unreachable: ${errorCategory}`,
});

export class LocalRouterDiscovery extends Context.Service<
  LocalRouterDiscovery,
  {
    readonly discover: (
      options?: LocalRouterProbeOptions,
    ) => Effect.Effect<ReadonlyArray<DiscoveredLocalRouter>, never, never>;
    readonly probe: (
      candidate: LocalRouterCandidate,
      options?: { readonly timeoutMs?: number },
    ) => Effect.Effect<DiscoveredLocalRouter, never, never>;
  }
>()("thesubject/llmRouter/LocalRouterDiscovery") {}

const make = Effect.gen(function* () {
  const httpClient = yield* HttpClient.HttpClient;

  const probe = Effect.fn("LocalRouterDiscovery.probe")(function* (
    candidate: LocalRouterCandidate,
    probeOptions?: { readonly timeoutMs?: number },
  ) {
    const timeoutMs = clampTimeoutMs(probeOptions?.timeoutMs, DEFAULT_PROBE_TIMEOUT_MS);
    const modelsUrl = `${candidate.baseUrl.replace(/\/$/, "")}/models`;
    const startedAt = yield* Clock.currentTimeMillis;

    const result = yield* httpClient
      .get(modelsUrl, { headers: { accept: "application/json" } })
      .pipe(
        Effect.scoped,
        Effect.map((response) => ({ ok: true as const, response })),
        Effect.catch((_error: HttpClientError.HttpClientError) =>
          Effect.succeed({ ok: false as const, response: null }),
        ),
        Effect.timeoutOption(`${timeoutMs} millis`),
      );

    if (Option.isNone(result)) {
      return unreachable(candidate, timeoutMs, "timeout");
    }

    const attempt = result.value;
    if (!attempt.ok) {
      return unreachable(candidate, (yield* Clock.currentTimeMillis) - startedAt, "network");
    }

    const httpResponse = attempt.response;
    const statusCode = httpResponse.status;
    const latencyMs = (yield* Clock.currentTimeMillis) - startedAt;

    if (statusCode < 200 || statusCode >= 300) {
      return unreachable(candidate, latencyMs, "http_status", statusCode);
    }

    // json() returns Effect<unknown, HttpClientError.ResponseError, never>
    // We need to catch all errors and return null on failure
    const payload = yield* Effect.orElseSucceed(httpResponse.json, () => null);
    const models = payload === null ? null : extractModelIds(payload);
    if (models === null) {
      return unreachable(candidate, latencyMs, "invalid_payload", statusCode);
    }

    return {
      id: candidate.id,
      name: candidate.name,
      baseUrl: candidate.baseUrl,
      reachable: true,
      models,
      latencyMs,
      statusCode,
      summary:
        models.length > 100
          ? `${models.length}+ models: ${models.slice(0, 5).join(", ")}... (${models.filter((m) => m.startsWith("group/")).length} groups, ${models.filter((m) => m.startsWith("auto/")).length} auto)`
          : models.join(", "),
    };
  });

  const discover = Effect.fn("LocalRouterDiscovery.discover")(function* (
    discoverOptions?: LocalRouterProbeOptions,
  ) {
    const candidates = discoverOptions?.candidates ?? WELL_KNOWN_LOCAL_ROUTERS;
    const probeTimeoutMs = discoverOptions?.timeoutMs;
    return yield* Effect.forEach(
      candidates,
      (candidate) =>
        probe(candidate, probeTimeoutMs === undefined ? undefined : { timeoutMs: probeTimeoutMs }),
      { concurrency: "unbounded" },
    );
  });

  return LocalRouterDiscovery.of({ discover, probe });
});

export const layer = Layer.effect(LocalRouterDiscovery, make);
