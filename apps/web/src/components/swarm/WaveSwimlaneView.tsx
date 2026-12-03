import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { msg, T, Var, useMessages } from "gt-react";

import { Badge } from "../ui/badge";
import { WorkerCard, WaveId, WaveSwimlane } from "./types";
import { WorkerCardComponent } from "./WorkerCard";
import { cn } from "~/lib/utils";

interface WaveSwimlaneViewProps {
  swimlanes: WaveSwimlane[];
  onReorder: (workerId: string, targetWave: WaveId, targetIndex: number) => void;
  onWorkerClick: (worker: WorkerCard) => void;
  selectedWorkerId?: string | null | undefined;
  className?: string;
}

const WAVE_ORDER: WaveId[] = ["W1", "W2", "W3"];

const WAVE_LABELS: Record<WaveId, string> = {
  W1: "Wave 1: Core Router & Scope Contracts",
  W2: "Wave 2: Server Effect Services",
  W3: "Wave 3: T3→Subject Transform & Multi-Surface Wiring",
};

function SortableWorkerCard({
  worker,
  isSelected,
  onClick,
}: {
  worker: WorkerCard;
  isSelected: boolean;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: worker.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative bg-card rounded-lg border p-4 shadow-sm",
        "hover:shadow-md transition-shadow cursor-pointer",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        isSelected && "ring-2 ring-primary border-primary",
        isDragging && "rotate-1 shadow-lg z-10",
      )}
      {...attributes}
      {...listeners}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onClick()}
    >
      <WorkerCardComponent worker={worker} compact={true} />
    </div>
  );
}

export function WaveSwimlaneView({
  swimlanes,
  onReorder,
  onWorkerClick,
  selectedWorkerId,
  className,
}: WaveSwimlaneViewProps) {
  const m = useMessages();
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over) return;

    const activeWorkerId = active.id as string;
    const overWorkerId = over.id as string;

    if (activeWorkerId === overWorkerId) return;

    // Find source and target swimlanes
    const sourceSwimlane = swimlanes.find((s) => s.workers.some((w) => w.id === activeWorkerId));
    const targetSwimlane = swimlanes.find((s) => s.workers.some((w) => w.id === overWorkerId));

    if (!sourceSwimlane || !targetSwimlane) return;

    const targetIndex = targetSwimlane.workers.findIndex((w) => w.id === overWorkerId);

    onReorder(activeWorkerId, targetSwimlane.wave, targetIndex);
  };

  // Sort swimlanes by wave order
  const orderedSwimlanes = [...swimlanes].sort(
    (a, b) => WAVE_ORDER.indexOf(a.wave) - WAVE_ORDER.indexOf(b.wave),
  );

  return (
    <div className={cn("space-y-6", className)}>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={orderedSwimlanes.flatMap((s) => s.workers.map((w) => w.id))}
          strategy={verticalListSortingStrategy}
        >
          {orderedSwimlanes.map((swimlane) => (
            <div key={swimlane.wave} className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-2">
                <h3 className="text-sm font-semibold text-foreground">
                  <T>
                    <Var>{WAVE_LABELS[swimlane.wave]}</Var>
                  </T>
                </h3>
                <Badge variant="outline">
                  <T>
                    <Var>{swimlane.workers.length}</Var> workers
                  </T>
                </Badge>
              </div>
              <div
                className={cn(
                  "flex gap-3 overflow-x-auto pb-4",
                  "scrollbar-thin scrollbar-track-transparent scrollbar-thumb-muted-foreground/20",
                )}
                role="list"
                aria-label={m(msg("Wave {wave} workers", { wave: swimlane.wave }))}
              >
                {swimlane.workers.length === 0 ? (
                  <div className="flex-1 min-w-[280px] flex items-center justify-center text-muted-foreground text-sm">
                    <T>No workers in this wave</T>
                  </div>
                ) : (
                  swimlane.workers.map((worker) => (
                    <SortableWorkerCard
                      key={worker.id}
                      worker={worker}
                      isSelected={selectedWorkerId === worker.id}
                      onClick={() => onWorkerClick(worker)}
                    />
                  ))
                )}
              </div>
            </div>
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}
