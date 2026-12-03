import { T, Var } from "gt-react";
import { Badge } from "../ui/badge";
import { cn } from "~/lib/utils";
import { WorkerCard, WorkerRole, ModelTier, WorkerState } from "./types";
import { UnbrokenBadge } from "./UnbrokenBadge";

interface WorkerCardProps {
  worker: WorkerCard;
  compact?: boolean;
  showReviewBadge?: boolean;
  showScopeBadge?: boolean;
  onClick?: () => void;
}

const ROLE_ICONS: Record<WorkerRole, string> = {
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

const STATE_ICONS: Record<WorkerState, string> = {
  idle: "⏸️",
  queued: "⏳",
  starting: "🚀",
  running: "▶️",
  waiting: "⏳",
  completed: "✅",
  failed: "❌",
  cancelled: "🚫",
  interrupted: "⚡",
};

const TIER_ICONS: Record<ModelTier, string> = {
  local: "🏠",
  "tier-1": "1️⃣",
  "tier-2": "2️⃣",
  "tier-3": "3️⃣",
  "tier-4": "4️⃣",
};

const ROLE_BADGE_VARIANTS: Record<
  WorkerRole,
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

const STATE_BADGE_VARIANTS: Record<
  WorkerState,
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

export function WorkerCardComponent({
  worker,
  compact = false,
  showReviewBadge = true,
  showScopeBadge = true,
  onClick,
}: WorkerCardProps) {
  const tierInfo = TIER_ICONS[worker.modelTier];
  const roleIcon = ROLE_ICONS[worker.role];
  const stateIcon = STATE_ICONS[worker.state];

  if (compact) {
    return (
      <div
        className={cn(
          "min-w-[280px] max-w-[320px] flex flex-col gap-2",
          onClick && "cursor-pointer",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="text-lg" aria-hidden="true">
              {roleIcon}
            </span>
            <div className="min-w-0">
              <h4 className="font-medium text-foreground truncate">{worker.name}</h4>
              <p className="text-xs text-muted-foreground truncate">{worker.brief}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <Badge variant={STATE_BADGE_VARIANTS[worker.state]}>
              {stateIcon}{" "}
              <T>
                <Var>{worker.state}</Var>
              </T>
            </Badge>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          <Badge variant={ROLE_BADGE_VARIANTS[worker.role]}>
            {roleIcon}{" "}
            <T>
              <Var>{worker.role}</Var>
            </T>
          </Badge>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true">{tierInfo}</span>
            <Badge variant="outline">
              <T>
                <Var>{worker.modelTier.toUpperCase()}</Var>
              </T>
            </Badge>
          </span>
          {showScopeBadge && worker.ownerFiles.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true">📁</span>
              <Badge variant="info">
                <T>
                  <Var>{worker.ownerFiles.length}</Var> files
                </T>
              </Badge>
            </span>
          )}
        </div>

        {showReviewBadge && worker.reviewStatus && (
          <UnbrokenBadge
            verdict={worker.reviewStatus}
            rounds={worker.reviewRounds}
            compact={true}
          />
        )}

        <div className="flex items-center justify-between text-2xs text-muted-foreground">
          <span>
            <T>Assigned</T>
            <Var>{new Date(worker.assignedAt).toLocaleTimeString()}</Var>
          </span>
          <span>
            <T>Updated</T>
            <Var>{new Date(worker.updatedAt).toLocaleTimeString()}</Var>
          </span>
        </div>
      </div>
    );
  }

  // Full card view
  return (
    <div
      className={cn(
        "bg-card rounded-lg border p-4 shadow-sm",
        "hover:shadow-md transition-shadow",
        onClick && "cursor-pointer",
      )}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => onClick && e.key === "Enter" && onClick()}
    >
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="text-2xl" aria-hidden="true">
            {roleIcon}
          </span>
          <div className="min-w-0">
            <h3 className="font-semibold text-foreground truncate">{worker.name}</h3>
            <p className="text-sm text-muted-foreground truncate">{worker.brief}</p>
            <div className="flex items-center gap-2 mt-1 flex-wrap text-xs">
              <Badge variant={ROLE_BADGE_VARIANTS[worker.role]}>
                <T>
                  <Var>{worker.role}</Var>
                </T>
              </Badge>
              <Badge variant="outline">
                {TIER_ICONS[worker.modelTier]}{" "}
                <T>
                  <Var>{worker.modelTier.toUpperCase()}</Var>
                </T>
              </Badge>
              <Badge variant={STATE_BADGE_VARIANTS[worker.state]}>
                {STATE_ICONS[worker.state]}{" "}
                <T>
                  <Var>{worker.state}</Var>
                </T>
              </Badge>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2 text-sm">
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="font-mono text-xs">📁</span>
          <span>
            <T>Owner Files:</T>
            <Var>{worker.ownerFiles.length}</Var>
          </span>
          {worker.ownerFiles.length > 0 && (
            <div className="flex flex-wrap gap-1 ml-2">
              {worker.ownerFiles.slice(0, 3).map((file) => (
                <Badge key={file} variant="outline" size="sm">
                  {file}
                </Badge>
              ))}
              {worker.ownerFiles.length > 3 && (
                <Badge variant="outline" size="sm">
                  +{worker.ownerFiles.length - 3} more
                </Badge>
              )}
            </div>
          )}
        </div>

        {showReviewBadge && worker.reviewStatus && (
          <UnbrokenBadge
            verdict={worker.reviewStatus}
            rounds={worker.reviewRounds}
            compact={true}
          />
        )}

        <div className="flex items-center justify-between text-xs text-muted-foreground border-t pt-2">
          <span>
            <T>Assigned</T>
            <Var>{new Date(worker.assignedAt).toLocaleString()}</Var>
          </span>
          <span>
            <T>Updated</T>
            <Var>{new Date(worker.updatedAt).toLocaleString()}</Var>
          </span>
        </div>
      </div>
    </div>
  );
}
