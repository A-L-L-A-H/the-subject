import {
  INTELLIGENCE_SNAPSHOT_VERSION,
  type AiExecutionLocality,
  type AiRoutingDecision,
  type AiRoutingMode,
  type AiRoutingPolicy,
  type AiTurnKind,
  type CorpusDocumentRef,
  type HybridIntelligenceRouter,
  type HybridIntelligenceRouterOptions,
  type IntelligenceRouterSnapshot,
  type KnowledgeRecord,
  type LocalAiRuntimeContract,
  type ProvenanceRef,
  type RuntimeHealthStatus,
} from "./contracts.ts";

const LOOPBACK_NETWORK_PROTOCOLS = new Set(["http:", "https:", "ws:", "wss:"]);
const LOCAL_ADAPTER_PROTOCOLS = new Set(["local:", "unix:", "ipc:", "embedded:"]);

const VALID_LOCALITIES = new Set<AiExecutionLocality>(["local", "remote", "hybrid"]);
const VALID_ROUTING_MODES = new Set<AiRoutingMode>([
  "local-first",
  "local-only",
  "hybrid",
  "remote-first",
  "remote-only",
  "airgapped",
]);
const VALID_TURN_KINDS = new Set<AiTurnKind>(["primary", "auxiliary"]);

const DEFAULT_ROUTING_POLICY: AiRoutingPolicy = {
  preferLocal: true,
  locality: "hybrid",
  fallbackOrder: [],
  routingMode: "local-first",
  airgapped: false,
};

function parseUrlSafe(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

function isIpv4Loopback(hostname: string): boolean {
  const match = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return false;
  return match.slice(1).every((segment) => {
    const value = Number(segment);
    return Number.isInteger(value) && value >= 0 && value <= 255;
  });
}

function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower === "[0:0:0:0:0:0:0:1]" ||
    lower === "[::ffff:7f00:1]" ||
    isIpv4Loopback(lower)
  );
}

export function isLoopbackEndpoint(endpointUrl: string): boolean {
  const parsed = parseUrlSafe(endpointUrl);
  if (!parsed) return false;
  return LOOPBACK_NETWORK_PROTOCOLS.has(parsed.protocol) && isLoopbackHostname(parsed.hostname);
}

export function isLocalRuntime(runtime: LocalAiRuntimeContract): boolean {
  if (runtime.locality === "remote") return false;
  const parsed = parseUrlSafe(runtime.endpointUrl);
  if (!parsed) return false;
  if (LOOPBACK_NETWORK_PROTOCOLS.has(parsed.protocol)) {
    return isLoopbackHostname(parsed.hostname);
  }
  return LOCAL_ADAPTER_PROTOCOLS.has(parsed.protocol);
}

