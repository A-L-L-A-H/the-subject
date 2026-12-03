import { msg, T, Var, useMessages } from "gt-react";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";

import { useSwarm } from "../hooks/useSwarm";
import { WaveSwimlaneView } from "../components/swarm/WaveSwimlaneView";
import { OffloadTelemetryBar } from "../components/swarm/OffloadTelemetryBar";
import { ScopeRadar } from "../components/swarm/ScopeRadar";
import { TelegraphicFeed, TelegraphicSideDrawer } from "../components/swarm/TelegraphicFeed";
import { SwarmViewMode, WorkerCard } from "../components/swarm/types";
import { UnbrokenBadge } from "../components/swarm/UnbrokenBadge";

const ROLE_VARIANTS: Record<
  WorkerCard["role"],
  | "default"
  | "destructive"
  | "error"
  | "info"
  | "outline"
  | "secondary"
  | "success"
  | "warning"
  | "label"
> = {
  coordinator: "label",
  research: "info",
  implementation: "success",
  review: "warning",
  audit: "destructive",
  design: "secondary",
  test: "info",
  monitor: "outline",
  general: "outline",
};

const STATE_VARIANTS: Record<
  WorkerCard["state"],
  | "default"
  | "destructive"
  | "error"
  | "info"
  | "outline"
  | "secondary"
  | "success"
  | "warning"
  | "label"
> = {
  idle: "outline",
  queued: "warning",
  starting: "info",
  running: "success",
  waiting: "warning",
  completed: "success",
  failed: "destructive",
  cancelled: "outline",
  interrupted: "destructive",
};

const ROLE_ICONS: Record<WorkerCard["role"], string> = {
  coordinator: "🎯",
  research: "🔍",
  implementation: "⚙️",
  review: "👁️",
  audit: "🛡️",
  design: "🎨",
  test: "🧪",
  monitor: "📊",
  general: "👤",
};

export function SwarmPage() {
  const {
    swimlanes,
    telemetry,
    scopeRadar,
    telegraphicEntries,
    selectedWorkerId,
    selectedEntry,
    viewMode,
    isLoading,
    error,
    selectWorker,
    selectEntry,
    setViewMode,
    reorderWorker,
    refresh,
  } = useSwarm();

  const selectedWorker = (() => {
    if (!selectedWorkerId) return null;
    for (const swimlane of swimlanes) {
      const worker = swimlane.workers.find((w) => w.id === selectedWorkerId);
      if (worker) return worker;
    }
    return null;
  })();

  const allWorkers = swimlanes.flatMap((s) => s.workers);

  // Feed entries address workers by display name; the selection state is keyed by id.
  const selectWorkerByName = (name: string) => {
    const worker = allWorkers.find((w) => w.name === name || w.id === name);
    selectWorker(worker?.id ?? null);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[500px]">
        <div className="flex flex-col items-center gap-4 text-muted-foreground">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
          <T>Loading swarm data...</T>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-[500px]">
        <div className="text-center text-destructive">
          <T>Error loading swarm: </T>
          <Var>{error}</Var>
          <Button onClick={refresh} className="mt-4">
            <T>Retry</T>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[calc(100vh-200px)] bg-background">
      {/* Offload Telemetry Bar */}
      <OffloadTelemetryBar telemetry={telemetry} />

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header & Tabs */}
        <div className="px-4 py-3 border-b bg-card/50 backdrop-blur-sm sticky top-[38px] z-30">
          <div className="flex items-center justify-between gap-4 mb-3">
            <div>
              <h1 className="text-xl font-semibold text-foreground">
                <T>Swarm Dashboard</T>
              </h1>
              <p className="text-sm text-muted-foreground">
                <T>
                  <Var>{swimlanes.reduce((sum, s) => sum + s.workers.length, 0)}</Var> workers
                  across <Var>{swimlanes.length}</Var> waves
                </T>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={refresh}>
                <T>Refresh</T>
              </Button>
            </div>
          </div>

          <ToggleGroup
            value={[viewMode]}
            onValueChange={(values) => {
              const next = values[0] as SwarmViewMode | undefined;
              if (next) setViewMode(next);
            }}
            className="grid w-full grid-cols-3"
          >
            <ToggleGroupItem value="swimlanes">
              <T>Swimlanes</T>
            </ToggleGroupItem>
            <ToggleGroupItem value="radar">
              <T>Scope Radar</T>
            </ToggleGroupItem>
            <ToggleGroupItem value="feed">
              <T>Telegraphic Feed</T>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {/* Tab Content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {viewMode === "swimlanes" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <WaveSwimlaneView
                swimlanes={swimlanes}
                onReorder={reorderWorker}
                onWorkerClick={(worker) => selectWorker(worker.id)}
                selectedWorkerId={selectedWorkerId}
                className="flex-1 overflow-auto p-4"
              />

              {/* Selected Worker Detail Panel */}
              {selectedWorker && (
                <div className="border-t bg-card/50 backdrop-blur-sm p-4">
                  <WorkerDetailPanel worker={selectedWorker} onClose={() => selectWorker(null)} />
                </div>
              )}
            </div>
          )}

          {viewMode === "radar" && (
            <div className="flex-1 flex flex-col overflow-hidden p-4">
              <ScopeRadar
                data={scopeRadar}
                workers={allWorkers}
                selectedWorkerId={selectedWorkerId}
                onWorkerSelect={selectWorker}
                className="flex-1"
              />
            </div>
          )}

          {viewMode === "feed" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <TelegraphicFeed
                entries={telegraphicEntries}
                selectedEntry={selectedEntry}
                onSelectEntry={selectEntry}
                onWorkerSelect={selectWorkerByName}
                className="flex-1"
              />
            </div>
          )}
        </div>
      </div>

      {/* Telegraphic Side Drawer */}
      <TelegraphicSideDrawer entry={selectedEntry} onClose={() => selectEntry(null)} />
    </div>
  );
}

