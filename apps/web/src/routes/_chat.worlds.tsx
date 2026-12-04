import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { WorldGatewayPage } from "../pages/WorldGatewayPage";
import {
  WorldId,
  type WorldDefinition,
  type WorldGatewayState,
  type WorldHomeModel,
  type WorldGatewayAction,
  type UniversalTaskPlan,
} from "@thesubject/contracts/worlds";
import { useMutation, useQueryClient } from "@tanstack/react-query";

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
  return new Map<WorldId, WorldDefinition>(Object.entries(data) as [WorldId, WorldDefinition][]);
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

export async function approveUniversalTask(plan: UniversalTaskPlan, stepId: string): Promise<void> {
  const response = await fetch("/api/worlds/universal-tasks/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planId: plan.id, stepId }),
  });
  if (!response.ok) throw new Error("Failed to approve task");
}

export async function rejectUniversalTask(
  plan: UniversalTaskPlan,
  stepId: string,
  reason: string,
): Promise<void> {
  const response = await fetch("/api/worlds/universal-tasks/reject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ planId: plan.id, stepId, reason }),
  });
  if (!response.ok) throw new Error("Failed to reject task");
}

// Gateway Layout Component
function GatewayLayout() {
  const { gatewayState, worldDefinitions } = useLoaderData({
    strict: false,
  }) as {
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

// Route loader for gateway
export async function gatewayLoader() {
  const [gatewayState, worldDefinitions] = await Promise.all([
    fetchWorldGatewayState(),
    fetchWorldDefinitions(),
  ]);
  return { gatewayState, worldDefinitions };
}

// Route loader for world home
export async function worldHomeLoader({ params }: { params: { worldId: string } }) {
  const worldId = params.worldId as WorldId;
  const [worldDefinitions, homeModel] = await Promise.all([
    fetchWorldDefinitions(),
    fetchWorldHomeModel(worldId),
  ]);
  return { worldId, worldDefinitions, homeModel };
}

// Route loader for canon explorer
export async function canonExplorerLoader({ params }: { params: { worldId: string } }) {
  const worldId = params.worldId as "crayon" | "sin-can" | "mythos";
  const [worldDefinitions, config] = await Promise.all([
    fetchWorldDefinitions(),
    fetch(`/api/worlds/${worldId}/canon-explorer/config`).then((r) => r.json()),
  ]);
  return { worldId, worldDefinitions, config };
}

// Root worlds route
export const Route = createFileRoute("/_chat/worlds")({
  loader: gatewayLoader,
  component: GatewayLayout,
});