export function isAirgapAllowedRuntime(runtime: LocalAiRuntimeContract): boolean {
  return isLocalRuntime(runtime);
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareById<T extends { readonly id: string }>(a: T, b: T): number {
  return compareStrings(a.id, b.id);
}

function cloneHealthStatus(status: RuntimeHealthStatus): RuntimeHealthStatus {
  return {
    healthy: status.healthy,
    ...(status.latencyMs !== undefined ? { latencyMs: status.latencyMs } : {}),
  };
}

function sortHealthRecord(
  record: Readonly<Record<string, RuntimeHealthStatus>>,
): Readonly<Record<string, RuntimeHealthStatus>> {
  const sorted: Record<string, RuntimeHealthStatus> = {};
  for (const key of Object.keys(record).sort(compareStrings)) {
    const entry = record[key];
    if (entry !== undefined) {
      sorted[key] = cloneHealthStatus(entry);
    }
  }
  return sorted;
}

function cloneRuntime(runtime: LocalAiRuntimeContract): LocalAiRuntimeContract {
  return {
    id: runtime.id,
    provider: runtime.provider,
    modelId: runtime.modelId,
    endpointUrl: runtime.endpointUrl,
    supportsStreaming: runtime.supportsStreaming,
    contextWindow: runtime.contextWindow,
    ...(runtime.locality !== undefined ? { locality: runtime.locality } : {}),
  };
}

function cloneProvenance(ref: ProvenanceRef): ProvenanceRef {
  return {
    sourceId: ref.sourceId,
    uri: ref.uri,
    ...(ref.locator !== undefined ? { locator: ref.locator } : {}),
    capturedAtIso: ref.capturedAtIso,
  };
}

function cloneKnowledge(record: KnowledgeRecord): KnowledgeRecord {
  return {
    id: record.id,
    corpusId: record.corpusId,
    title: record.title,
    summary: record.summary,
    tags: [...record.tags],
    provenance: record.provenance.map(cloneProvenance),
  };
}

function cloneCorpusDocument(document: CorpusDocumentRef): CorpusDocumentRef {
  return {
    id: document.id,
    corpusId: document.corpusId,
    path: document.path,
    contentHash: document.contentHash,
    byteLength: document.byteLength,
  };
}

function clonePolicy(policy: AiRoutingPolicy): AiRoutingPolicy {
  return {
    preferLocal: policy.preferLocal,
    locality: policy.locality,
    fallbackOrder: [...policy.fallbackOrder],
    ...(policy.maxLatencyMs !== undefined ? { maxLatencyMs: policy.maxLatencyMs } : {}),
    ...(policy.airgapped !== undefined ? { airgapped: policy.airgapped } : {}),
    ...(policy.routingMode !== undefined ? { routingMode: policy.routingMode } : {}),
    ...(policy.runtimeHealth !== undefined
      ? { runtimeHealth: sortHealthRecord(policy.runtimeHealth) }
      : {}),
    ...(policy.turnKind !== undefined ? { turnKind: policy.turnKind } : {}),
  };
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (typeof value === "object" && value !== null) {
    const input = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort(compareStrings)) {
      const entry = input[key];
      if (entry !== undefined) {
        output[key] = sortJsonValue(entry);
      }
    }
    return output;
  }
  return value;
}

export function serializeIntelligenceSnapshot(snapshot: IntelligenceRouterSnapshot): string {
  const normalized: IntelligenceRouterSnapshot = {
    version: INTELLIGENCE_SNAPSHOT_VERSION,
    policy: clonePolicy(snapshot.policy),
    runtimes: [...snapshot.runtimes].sort(compareById).map(cloneRuntime),
    knowledge: [...snapshot.knowledge].sort(compareById).map(cloneKnowledge),
    ...(snapshot.corpusDocuments && snapshot.corpusDocuments.length > 0
      ? {
          corpusDocuments: [...snapshot.corpusDocuments].sort(compareById).map(cloneCorpusDocument),
        }
      : {}),
    ...(snapshot.runtimeHealth && Object.keys(snapshot.runtimeHealth).length > 0
      ? { runtimeHealth: sortHealthRecord(snapshot.runtimeHealth) }
      : {}),
  };
  return JSON.stringify(sortJsonValue(normalized));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Invalid intelligence snapshot: expected string for ${field}`);
  }
  return value;
}

function assertBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Invalid intelligence snapshot: expected boolean for ${field}`);
  }
  return value;
}

function assertFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid intelligence snapshot: expected finite number for ${field}`);
  }
  return value;
}

function assertStringArray(value: unknown, field: string): ReadonlyArray<string> {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid intelligence snapshot: expected array for ${field}`);
  }
  return value.map((item, idx) => assertString(item, `${field}[${idx}]`));
}

function parseHealthStatus(value: unknown, field: string): RuntimeHealthStatus {
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid intelligence snapshot: expected object for ${field}`);
  }
  const healthy = assertBoolean(value.healthy, `${field}.healthy`);
  const latencyMs =
    value.latencyMs !== undefined
      ? assertFiniteNumber(value.latencyMs, `${field}.latencyMs`)
      : undefined;
  if (latencyMs !== undefined && latencyMs < 0) {
    throw new Error(`Invalid intelligence snapshot: negative latencyMs for ${field}`);
  }
  return {
    healthy,
    ...(latencyMs !== undefined ? { latencyMs } : {}),
  };
}

function parseHealthRecord(
  value: unknown,
  field: string,
): Readonly<Record<string, RuntimeHealthStatus>> {
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid intelligence snapshot: expected object for ${field}`);
  }
  const result: Record<string, RuntimeHealthStatus> = {};
  for (const key of Object.keys(value)) {
    result[key] = parseHealthStatus(value[key], `${field}.${key}`);
  }
  return sortHealthRecord(result);
}

