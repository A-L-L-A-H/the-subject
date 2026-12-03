/** Wave identifier */
export type WaveId = "W1" | "W2" | "W3";

/** Worker role in the swarm */
export type WorkerRole =
  | "coordinator"
  | "research"
  | "implementation"
  | "review"
  | "audit"
  | "design"
  | "test"
  | "monitor"
  | "general";

/** Model tier for a worker */
export type ModelTier = "local" | "tier-1" | "tier-2" | "tier-3" | "tier-4";

/** Worker state in the swarm */
export type WorkerState =
  | "idle"
  | "queued"
  | "starting"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

/** Review verdict from prosecutor review */
export type ReviewVerdict = "UNBROKEN" | "REJECT" | "BLOCKED";

/** Worker card data */
export interface WorkerCard {
  id: string;
  name: string;
  wave: WaveId;
  role: WorkerRole;
  modelTier: ModelTier;
  state: WorkerState;
  ownerFiles: string[];
  reviewStatus: ReviewVerdict | null;
  reviewRounds: number;
  brief: string;
  assignedAt: string;
  updatedAt: string;
}

/** Wave swimlane data */
export interface WaveSwimlane {
  wave: WaveId;
  title: string;
  workers: WorkerCard[];
}

/** Offload telemetry data */
export interface OffloadTelemetry {
  groupLatencyMs: number;
  neverStuckLatencyMs: number;
  localRouterDiscoveries: number;
  offloadRatioPercent: number;
  tokenSavingsEstimate: number;
  routerHealth: "healthy" | "degraded" | "down";
  lastUpdated: string;
}

/** Scope radar node */
export interface ScopeNode {
  id: string;
  label: string;
  workerId: string;
  type: "file" | "directory";
  violations: boolean;
  dependencies: string[];
}

export interface ScopeRadarData {
  nodes: ScopeNode[];
  violations: string[];
}

/** Telegraphic feed entry */
export interface TelegraphicEntry {
  seq: number;
  agent: string;
  status: WorkerState;
  delta: string;
  timestamp: string;
  fullDiff?: string;
  testOutput?: string;
  attackVectors?: string[];
}

export type SwarmViewMode = "swimlanes" | "list" | "radar";

/** Reorder item for swipe reordering */
export interface ReorderItem {
  workerId: string;
  waveId: WaveId;
  index: number;
}
