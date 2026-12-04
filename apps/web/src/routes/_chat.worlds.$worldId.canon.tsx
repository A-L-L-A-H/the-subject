import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { CanonExplorerEngine } from "../components/worlds/CanonExplorerEngine";
import { canonExplorerLoader } from "./_chat.worlds";
import { type CanonExplorerConfig } from "@thesubject/contracts/worlds";
import {
  type WorldDefinition,
  type WorldId,
} from "@thesubject/contracts/worlds";

function CanonExplorerPage() {
  const { _worldId, worldDefinitions, config } = useLoaderData({
    strict: false,
  }) as {
    _worldId: WorldId;
    worldDefinitions: Map<WorldId, WorldDefinition>;
    config: CanonExplorerConfig;
  };

  return (
    <CanonExplorerEngine config={config} worldDefinitions={worldDefinitions} />
  );
}

export const Route = createFileRoute("/_chat/worlds/$worldId/canon")({
  loader: canonExplorerLoader,
  component: CanonExplorerPage,
});