function parsePolicy(value: unknown): AiRoutingPolicy {
  if (!isPlainRecord(value)) {
    throw new Error("Invalid intelligence snapshot: expected object for policy");
  }
  const preferLocal = assertBoolean(value.preferLocal, "policy.preferLocal");
  const localityRaw = assertString(value.locality, "policy.locality");
  if (!VALID_LOCALITIES.has(localityRaw as AiExecutionLocality)) {
    throw new Error(`Invalid intelligence snapshot: unknown policy.locality "${localityRaw}"`);
  }
  const fallbackOrder = assertStringArray(value.fallbackOrder, "policy.fallbackOrder");
  const maxLatencyMs =
    value.maxLatencyMs !== undefined
      ? assertFiniteNumber(value.maxLatencyMs, "policy.maxLatencyMs")
      : undefined;
  if (maxLatencyMs !== undefined && maxLatencyMs < 0) {
    throw new Error("Invalid intelligence snapshot: negative policy.maxLatencyMs");
  }
  const airgapped =
    value.airgapped !== undefined ? assertBoolean(value.airgapped, "policy.airgapped") : undefined;

  let routingMode: AiRoutingMode | undefined;
  if (value.routingMode !== undefined) {
    const modeRaw = assertString(value.routingMode, "policy.routingMode");
    if (!VALID_ROUTING_MODES.has(modeRaw as AiRoutingMode)) {
      throw new Error(`Invalid intelligence snapshot: unknown policy.routingMode "${modeRaw}"`);
    }
    routingMode = modeRaw as AiRoutingMode;
  }

  let turnKind: AiTurnKind | undefined;
  if (value.turnKind !== undefined) {
    const kindRaw = assertString(value.turnKind, "policy.turnKind");
    if (!VALID_TURN_KINDS.has(kindRaw as AiTurnKind)) {
      throw new Error(`Invalid intelligence snapshot: unknown policy.turnKind "${kindRaw}"`);
    }
    turnKind = kindRaw as AiTurnKind;
  }

  const runtimeHealth =
    value.runtimeHealth !== undefined
      ? parseHealthRecord(value.runtimeHealth, "policy.runtimeHealth")
      : undefined;

  return {
    preferLocal,
    locality: localityRaw as AiExecutionLocality,
    fallbackOrder,
    ...(maxLatencyMs !== undefined ? { maxLatencyMs } : {}),
    ...(airgapped !== undefined ? { airgapped } : {}),
    ...(routingMode !== undefined ? { routingMode } : {}),
    ...(runtimeHealth !== undefined ? { runtimeHealth } : {}),
    ...(turnKind !== undefined ? { turnKind } : {}),
  };
}

function parseRuntime(value: unknown, idx: number): LocalAiRuntimeContract {
  const prefix = `runtimes[${idx}]`;
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid intelligence snapshot: expected object for ${prefix}`);
  }
  let locality: "local" | "remote" | undefined;
  if (value.locality !== undefined) {
    if (value.locality !== "local" && value.locality !== "remote") {
      throw new Error(`Invalid intelligence snapshot: invalid ${prefix}.locality`);
    }
    locality = value.locality;
  }
  return {
    id: assertString(value.id, `${prefix}.id`),
    provider: assertString(value.provider, `${prefix}.provider`),
    modelId: assertString(value.modelId, `${prefix}.modelId`),
    endpointUrl: assertString(value.endpointUrl, `${prefix}.endpointUrl`),
    supportsStreaming: assertBoolean(value.supportsStreaming, `${prefix}.supportsStreaming`),
    contextWindow: assertFiniteNumber(value.contextWindow, `${prefix}.contextWindow`),
    ...(locality !== undefined ? { locality } : {}),
  };
}

function parseProvenance(value: unknown, prefix: string): ProvenanceRef {
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid intelligence snapshot: expected object for ${prefix}`);
  }
  const locator =
    value.locator !== undefined ? assertString(value.locator, `${prefix}.locator`) : undefined;
  return {
    sourceId: assertString(value.sourceId, `${prefix}.sourceId`),
    uri: assertString(value.uri, `${prefix}.uri`),
    ...(locator !== undefined ? { locator } : {}),
    capturedAtIso: assertString(value.capturedAtIso, `${prefix}.capturedAtIso`),
  };
}

