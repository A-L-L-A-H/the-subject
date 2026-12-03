import { msg, T, Var, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import { OffloadTelemetry } from "./types";

interface OffloadTelemetryBarProps {
  telemetry: OffloadTelemetry;
  className?: string;
}

const HEALTH_COLORS = {
  healthy: "bg-emerald-500",
  degraded: "bg-amber-500",
  down: "bg-red-500",
};

const HEALTH_TEXT_COLORS = {
  healthy: "text-emerald-500",
  degraded: "text-amber-500",
  down: "text-red-500",
};

const HEALTH_LABELS = {
  healthy: "Healthy",
  degraded: "Degraded",
  down: "Down",
};

export function OffloadTelemetryBar({ telemetry, className }: OffloadTelemetryBarProps) {
  const m = useMessages();
  const healthColor = HEALTH_COLORS[telemetry.routerHealth];
  const healthTextColor = HEALTH_TEXT_COLORS[telemetry.routerHealth];
  const healthLabel = HEALTH_LABELS[telemetry.routerHealth];

  return (
    <div
      className={cn("bg-card border-b px-4 py-2", "shadow-sm sticky top-0 z-40", className)}
      role="region"
      aria-label={m(msg("Offload Telemetry"))}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className={cn("w-2 h-2 rounded-full", healthColor)} aria-hidden="true" />
          <span className="text-sm font-medium text-foreground">
            <span>
              <T>Magpie Router: </T>
            </span>
            <span className={cn("font-mono", healthTextColor)}>
              <T>
                <Var>{healthLabel}</Var>
              </T>
            </span>
          </span>
        </div>

        <div className="flex items-center gap-4 text-sm">
          <div className="flex items-center gap-1 text-muted-foreground">
            <span className="font-mono text-foreground">
              <T>
                <Var>{telemetry.groupLatencyMs}</Var>ms
              </T>
            </span>
            <T>group latency</T>
          </div>
          <div className="w-px h-4 bg-muted" aria-hidden="true" />
          <div className="flex items-center gap-1 text-muted-foreground">
            <span className="font-mono text-foreground">
              <T>
                <Var>{telemetry.neverStuckLatencyMs}</Var>ms
              </T>
            </span>
            <T>never-stuck</T>
          </div>
        </div>

        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <span className="font-mono text-foreground">
            <T>
              <Var>{telemetry.localRouterDiscoveries}</Var>
            </T>
          </span>
          <T>local routers discovered</T>
        </div>

        <div className="w-px h-4 bg-muted mx-2" aria-hidden="true" />

        <div className="flex items-center gap-2">
          <div className="relative" style={{ width: "80px" }}>
            <div className="h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${Math.min(telemetry.offloadRatioPercent, 100)}%` }}
              />
            </div>
          </div>
          <span className="text-sm font-mono text-foreground w-10 text-right">
            <T>
              <Var>{telemetry.offloadRatioPercent.toFixed(1)}</Var>%
            </T>
          </span>
          <span className="text-xs text-muted-foreground">
            <T>offload ratio</T>
          </span>
        </div>

        <div className="w-px h-4 bg-muted mx-2" aria-hidden="true" />

        <div className="flex items-center gap-1 text-sm">
          <span className="font-mono text-success">
            <T>
              <Var>{telemetry.tokenSavingsEstimate.toLocaleString()}</Var>
            </T>
          </span>
          <span className="text-muted-foreground">
            <T>tokens saved</T>
          </span>
        </div>

        <div className="flex items-center gap-1 text-xs text-muted-foreground ml-auto">
          <T>Updated</T>
          <Var>{new Date(telemetry.lastUpdated).toLocaleTimeString()}</Var>
        </div>
      </div>
    </div>
  );
}
