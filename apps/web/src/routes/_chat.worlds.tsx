import { createFileRoute } from "@tanstack/react-router";
import { useLoaderData } from "@tanstack/react-router";
import { T, Var } from "gt-react";
import { WorldGatewayPage } from "../pages/WorldGatewayPage";
import { WorldHomeView } from "../components/worlds/WorldHomeView";
import { CanonExplorerEngine } from "../components/worlds/CanonExplorerEngine";
import {
  WorldId,
  type WorldDefinition,
  type WorldGatewayState,
  type WorldHomeModel,
  type WorldGatewayAction,
  type UniversalTaskPlan,
  type UniversalTaskPlanStep,
} from "@thesubject/contracts/worlds";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Badge } from "../components/ui/badge";

// Mock API functions - replace with actual API calls
async function fetchWorldGatewayState(): Promise<WorldGatewayState> {
  const response = await fetch("/api/worlds/gateway");
  if (!response.ok) throw new Error("Failed to fetch gateway state");
  return response.json();
}

async function fetchWorldDefinitions(): Promise<Map<WorldId, WorldDefinition>> {
  const response = await fetch("/api/worlds/definitions");
  if (!response.ok) throw new Error("Failed to fetch world definitions");
  const data = await response.json();
  return new Map(Object.entries(data));
}

async function fetchWorldHomeModel(worldId: WorldId): Promise<WorldHomeModel> {
  const response = await fetch(`/api/worlds/${worldId}/home`);
  if (!response.ok) throw new Error("Failed to fetch world home model");
  return response.json();
}

async function executeGatewayAction(action: WorldGatewayAction): Promise<void> {
  const response = await fetch("/api/worlds/gateway/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action),
  });
  if (!response.ok) throw new Error("Failed to execute action");
}

async function approveUniversalTask(plan: UniversalTaskPlan, stepId: string): Promise<void> {
  const response = await fetch("/api/worlds/universal-tasks/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planId: plan.id, stepId }),
  });
  if (!response.ok) throw new Error("Failed to approve task");
}

async function rejectUniversalTask(plan: UniversalTaskPlan, stepId: string, reason: string): Promise<void> {
  const response = await fetch("/api/worlds/universal-tasks/reject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planId: plan.id, stepId, reason }),
  });
  if (!response.ok) throw new Error("Failed to reject task");
}

// Gateway Layout Component
function GatewayLayout() {
  const { gatewayState, worldDefinitions } = useLoaderData() as {
    gatewayState: WorldGatewayState;
    worldDefinitions: Map<WorldId, WorldDefinition>;
  };

  const queryClient = useQueryClient();

  const executeAction = useMutation({
    mutationFn: executeGatewayAction,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gatewayState"] });
    },
  });

  const handleAction = (action: WorldGatewayAction) => {
    executeAction.mutate(action);
  };

  return (
    <WorldGatewayPage
      state={gatewayState}
      worldDefinitions={worldDefinitions}
      onAction={handleAction}
    />
  );
}

// World Home Layout Component
function WorldHomeLayout() {
  const { worldId: _worldId, worldDefinitions, homeModel } = useLoaderData() as {
    worldId: WorldId;
    worldDefinitions: Map<WorldId, WorldDefinition>;
    homeModel: WorldHomeModel;
  };

  const queryClient = useQueryClient();

  const handleWorldSelect = (worldId: WorldId) => {
    // Navigate to world home or gateway
    window.location.href = `/chat/worlds/${worldId}`;
  };

  const handleApprove = (plan: UniversalTaskPlan, stepId: string) => {
    approveUniversalTask(plan, stepId).then(() => {
      queryClient.invalidateQueries({ queryKey: ["gatewayState"] });
    });
  };

  const handleReject = (plan: UniversalTaskPlan, stepId: string, reason: string) => {
    rejectUniversalTask(plan, stepId, reason).then(() => {
      queryClient.invalidateQueries({ queryKey: ["gatewayState"] });
    });
  };

  return (
    <WorldHomeView
      model={homeModel}
      allWorlds={worldDefinitions}
      onWorldSelect={handleWorldSelect}
      onUniversalTaskApprove={handleApprove}
      onUniversalTaskReject={handleReject}
    />
  );
}

