export {
  INTELLIGENCE_SNAPSHOT_VERSION,
  type AiExecutionLocality,
  type AiRoutingDecision,
  type AiRoutingMode,
  type AiRoutingPolicy,
  type AiTurnKind,
  type CorpusDocumentRef,
  type HybridIntelligenceRouter,
  type HybridIntelligenceRouterOptions,
  type IntelligenceRegistry,
  type IntelligenceRouterSnapshot,
  type KnowledgeRecord,
  type LocalAiRuntimeContract,
  type ProvenanceRef,
  type ResearchQueryContract,
  type ResearchQueryResult,
  type RuntimeHealthStatus,
} from "./contracts.ts";
export {
  createHybridIntelligenceRouter,
  isAirgapAllowedRuntime,
  isLocalRuntime,
  isLoopbackEndpoint,
  parseIntelligenceSnapshot,
  serializeIntelligenceSnapshot,
} from "./router.ts";
export {
  createLoopbackLocalAiRuntime,
  LocalAiRuntimeConfigError,
  LOCAL_AI_DEFAULT_TIMEOUT_MS,
  LOCAL_AI_MAX_TIMEOUT_MS,
  LOCAL_AI_MIN_TIMEOUT_MS,
  type LoopbackLocalAiRuntimeAdapter,
  type LoopbackLocalAiRuntimeConfig,
} from "./localRuntime.ts";

import type { IntelligenceRegistry } from "./contracts.ts";
import { createHybridIntelligenceRouter } from "./router.ts";

/**
 * In-memory registry landing zone for mw-moonwitness local-ai, ai-routing, knowledge, corpus, and research adapters.
 */
export function createIntelligenceRegistry(): IntelligenceRegistry {
  return createHybridIntelligenceRouter();
}
