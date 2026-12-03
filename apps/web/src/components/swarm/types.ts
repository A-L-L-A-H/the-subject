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

/** Persisted verdict decision values returned by the server */
export type VerdictDecision = "approve" | "reject" | "request_changes" | ReviewVerdict;

/** Persisted worker assignment record (optional metadata preserved when absent) */
export interface WorkerAssignment {
  swarmSessionId: string;
  workerId: string;
  commandId?: string;
  name?: string;
  role?: WorkerRole;
  wave?: string;
  modelTier?: string;
  brief?: string;
  ownerFiles?: string[];
  state?: WorkerState;
  remoteEnvironmentId?: string;
  remoteThreadId?: string;
  assignedAt: string;
  updatedAt: string;
}

/** Persisted prosecutor review verdict record */
export interface VerdictRecord {
  workerId: string;
  round: number;
  verdict: VerdictDecision;
  reviewerId: string;
  timestamp: string;
  reasoning?: string;
  wave?: string;
  modelTier?: string;
}

export type ScopeViolationType = "outside_owner_files";

/** Persisted GitHygieneGuard scope violation record */
export interface ScopeViolation {
  workerId: string;
  filePath: string;
  ownerFiles: string[];
  violationType: ScopeViolationType;
  detectedAt: string;
  guardRunId: string;
  swarmSessionId?: string;
  wave?: string;
}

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
  reviewRounds: number; // r1, r2 counter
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
  dependencies: string[]; // edges to other nodes
}

export interface ScopeRadarData {
  nodes: ScopeNode[];
  violations: string[]; // worker IDs with scope violations
}

/** Telegraphic feed entry */
export interface TelegraphicEntry {
  seq: number;
  agent: string;
  status: WorkerState;
  delta: string; // one-liner summary
  timestamp: string;
  // Expanded data for side drawer
  fullDiff?: string;
  testOutput?: string;
  attackVectors?: string[];
}

export type SwarmViewMode = "swimlanes" | "radar" | "feed";

/** Drag item for reordering */
export interface DragItem {
  workerId: string;
  waveId: WaveId;
  index: number;
}