// Canon Explorer Standalone Route
function CanonExplorerPage() {
  const { worldId: _worldId, worldDefinitions, config } = useLoaderData() as {
    worldId: "crayon" | "sin-can" | "mythos";
    worldDefinitions: Map<WorldId, WorldDefinition>;
    config: import("@thesubject/contracts/worlds").CanonExplorerConfig;
  };

  return (
    <div className="h-screen w-full">
      <CanonExplorerEngine
        config={config}
        worldDefinitions={worldDefinitions}
      />
    </div>
  );
}

// Route loader for gateway
async function gatewayLoader() {
  const [gatewayState, worldDefinitions] = await Promise.all([
    fetchWorldGatewayState(),
    fetchWorldDefinitions(),
  ]);
  return { gatewayState, worldDefinitions };
}

// Route loader for world home
async function worldHomeLoader({ params }: { params: { worldId: string } }) {
  const worldId = params.worldId as WorldId;
  const [worldDefinitions, homeModel] = await Promise.all([
    fetchWorldDefinitions(),
    fetchWorldHomeModel(worldId),
  ]);
  return { worldId, worldDefinitions, homeModel };
}

// Route loader for canon explorer
async function canonExplorerLoader({ params }: { params: { worldId: string } }) {
  const worldId = params.worldId as "crayon" | "sin-can" | "mythos";
  const [worldDefinitions, config] = await Promise.all([
    fetchWorldDefinitions(),
    fetch(`/api/worlds/${worldId}/canon-explorer/config`).then(r => r.json()),
  ]);
  return { worldId, worldDefinitions, config };
}

// Root worlds route
export const Route = createFileRoute("/_chat/worlds")({
  loader: gatewayLoader,
  component: GatewayLayout,
});

// World home route
export const WorldHomeRoute = createFileRoute("/_chat/worlds/$worldId")({
  loader: worldHomeLoader,
  component: WorldHomeLayout,
});

// Canon explorer route
export const CanonExplorerRoute = createFileRoute("/_chat/worlds/$worldId/canon")({
  loader: canonExplorerLoader,
  component: CanonExplorerPage,
});

// Pending approvals route
export const ApprovalsRoute = createFileRoute("/_chat/worlds/approvals")({
  loader: gatewayLoader,
  component: function ApprovalsPage() {
    const { gatewayState, worldDefinitions: _worldDefinitions } = useLoaderData() as {
      gatewayState: WorldGatewayState;
      worldDefinitions: Map<WorldId, WorldDefinition>;
    };

    return (
      <div className="min-h-screen bg-background p-6">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-3xl font-bold mb-6">
            <T>Universal Task Approvals</T>
          </h1>
          {gatewayState.pendingApprovals.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                <T>No pending approvals</T>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {gatewayState.pendingApprovals.map((approval) => (
                <Card key={approval.step.id} className="border-warning/50">
                  <CardContent className="p-6">
                    <div className="flex items-start justify-between gap-4 mb-4">
                      <div>
                        <h3 className="text-lg font-semibold">
                          <T><Var>{approval.step.title}</Var></T>
                        </h3>
                        <p className="text-muted-foreground">
                          <T><Var>{approval.step.description}</Var></T>
                        </p>
                      </div>
                      <Badge variant="outline"><T><Var>{approval.step.kind}</Var></T></Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-sm mb-4">
                      <div><span className="text-muted-foreground"><T>World:</T></span> <Badge variant="secondary"><T><Var>{approval.step.world}</Var></T></Badge></div>
                      <div><span className="text-muted-foreground"><T>Involved:</T></span> <div className="flex flex-wrap gap-1 mt-1">{approval.step.involvedWorlds.map(w => <Badge key={w} variant="outline" className="text-xs"><T><Var>{w}</Var></T></Badge>)}</div></div>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="destructive" onClick={() => rejectUniversalTask(approval.plan, approval.step.id, "")}>
                        <T>Reject</T>
                      </Button>
                      <Button onClick={() => approveUniversalTask(approval.plan, approval.step.id)}>
                        <T>Approve</T>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  },
});