function parseKnowledgeRecord(value: unknown, idx: number): KnowledgeRecord {
  const prefix = `knowledge[${idx}]`;
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid intelligence snapshot: expected object for ${prefix}`);
  }
  if (!Array.isArray(value.provenance)) {
    throw new Error(`Invalid intelligence snapshot: expected array for ${prefix}.provenance`);
  }
  return {
    id: assertString(value.id, `${prefix}.id`),
    corpusId: assertString(value.corpusId, `${prefix}.corpusId`),
    title: assertString(value.title, `${prefix}.title`),
    summary: assertString(value.summary, `${prefix}.summary`),
    tags: assertStringArray(value.tags, `${prefix}.tags`),
    provenance: value.provenance.map((ref, refIdx) =>
      parseProvenance(ref, `${prefix}.provenance[${refIdx}]`),
    ),
  };
}

function parseCorpusDocument(value: unknown, idx: number): CorpusDocumentRef {
  const prefix = `corpusDocuments[${idx}]`;
  if (!isPlainRecord(value)) {
    throw new Error(`Invalid intelligence snapshot: expected object for ${prefix}`);
  }
  return {
    id: assertString(value.id, `${prefix}.id`),
    corpusId: assertString(value.corpusId, `${prefix}.corpusId`),
    path: assertString(value.path, `${prefix}.path`),
    contentHash: assertString(value.contentHash, `${prefix}.contentHash`),
    byteLength: assertFiniteNumber(value.byteLength, `${prefix}.byteLength`),
  };
}

export function parseIntelligenceSnapshot(json: string): IntelligenceRouterSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new Error(
      `Invalid intelligence snapshot JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (!isPlainRecord(parsed)) {
    throw new Error("Invalid intelligence snapshot: root value must be an object");
  }
  if (parsed.version !== INTELLIGENCE_SNAPSHOT_VERSION) {
    throw new Error(
      `Unsupported intelligence snapshot version: ${String(parsed.version)} (expected ${INTELLIGENCE_SNAPSHOT_VERSION})`,
    );
  }
  if (!Array.isArray(parsed.runtimes)) {
    throw new Error("Invalid intelligence snapshot: runtimes must be an array");
  }
  if (!Array.isArray(parsed.knowledge)) {
    throw new Error("Invalid intelligence snapshot: knowledge must be an array");
  }

  const corpusDocuments =
    parsed.corpusDocuments !== undefined
      ? (() => {
          if (!Array.isArray(parsed.corpusDocuments)) {
            throw new Error("Invalid intelligence snapshot: corpusDocuments must be an array");
          }
          return parsed.corpusDocuments.map(parseCorpusDocument);
        })()
      : undefined;

  const runtimeHealth =
    parsed.runtimeHealth !== undefined
      ? parseHealthRecord(parsed.runtimeHealth, "runtimeHealth")
      : undefined;

  return {
    version: INTELLIGENCE_SNAPSHOT_VERSION,
    policy: parsePolicy(parsed.policy),
    runtimes: parsed.runtimes.map(parseRuntime),
    knowledge: parsed.knowledge.map(parseKnowledgeRecord),
    ...(corpusDocuments !== undefined ? { corpusDocuments } : {}),
    ...(runtimeHealth !== undefined ? { runtimeHealth } : {}),
  };
}

function meetsLatencyPolicy(
  health: RuntimeHealthStatus | undefined,
  maxLatencyMs: number | undefined,
): boolean {
  if (maxLatencyMs === undefined) return true;
  if (!Number.isFinite(maxLatencyMs) || maxLatencyMs < 0) return false;
  if (health?.latencyMs === undefined) return true;
  return (
    Number.isFinite(health.latencyMs) && health.latencyMs >= 0 && health.latencyMs <= maxLatencyMs
  );
}

