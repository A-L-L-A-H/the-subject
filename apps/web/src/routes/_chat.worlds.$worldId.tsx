import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { WorldHomeView } from "../components/worlds/WorldHomeView";
import { worldHomeLoader } from "./_chat.worlds";
import { type WorldHomeModel } from "@thesubject/contracts/worlds";
import { type WorldDefinition, type WorldId } from "@thesubject/contracts/worlds";

function WorldHomePage() {
  const { _worldId, worldDefinitions, homeModel } = useLoaderData({
    strict: false,
  }) as {
    _worldId: WorldId;
    worldDefinitions: Map<WorldId, WorldDefinition>;
    homeModel: WorldHomeModel;
  };

  return (
    <WorldHomeView
      model={homeModel}
      allWorlds={worldDefinitions}
      onWorldSelect={() => {}}
      onUniversalTaskApprove={() => {}}
      onUniversalTaskReject={() => {}}
    />
  );
}

export const Route = createFileRoute("/_chat/worlds/$worldId")({
  loader: worldHomeLoader,
  component: WorldHomePage,
});
