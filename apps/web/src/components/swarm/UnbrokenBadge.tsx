import { T, Var } from "gt-react";
import { Badge } from "../ui/badge";
import { cn } from "~/lib/utils";
import { ReviewVerdict, WorkerCard } from "./types";

interface UnbrokenBadgeProps {
  verdict: ReviewVerdict | null;
  rounds: number;
  compact?: boolean;
  className?: string;
}

const VERDICT_CONFIG: Record<
  ReviewVerdict,
  { label: string; icon: string; variant: "success" | "destructive" | "warning" }
> = {
  UNBROKEN: { label: "UNBROKEN", icon: "✅", variant: "success" },
  REJECT: { label: "REJECT", icon: "❌", variant: "destructive" },
  BLOCKED: { label: "BLOCKED", icon: "⚠️", variant: "warning" },
};

export function UnbrokenBadge({ verdict, rounds, compact = false, className }: UnbrokenBadgeProps) {
  if (!verdict) {
    return (
      <Badge variant="outline" className={cn(className)}>
        <T>No Review</T>
      </Badge>
    );
  }

  const config = VERDICT_CONFIG[verdict];

  if (compact) {
    return (
      <span className={cn("inline-flex items-center gap-1 font-mono font-medium", className)}>
        <Badge variant="outline">
          <span aria-hidden="true">{config.icon}</span>
          <span>
            <T>
              <Var>{config.label}</Var>
            </T>
          </span>
        </Badge>
        {rounds > 0 && (
          <Badge variant="label" size="sm">
            r{rounds}
          </Badge>
        )}
      </span>
    );
  }

  return (
    <div className={cn("flex items-center gap-2 font-mono font-medium", className)}>
      <span aria-hidden="true">{config.icon}</span>
      <Badge variant={config.variant}>
        <span>
          <T>
            <Var>{config.label}</Var>
          </T>
        </span>
      </Badge>
      {rounds > 0 && (
        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <Badge variant="label" size="sm">
            <T>
              Round <Var>{rounds}</Var>
            </T>
          </Badge>
          {rounds >= 2 && (
            <Badge variant="warning" size="sm">
              <T>r2 reached</T>
            </Badge>
          )}
        </div>
      )}
    </div>
  );
}

export function WorkerReviewBadge({ worker }: { worker: WorkerCard }) {
  return (
    <UnbrokenBadge verdict={worker.reviewStatus} rounds={worker.reviewRounds} compact={true} />
  );
}