function resolveEffectiveHealth(
  runtimeId: string,
  policyHealth: Readonly<Record<string, RuntimeHealthStatus>> | undefined,
  storedHealth: ReadonlyMap<string, RuntimeHealthStatus>,
): RuntimeHealthStatus | undefined {
  return policyHealth?.[runtimeId] ?? storedHealth.get(runtimeId);
}

function buildOrderedCandidates(
  runtimes: ReadonlyMap<string, LocalAiRuntimeContract>,
  fallbackOrder: ReadonlyArray<string>,
): ReadonlyArray<LocalAiRuntimeContract> {
  const ordered: LocalAiRuntimeContract[] = [];
  const seen = new Set<string>();

  for (const preferredId of fallbackOrder) {
    if (seen.has(preferredId)) continue;
    const runtime = runtimes.get(preferredId);
    if (runtime) {
      ordered.push(runtime);
      seen.add(preferredId);
    }
  }

  for (const runtime of runtimes.values()) {
    if (!seen.has(runtime.id)) {
      ordered.push(runtime);
      seen.add(runtime.id);
    }
  }

  return ordered;
}

function buildDecision(
  runtime: LocalAiRuntimeContract,
  reason: string,
  options: {
    readonly airgapped: boolean;
    readonly fallbackUsed: boolean;
    readonly latencyMs: number | undefined;
  },
): AiRoutingDecision {
  return {
    runtimeId: runtime.id,
    locality: isLocalRuntime(runtime) ? "local" : "remote",
    reason,
    ...(options.airgapped ? { airgapped: true } : {}),
    ...(options.fallbackUsed ? { fallbackUsed: true } : {}),
    ...(options.latencyMs !== undefined ? { latencyMs: options.latencyMs } : {}),
  };
}

function selectFromCandidates(
  ordered: ReadonlyArray<LocalAiRuntimeContract>,
  policy: AiRoutingPolicy,
  storedHealth: ReadonlyMap<string, RuntimeHealthStatus>,
): AiRoutingDecision | null {
  const airgapped = policy.airgapped === true || policy.routingMode === "airgapped";
  const localOnly = airgapped || policy.routingMode === "local-only";
  const remoteOnly = !airgapped && policy.routingMode === "remote-only";

  const preferLocalEffective =
    airgapped || localOnly
      ? true
      : remoteOnly || policy.routingMode === "remote-first"
        ? false
        : policy.routingMode === "local-first"
          ? true
          : policy.preferLocal;

  const eligible: Array<{
    readonly runtime: LocalAiRuntimeContract;
    readonly local: boolean;
    readonly health: RuntimeHealthStatus | undefined;
  }> = [];

  for (const runtime of ordered) {
    const local = isLocalRuntime(runtime);
    if (airgapped && !isAirgapAllowedRuntime(runtime)) continue;
    if (localOnly && !local) continue;
    if (remoteOnly && local) continue;

    const health = resolveEffectiveHealth(runtime.id, policy.runtimeHealth, storedHealth);
    if (health !== undefined && !health.healthy) continue;
    if (!meetsLatencyPolicy(health, policy.maxLatencyMs)) continue;

    eligible.push({ runtime, local, health });
  }

  if (eligible.length === 0) return null;

  const topPreferredId = policy.fallbackOrder[0];

  if (airgapped) {
    const first = eligible[0];
    if (!first) return null;
    return buildDecision(first.runtime, "selected loopback runtime under airgapped isolation", {
      airgapped: true,
      fallbackUsed: topPreferredId !== undefined && first.runtime.id !== topPreferredId,
      latencyMs: first.health?.latencyMs,
    });
  }

  if (preferLocalEffective) {
    const localMatch = eligible.find((entry) => entry.local);
    if (localMatch) {
      const reason =
        policy.turnKind === "auxiliary"
          ? "routed auxiliary turn to healthy local runtime"
          : "selected healthy local runtime within latency policy";
      return buildDecision(localMatch.runtime, reason, {
        airgapped: false,
        fallbackUsed:
          topPreferredId !== undefined &&
          localMatch.runtime.id !== topPreferredId &&
          !ordered.some(
            (candidate) => candidate.id === topPreferredId && !isLocalRuntime(candidate),
          ),
        latencyMs: localMatch.health?.latencyMs,
      });
    }

    const remoteFallback = eligible.find((entry) => !entry.local);
    if (remoteFallback) {
      return buildDecision(
        remoteFallback.runtime,
        "fell back to remote runtime after local runtimes were unavailable or exceeded maxLatencyMs",
        {
          airgapped: false,
          fallbackUsed: true,
          latencyMs: remoteFallback.health?.latencyMs,
        },
      );
    }
    return null;
  }

  if (
    policy.routingMode === "remote-first" ||
    (policy.locality === "remote" && policy.fallbackOrder.length === 0)
  ) {
    const remoteMatch = eligible.find((entry) => !entry.local);
    if (remoteMatch) {
      return buildDecision(remoteMatch.runtime, "selected healthy remote runtime", {
        airgapped: false,
        fallbackUsed: topPreferredId !== undefined && remoteMatch.runtime.id !== topPreferredId,
        latencyMs: remoteMatch.health?.latencyMs,
      });
    }
  }

  const first = eligible[0];
  if (!first) return null;
  const matchedFallbackOrder = policy.fallbackOrder.includes(first.runtime.id);
  return buildDecision(
    first.runtime,
    matchedFallbackOrder ? "matched fallbackOrder preference" : "selected default runtime",
    {
      airgapped: false,
      fallbackUsed: topPreferredId !== undefined && first.runtime.id !== topPreferredId,
      latencyMs: first.health?.latencyMs,
    },
  );
}

