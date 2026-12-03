import { createFileRoute } from "@tanstack/react-router";

import { SwarmPage } from "../pages/SwarmDashboard";

export const Route = createFileRoute("/_chat/swarm")({
  component: SwarmPage,
});
