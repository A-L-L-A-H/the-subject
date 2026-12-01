export type AiExecutionLocality = "local" | "remote" | "hybrid";

export type AiRoutingMode =
  | "local-first"
  | "local-only"
  | "hybrid"
  | "remote-first"
  | "remote-only"
  | "airgapped";

export type AiTurnKind = "primary" | "auxiliary";

export interface RuntimeHealthStatus {
  readonly healthy: boolean;
  readonly latencyMs?: number;
}

export interface LocalAiRuntimeContract {
  readonly id: string;
  readonly provider: string;
  readonly modelId: string;
  readonly endpointUrl: string;
  readonly supportsStreaming: boolean;
  readonly contextWindow: number;
  readonly locality?: "local" | "remote";
}

export interface AiRoutingPolicy {
  readonly preferLocal: boolean;
  readonly locality: AiExecutionLocality;
  readonly fallbackOrder: ReadonlyArray<string>;
  readonly maxLatencyMs?: number;
  readonly airgapped?: boolean;
  readonly routingMode?: AiRoutingMode;
  readonly runtimeHealth?: Readonly<Record<string, RuntimeHealthStatus>>;
  readonly turnKind?: AiTurnKind;
}

export interface AiRoutingDecision {
  readonly runtimeId: string;
  readonly locality: AiExecutionLocality;
  readonly reason: string;
  readonly airgapped?: boolean;
  readonly fallbackUsed?: boolean;
  readonly latencyMs?: number;
}

export interface ProvenanceRef {
  readonly sourceId: string;
  readonly uri: string;
  readonly locator?: string;
  readonly capturedAtIso: string;
}

export interface KnowledgeRecord {
  readonly id: string;
  readonly corpusId: string;
  readonly title: string;
  readonly summary: string;
  readonly tags: ReadonlyArray<string>;
  readonly provenance: ReadonlyArray<ProvenanceRef>;
}

export interface CorpusDocumentRef {
  readonly id: string;
  readonly corpusId: string;
  readonly path: string;
  readonly contentHash: string;
  readonly byteLength: number;
}

export interface ResearchQueryContract {
  readonly query: string;
  readonly corpusIds?: ReadonlyArray<string>;
  readonly limit?: number;
  readonly policy: AiRoutingPolicy;
}

export interface ResearchQueryResult {
  readonly decision: AiRoutingDecision | null;
  readonly records: ReadonlyArray<KnowledgeRecord>;
  readonly documents: ReadonlyArray<CorpusDocumentRef>;
}

export interface IntelligenceRegistry {
  readonly registerRuntime: (runtime: LocalAiRuntimeContract) => void;
  readonly listRuntimes: () => ReadonlyArray<LocalAiRuntimeContract>;
  readonly selectRuntime: (policy: AiRoutingPolicy) => AiRoutingDecision | null;
  readonly upsertKnowledge: (record: KnowledgeRecord) => void;
  readonly queryKnowledge: (term: string, limit?: number) => ReadonlyArray<KnowledgeRecord>;
}

export const INTELLIGENCE_SNAPSHOT_VERSION = 1 as const;

export interface IntelligenceRouterSnapshot {
  readonly version: typeof INTELLIGENCE_SNAPSHOT_VERSION;
  readonly policy: AiRoutingPolicy;
  readonly runtimes: ReadonlyArray<LocalAiRuntimeContract>;
  readonly knowledge: ReadonlyArray<KnowledgeRecord>;
  readonly corpusDocuments?: ReadonlyArray<CorpusDocumentRef>;
  readonly runtimeHealth?: Readonly<Record<string, RuntimeHealthStatus>>;
}

export interface HybridIntelligenceRouterOptions {
  readonly defaultPolicy?: AiRoutingPolicy;
  readonly snapshot?: string | IntelligenceRouterSnapshot;
}

export interface HybridIntelligenceRouter extends IntelligenceRegistry {
  readonly selectRuntime: (policy?: AiRoutingPolicy) => AiRoutingDecision | null;
  readonly routeTurn: (overrides?: Partial<AiRoutingPolicy>) => AiRoutingDecision | null;
  readonly getPolicy: () => AiRoutingPolicy;
  readonly setPolicy: (policy: AiRoutingPolicy) => void;
  readonly updatePolicy: (patch: Partial<AiRoutingPolicy>) => AiRoutingPolicy;
  readonly removeRuntime: (runtimeId: string) => boolean;
  readonly setRuntimeHealth: (runtimeId: string, status: RuntimeHealthStatus) => void;
  readonly getRuntimeHealth: (runtimeId: string) => RuntimeHealthStatus | undefined;
  readonly clearRuntimeHealth: (runtimeId?: string) => void;
  readonly removeKnowledge: (recordId: string) => boolean;
  readonly upsertCorpusDocument: (document: CorpusDocumentRef) => void;
  readonly listCorpusDocuments: (corpusId?: string) => ReadonlyArray<CorpusDocumentRef>;
  readonly queryResearch: (query: ResearchQueryContract) => ResearchQueryResult;
  readonly exportSnapshot: () => string;
  readonly importSnapshot: (json: string) => IntelligenceRouterSnapshot;
  readonly clear: () => void;
}
