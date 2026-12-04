import { createFileRoute } from "@tanstack/react-router";
import { useLoaderData } from "@tanstack/react-router";
import { T, Var } from "gt-react";
import { gatewayLoader } from "./_chat.worlds";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Badge } from "../components/ui/badge";
import {
  WorldGatewayState,
  type WorldDefinition,
  type WorldId,
} from "@thesubject/contracts/worlds";
import { approveUniversalTask, rejectUniversalTask } from "./_chat.worlds";

function ApprovalsPage() {
  const { gatewayState, worldDefinitions: _worldDefinitions } = useLoaderData({
    strict: false,
  }) as {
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
            <CardContent variant="empty">
              <T>No pending approvals</T>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {gatewayState.pendingApprovals.map((approval) => (
              <Card key={approval.step.id} variant="warning">
                <CardContent variant="full">
                  <div className="flex items-start justify-between gap-4 mb-4">
                    <div>
                      <h3 className="text-lg font-semibold">
                        <T>
                          <Var>{approval.step.title}</Var>
                        </T>
                      </h3>
                      <p className="text-muted-foreground">
                        <T>
                          <Var>{approval.step.description}</Var>
                        </T>
                      </p>
                    </div>
                    <Badge variant="outline">
                      <T>
                        <Var>{approval.step.kind}</Var>
                      </T>
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm mb-4">
                    <div>
                      <span className="text-muted-foreground">
                        <T>World:</T>
                      </span>{" "}
                      <Badge variant="secondary">
                        <T>
                          <Var>{approval.step.world}</Var>
                        </T>
                      </Badge>
                    </div>
                    <div>
                      <span className="text-muted-foreground">
                        <T>Involved:</T>
                      </span>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {approval.step.involvedWorlds.map((w) => (
                          <Badge key={w} variant="outline">
                            <T>
                              <Var>{w}</Var>
                            </T>
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="destructive"
                      onClick={() => rejectUniversalTask(approval.plan, approval.step.id, "")}
                    >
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
}

export const Route = createFileRoute("/_chat/worlds/approvals")({
  loader: gatewayLoader,
  component: ApprovalsPage,
});
