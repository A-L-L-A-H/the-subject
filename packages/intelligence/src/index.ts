export type AiExecutionLocality = "local" | "remote" | "hybrid";

export interface LocalAiRuntimeContract {
  readonly id: string;
  readonly provider: string;
  readonly modelId: string;
  readonly endpointUrl: string;
  readonly supportsStreaming: boolean;
  readonly contextWindow: number;
}

export interface AiRoutingPolicy {
  readonly preferLocal: boolean;
  readonly locality: AiExecutionLocality;
  readonly fallbackOrder: ReadonlyArray<string>;
  readonly maxLatencyMs?: number;
}

export interface AiRoutingDecision {
  readonly runtimeId: string;
  readonly locality: AiExecutionLocality;
  readonly reason: string;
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

export interface IntelligenceRegistry {
  readonly registerRuntime: (runtime: LocalAiRuntimeContract) => void;
  readonly listRuntimes: () => ReadonlyArray<LocalAiRuntimeContract>;
  readonly selectRuntime: (policy: AiRoutingPolicy) => AiRoutingDecision | null;
  readonly upsertKnowledge: (record: KnowledgeRecord) => void;
  readonly queryKnowledge: (term: string, limit?: number) => ReadonlyArray<KnowledgeRecord>;
}

/**
 * In-memory registry landing zone for mw-moonwitness local-ai, ai-routing, knowledge, corpus, and research adapters.
 */
export function createIntelligenceRegistry(): IntelligenceRegistry {
  const runtimes = new Map<string, LocalAiRuntimeContract>();
  const knowledge = new Map<string, KnowledgeRecord>();

  return {
    registerRuntime(runtime) {
      runtimes.set(runtime.id, runtime);
    },
    listRuntimes() {
      return [...runtimes.values()];
    },
    selectRuntime(policy) {
      for (const preferredId of policy.fallbackOrder) {
        if (runtimes.has(preferredId)) {
          return {
            runtimeId: preferredId,
            locality: policy.locality,
            reason: "matched fallbackOrder preference",
          };
        }
      }
      const first = runtimes.values().next().value;
      if (!first) return null;
      return {
        runtimeId: first.id,
        locality: policy.preferLocal ? "local" : policy.locality,
        reason: policy.preferLocal
          ? "selected first available local runtime"
          : "selected default runtime",
      };
    },
    upsertKnowledge(record) {
      knowledge.set(record.id, record);
    },
    queryKnowledge(term, limit = 10) {
      const needle = term.trim().toLowerCase();
      if (!needle) return [...knowledge.values()].slice(0, limit);
      return [...knowledge.values()]
        .filter(
          (record) =>
            record.title.toLowerCase().includes(needle) ||
            record.summary.toLowerCase().includes(needle) ||
            record.tags.some((tag) => tag.toLowerCase().includes(needle)),
        )
        .slice(0, limit);
    },
  };
}
