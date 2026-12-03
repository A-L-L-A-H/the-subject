import { msg, T, Var, useMessages } from "gt-react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { cn } from "~/lib/utils";
import { TelegraphicEntry, WorkerState } from "./types";

interface TelegraphicFeedProps {
  entries: TelegraphicEntry[];
  selectedEntry?: TelegraphicEntry | null;
  onSelectEntry: (entry: TelegraphicEntry | null) => void;
  onWorkerSelect: (workerId: string) => void;
  className?: string;
}

const STATE_VARIANTS: Record<
  WorkerState,
  "default" | "destructive" | "warning" | "success" | "info" | "secondary" | "outline"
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

export function TelegraphicFeed({
  entries,
  selectedEntry,
  onSelectEntry,
  onWorkerSelect,
  className,
}: TelegraphicFeedProps) {
  return (
    <div
      className={cn("bg-card rounded-lg border flex-1 flex flex-col overflow-hidden", className)}
    >
      <div className="px-4 py-2 border-b flex items-center justify-between">
        <h3 className="font-semibold text-foreground">
          <T>Telegraphic Feed</T>
        </h3>
        <Badge variant="outline">
          <T>
            <Var>{entries.length}</Var> entries
          </T>
        </Badge>
      </div>

      <ScrollArea className="flex-1 overflow-hidden">
        <div className="p-2 space-y-1">
          {entries.length === 0 ? (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              <T>No telegraphic entries yet</T>
            </div>
          ) : (
            entries
              .slice()
              .reverse() // newest first
              .map((entry) => (
                <TelegraphicEntryRow
                  key={entry.seq}
                  entry={entry}
                  isSelected={selectedEntry?.seq === entry.seq}
                  onClick={() => onSelectEntry(entry)}
                  onWorkerClick={() => onWorkerSelect(entry.agent)}
                />
              ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function TelegraphicEntryRow({
  entry,
  isSelected,
  onClick,
  onWorkerClick,
}: {
  entry: TelegraphicEntry;
  isSelected: boolean;
  onClick: () => void;
  onWorkerClick: () => void;
}) {
  const m = useMessages();
  const stateIcon = STATE_ICONS[entry.status];

  return (
    <div
      className={cn(
        "px-3 py-2 rounded cursor-pointer transition-colors",
        "hover:bg-accent/50",
        isSelected && "bg-primary/10 border-l-2 border-primary",
        "group",
      )}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onClick()}
    >
      <div className="flex items-start gap-2">
        <span className="text-xs font-mono text-muted-foreground w-8 shrink-0 text-right">
          #{entry.seq}
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onWorkerClick();
          }}
          className="text-xs font-medium text-foreground hover:underline flex-shrink-0"
          aria-label={m(msg("Select worker {agent}", { agent: entry.agent }))}
        >
          {entry.agent}
        </button>
        <Badge variant={STATE_VARIANTS[entry.status]} size="sm" className="shrink-0">
          {stateIcon}{" "}
          <T>
            <Var>{entry.status}</Var>
          </T>
        </Badge>
      </div>
      <div className="ml-10 text-sm text-foreground line-clamp-1 group-hover:line-clamp-none">
        {entry.delta}
      </div>
      <div className="ml-10 flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
        <span>
          <T>
            <Var>{new Date(entry.timestamp).toLocaleTimeString()}</Var>
          </T>
        </span>
        {(entry.fullDiff || entry.testOutput || entry.attackVectors?.length) && (
          <span className="text-primary font-medium">
            <T>▸ Details</T>
          </span>
        )}
      </div>
    </div>
  );
}

/** Side Drawer for expanded telegraphic entry */
interface TelegraphicSideDrawerProps {
  entry: TelegraphicEntry | null;
  onClose: () => void;
  className?: string;
}

export function TelegraphicSideDrawer({ entry, onClose, className }: TelegraphicSideDrawerProps) {
  const m = useMessages();
  if (!entry) return null;

  const stateIcon = STATE_ICONS[entry.status];
  const stateVariant = STATE_VARIANTS[entry.status];

  return (
    <div
      className={cn("fixed inset-0 z-50 flex items-end md:items-center justify-end", className)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <div className="relative w-full md:w-96 lg:w-[480px] bg-card shadow-xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b sticky top-0 bg-card z-10">
          <div className="flex items-center gap-3">
            <Badge variant={stateVariant}>
              {stateIcon}{" "}
              <T>
                <Var>{entry.status}</Var>
              </T>
            </Badge>
            <div>
              <h4 id="drawer-title" className="font-semibold text-foreground">
                <T>
                  Entry #<Var>{entry.seq}</Var>
                </T>
              </h4>
              <p className="text-xs text-muted-foreground">
                <T>
                  <Var>{entry.agent}</Var>
                </T>{" "}
                • <Var>{new Date(entry.timestamp).toLocaleString()}</Var>
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={m(msg("Close drawer"))}>
            ✕
          </Button>
        </div>

        {/* Content */}
        <ScrollArea className="flex-1 overflow-auto">
          <div className="p-4 space-y-4">
            {/* Delta Summary */}
            <div>
              <h5 className="font-medium text-foreground mb-2">
                <T>Summary</T>
              </h5>
              <p className="text-sm text-foreground whitespace-pre-wrap">{entry.delta}</p>
            </div>

            {/* Full Diff */}
            {entry.fullDiff && (
              <div>
                <h5 className="font-medium text-foreground mb-2 flex items-center gap-2">
                  <T>Full Diff</T>
                  <Badge variant="outline" size="sm">
                    <T>
                      <Var>{entry.fullDiff.split("\n").length}</Var> lines
                    </T>
                  </Badge>
                </h5>
                <pre className="bg-zinc-25 dark:bg-card rounded p-3 text-xs overflow-auto max-h-64 font-mono text-foreground border">
                  {entry.fullDiff}
                </pre>
              </div>
            )}

            {/* Test Output */}
            {entry.testOutput && (
              <div>
                <h5 className="font-medium text-foreground mb-2">
                  <T>Test Output</T>
                </h5>
                <pre className="bg-zinc-25 dark:bg-card rounded p-3 text-xs overflow-auto max-h-64 font-mono text-foreground border">
                  {entry.testOutput}
                </pre>
              </div>
            )}

            {/* Attack Vectors */}
            {entry.attackVectors && entry.attackVectors.length > 0 && (
              <div>
                <h5 className="font-medium text-foreground mb-2 flex items-center gap-2">
                  <T>Attack Vectors</T>
                  <Badge variant="destructive" size="sm">
                    <T>
                      <Var>{entry.attackVectors.length}</Var>
                    </T>
                  </Badge>
                </h5>
                <ul className="space-y-1 text-sm">
                  {entry.attackVectors.map((vector) => (
                    <li key={vector} className="flex items-start gap-2 text-destructive">
                      <span className="font-mono text-xs mt-0.5">›</span>
                      <span className="text-foreground">{vector}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Metadata */}
            <div className="border-t pt-4 text-xs text-muted-foreground space-y-1">
              <div className="flex justify-between">
                <span>
                  <T>Sequence</T>
                </span>
                <span className="font-mono">#{entry.seq}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  <T>Agent</T>
                </span>
                <span>{entry.agent}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  <T>Status</T>
                </span>
                <span>{entry.status}</span>
              </div>
              <div className="flex justify-between">
                <span>
                  <T>Timestamp</T>
                </span>
                <span>{new Date(entry.timestamp).toISOString()}</span>
              </div>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}