export function createHybridIntelligenceRouter(
  options?: HybridIntelligenceRouterOptions,
): HybridIntelligenceRouter {
  const runtimes = new Map<string, LocalAiRuntimeContract>();
  const knowledge = new Map<string, KnowledgeRecord>();
  const corpusDocuments = new Map<string, CorpusDocumentRef>();
  const storedHealth = new Map<string, RuntimeHealthStatus>();
  let currentPolicy = clonePolicy(options?.defaultPolicy ?? DEFAULT_ROUTING_POLICY);

  function applySnapshot(snapshot: IntelligenceRouterSnapshot): void {
    runtimes.clear();
    knowledge.clear();
    corpusDocuments.clear();
    storedHealth.clear();

    currentPolicy = clonePolicy(snapshot.policy);
    for (const runtime of snapshot.runtimes) {
      runtimes.set(runtime.id, cloneRuntime(runtime));
    }
    for (const record of snapshot.knowledge) {
      knowledge.set(record.id, cloneKnowledge(record));
    }
    if (snapshot.corpusDocuments) {
      for (const document of snapshot.corpusDocuments) {
        corpusDocuments.set(document.id, cloneCorpusDocument(document));
      }
    }
    if (snapshot.runtimeHealth) {
      for (const [runtimeId, status] of Object.entries(snapshot.runtimeHealth)) {
        storedHealth.set(runtimeId, cloneHealthStatus(status));
      }
    }
  }

  if (options?.snapshot !== undefined) {
    const initialSnapshot =
      typeof options.snapshot === "string"
        ? parseIntelligenceSnapshot(options.snapshot)
        : options.snapshot;
    applySnapshot(initialSnapshot);
  }

  function queryKnowledgeRecords(
    term: string,
    limit = 10,
    corpusIds?: ReadonlyArray<string>,
  ): ReadonlyArray<KnowledgeRecord> {
    const needle = term.trim().toLowerCase();
    const corpusFilter = corpusIds ? new Set(corpusIds) : null;
    const matches: KnowledgeRecord[] = [];
    for (const record of knowledge.values()) {
      if (corpusFilter && !corpusFilter.has(record.corpusId)) continue;
      if (
        !needle ||
        record.title.toLowerCase().includes(needle) ||
        record.summary.toLowerCase().includes(needle) ||
        record.tags.some((tag) => tag.toLowerCase().includes(needle))
      ) {
        matches.push(cloneKnowledge(record));
        if (matches.length >= limit) break;
      }
    }
    return matches;
  }

  return {
    registerRuntime(runtime) {
      runtimes.set(runtime.id, cloneRuntime(runtime));
    },
    removeRuntime(runtimeId) {
      storedHealth.delete(runtimeId);
      return runtimes.delete(runtimeId);
    },
    listRuntimes() {
      return [...runtimes.values()].map(cloneRuntime);
    },
    setRuntimeHealth(runtimeId, status) {
      storedHealth.set(runtimeId, cloneHealthStatus(status));
    },
    getRuntimeHealth(runtimeId) {
      const status = storedHealth.get(runtimeId);
      return status ? cloneHealthStatus(status) : undefined;
    },
    clearRuntimeHealth(runtimeId) {
      if (runtimeId !== undefined) {
        storedHealth.delete(runtimeId);
        return;
      }
      storedHealth.clear();
    },
    getPolicy() {
      return clonePolicy(currentPolicy);
    },
    setPolicy(policy) {
      currentPolicy = clonePolicy(policy);
    },
    updatePolicy(patch) {
      currentPolicy = clonePolicy({
        ...currentPolicy,
        ...patch,
      });
      return clonePolicy(currentPolicy);
    },
    selectRuntime(policy) {
      const effectivePolicy = policy ?? currentPolicy;
      const ordered = buildOrderedCandidates(runtimes, effectivePolicy.fallbackOrder);
      return selectFromCandidates(ordered, effectivePolicy, storedHealth);
    },
    routeTurn(overrides) {
      const mergedPolicy = overrides
        ? clonePolicy({
            ...currentPolicy,
            ...overrides,
          })
        : currentPolicy;
      const ordered = buildOrderedCandidates(runtimes, mergedPolicy.fallbackOrder);
      return selectFromCandidates(ordered, mergedPolicy, storedHealth);
    },
    upsertKnowledge(record) {
      knowledge.set(record.id, cloneKnowledge(record));
    },
    removeKnowledge(recordId) {
      return knowledge.delete(recordId);
    },
    queryKnowledge(term, limit = 10) {
      return queryKnowledgeRecords(term, limit);
    },
    upsertCorpusDocument(document) {
      corpusDocuments.set(document.id, cloneCorpusDocument(document));
    },
    listCorpusDocuments(corpusId) {
      const docs: CorpusDocumentRef[] = [];
      for (const doc of corpusDocuments.values()) {
        if (corpusId === undefined || doc.corpusId === corpusId) {
          docs.push(cloneCorpusDocument(doc));
        }
      }
      return docs;
    },
    queryResearch(query) {
      const ordered = buildOrderedCandidates(runtimes, query.policy.fallbackOrder);
      const decision = selectFromCandidates(ordered, query.policy, storedHealth);
      const records = queryKnowledgeRecords(query.query, query.limit ?? 10, query.corpusIds);
      const corpusFilter = query.corpusIds ? new Set(query.corpusIds) : null;
      const documents: CorpusDocumentRef[] = [];
      for (const doc of corpusDocuments.values()) {
        if (corpusFilter && !corpusFilter.has(doc.corpusId)) continue;
        documents.push(cloneCorpusDocument(doc));
      }
      return { decision, records, documents };
    },
    exportSnapshot() {
      const healthObject: Record<string, RuntimeHealthStatus> = {};
      for (const [runtimeId, status] of storedHealth.entries()) {
        healthObject[runtimeId] = cloneHealthStatus(status);
      }
      return serializeIntelligenceSnapshot({
        version: INTELLIGENCE_SNAPSHOT_VERSION,
        policy: clonePolicy(currentPolicy),
        runtimes: [...runtimes.values()],
        knowledge: [...knowledge.values()],
        ...(corpusDocuments.size > 0 ? { corpusDocuments: [...corpusDocuments.values()] } : {}),
        ...(storedHealth.size > 0 ? { runtimeHealth: healthObject } : {}),
      });
    },
    importSnapshot(json) {
      const snapshot = parseIntelligenceSnapshot(json);
      applySnapshot(snapshot);
      return snapshot;
    },
    clear() {
      runtimes.clear();
      knowledge.clear();
      corpusDocuments.clear();
      storedHealth.clear();
      currentPolicy = clonePolicy(DEFAULT_ROUTING_POLICY);
    },
  };
}