function WorkerDetailPanel({ worker, onClose }: { worker: WorkerCard; onClose: () => void }) {
  const m = useMessages();
  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <span className="text-3xl" aria-hidden="true">
            {ROLE_ICONS[worker.role]}
          </span>
          <div>
            <h3 className="text-lg font-semibold text-foreground">{worker.name}</h3>
            <p className="text-sm text-muted-foreground">{worker.brief}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={m(msg("Close detail panel"))}
        >
          ✕
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">
            <T>Wave</T>
          </label>
          <Badge variant="outline">{worker.wave}</Badge>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">
            <T>Role</T>
          </label>
          <Badge variant={ROLE_VARIANTS[worker.role]}>{worker.role}</Badge>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">
            <T>Model Tier</T>
          </label>
          <Badge variant="outline">{worker.modelTier.toUpperCase()}</Badge>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">
            <T>State</T>
          </label>
          <Badge variant={STATE_VARIANTS[worker.state]}>{worker.state}</Badge>
        </div>
      </div>

      {/* Review Status */}
      <div className="mb-4 p-3 bg-muted/50 rounded-lg">
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-muted-foreground">
            <T>Review Status:</T>
          </span>
          <UnbrokenBadge verdict={worker.reviewStatus} rounds={worker.reviewRounds} />
        </div>
      </div>

      {/* Owner Files */}
      {worker.ownerFiles.length > 0 && (
        <div className="mb-4">
          <label className="text-xs font-medium text-muted-foreground block mb-2">
            <T>
              Owner Files (<Var>{worker.ownerFiles.length}</Var>)
            </T>
          </label>
          <div className="flex flex-wrap gap-2">
            {worker.ownerFiles.map((file) => (
              <Badge key={file} variant="outline" size="sm">
                {file}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Timestamps */}
      <div className="grid grid-cols-2 gap-4 text-sm text-muted-foreground border-t pt-4">
        <div>
          <span className="font-medium">
            <T>Assigned:</T>
          </span>
          <span className="ml-2">
            <Var>{new Date(worker.assignedAt).toLocaleString()}</Var>
          </span>
        </div>
        <div>
          <span className="font-medium">
            <T>Updated:</T>
          </span>
          <span className="ml-2">
            <Var>{new Date(worker.updatedAt).toLocaleString()}</Var>
          </span>
        </div>
      </div>
    </div>
  );
}
