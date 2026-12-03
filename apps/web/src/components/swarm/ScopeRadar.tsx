import { useRef, useState } from "react";
import { msg, T, Var, useMessages } from "gt-react";
import { Badge } from "../ui/badge";
import { cn } from "~/lib/utils";
import { ScopeRadarData, ScopeNode, WorkerCard, WorkerRole } from "./types";

interface ScopeRadarProps {
  data: ScopeRadarData;
  workers: WorkerCard[];
  selectedWorkerId?: string | null | undefined;
  onWorkerSelect: (workerId: string) => void;
  className?: string;
}

interface ScopeLayout {
  positions: Map<string, { x: number; y: number }>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  workerGroups: Map<string, ScopeNode[]>;
}

const ROLE_COLORS: Record<WorkerRole, string> = {
  coordinator: "text-purple-500",
  research: "text-blue-500",
  implementation: "text-green-500",
  review: "text-orange-500",
  audit: "text-red-500",
  design: "text-pink-500",
  test: "text-cyan-500",
  monitor: "text-gray-500",
  general: "text-slate-500",
};

const NODE_RADIUS = 16;
const VIOLATION_RADIUS = 20;

function computeLayout(data: ScopeRadarData): ScopeLayout {
  const nodes = data.nodes;
  const workerGroups = new Map<string, ScopeNode[]>();

  nodes.forEach((node) => {
    if (!workerGroups.has(node.workerId)) {
      workerGroups.set(node.workerId, []);
    }
    workerGroups.get(node.workerId)!.push(node);
  });

  const workerIds = Array.from(workerGroups.keys());
  const cols = Math.ceil(Math.sqrt(workerIds.length));
  const spacingX = 300;
  const spacingY = 200;
  const startX = 100;
  const startY = 100;

  const positions = new Map<string, { x: number; y: number }>();

  workerIds.forEach((workerId, wi) => {
    const groupNodes = workerGroups.get(workerId) || [];
    const col = wi % cols;
    const row = Math.floor(wi / cols);
    const centerX = startX + col * spacingX;
    const centerY = startY + row * spacingY;

    // Arrange nodes in a circle around the worker center
    groupNodes.forEach((node, ni) => {
      const angle = (ni / groupNodes.length) * Math.PI * 2;
      const radius = Math.max(60, groupNodes.length * 15);
      positions.set(node.id, {
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius,
      });
    });
  });

  // Calculate bounds
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  positions.forEach((pos) => {
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
    maxX = Math.max(maxX, pos.x);
    maxY = Math.max(maxY, pos.y);
  });

  return { positions, bounds: { minX, minY, maxX, maxY }, workerGroups };
}

function computeViewBox(layout: ScopeLayout) {
  const { bounds } = layout;
  const padding = 50;
  return {
    x: bounds.minX - padding,
    y: bounds.minY - padding,
    width: bounds.maxX - bounds.minX + padding * 2,
    height: bounds.maxY - bounds.minY + padding * 2,
  };
}

function computeEdges(data: ScopeRadarData, positions: Map<string, { x: number; y: number }>) {
  const edgeList: Array<{
    from: { x: number; y: number };
    to: { x: number; y: number };
    violation: boolean;
    id: string;
  }> = [];

  data.nodes.forEach((node) => {
    const fromPos = positions.get(node.id);
    if (!fromPos) return;

    node.dependencies.forEach((depId) => {
      const toPos = positions.get(depId);
      if (!toPos) return;

      const fromNode = data.nodes.find((n) => n.id === node.id);
      const toNode = data.nodes.find((n) => n.id === depId);
      const violation = Boolean(fromNode?.violations || toNode?.violations);

      edgeList.push({ from: fromPos, to: toPos, violation, id: `${node.id}->${depId}` });
    });
  });

  return edgeList;
}

function WorkerGroupBackground({
  workerId,
  nodes,
  worker,
  layout,
}: {
  workerId: string;
  nodes: ScopeNode[];
  worker: WorkerCard;
  layout: ScopeLayout;
}) {
  if (!worker || nodes.length === 0) return null;

  const positions = nodes.map((n) => layout.positions.get(n.id)).filter(Boolean) as Array<{
    x: number;
    y: number;
  }>;
  const minX = Math.min(...positions.map((p) => p.x)) - 40;
  const maxX = Math.max(...positions.map((p) => p.x)) + 40;
  const minY = Math.min(...positions.map((p) => p.y)) - 40;
  const maxY = Math.max(...positions.map((p) => p.y)) + 40;
  const color = ROLE_COLORS[worker.role] || "text-slate-500";

  return (
    <rect
      key={workerId}
      x={minX}
      y={minY}
      width={maxX - minX}
      height={maxY - minY}
      rx={12}
      fill={color}
      fillOpacity={0.05}
      stroke={color}
      strokeOpacity={0.2}
      strokeWidth={1}
      strokeDasharray="4,4"
    />
  );
}

function EdgeLine({ edge }: { edge: ReturnType<typeof computeEdges>[0] }) {
  return (
    <line
      key={edge.id}
      x1={edge.from.x}
      y1={edge.from.y}
      x2={edge.to.x}
      y2={edge.to.y}
      stroke={edge.violation ? "currentColor" : "currentColor"}
      strokeOpacity={edge.violation ? 0.8 : 0.4}
      strokeDasharray={edge.violation ? "4,2" : "none"}
      markerEnd="url(#arrowhead)"
      filter={edge.violation ? "url(#glow)" : "none"}
      className={edge.violation ? "text-destructive" : "text-muted-foreground"}
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  );
}

function ScopeNodeElement({
  node,
  pos,
  worker,
  isViolation,
  isSelected,
  isHovered,
  onMouseEnter,
  onMouseLeave,
  onClick,
}: {
  node: ScopeNode;
  pos: { x: number; y: number };
  worker: WorkerCard | undefined;
  isViolation: boolean;
  isSelected: boolean;
  isHovered: boolean;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onClick: () => void;
}) {
  const color = worker ? ROLE_COLORS[worker.role] : "text-slate-500";
  const radius = isViolation ? VIOLATION_RADIUS : NODE_RADIUS;

  return (
    <g
      key={node.id}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      style={{ cursor: "pointer" }}
      filter={isHovered || isSelected ? "url(#glow)" : "none"}
    >
      {/* Node circle */}
      <circle
        cx={pos.x}
        cy={pos.y}
        r={radius}
        fill={isViolation ? "var(--color-red-50)" : "white"}
        stroke={isViolation ? "currentColor" : color}
        strokeWidth={isSelected ? 3 : isViolation ? 2 : 1.5}
        strokeDasharray={isViolation ? "4,2" : "none"}
        className="dark:fill-card"
      />
      {/* Node label */}
      <text
        x={pos.x}
        y={pos.y + 4}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="10"
        fontWeight={isSelected ? "bold" : "normal"}
        fill="currentColor"
        className="truncate max-w-[80px]"
      >
        {node.label.length > 12 ? node.label.slice(0, 10) + "…" : node.label}
      </text>
      {/* Violation indicator */}
      {isViolation && (
        <circle
          cx={pos.x + radius - 4}
          cy={pos.y - radius + 4}
          r={6}
          fill="currentColor"
          stroke="var(--color-zinc-25)"
          strokeWidth={1.5}
          className="text-destructive"
        />
      )}
      {/* Selected ring */}
      {isSelected && (
        <circle
          cx={pos.x}
          cy={pos.y}
          r={radius + 4}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeDasharray="4,4"
        />
      )}
    </g>
  );
}

function ScopeTooltip({
  node,
  worker,
  viewBox,
  layout,
}: {
  node: ScopeNode;
  worker: WorkerCard;
  viewBox: { x: number; y: number; width: number; height: number };
  layout: ScopeLayout;
}) {
  const pos = layout.positions.get(node.id);
  if (!pos) return null;

  // Convert SVG coordinates to screen coordinates (approximate)
  const scaleX = 800 / viewBox.width; // assume container ~800px wide
  const scaleY = 400 / viewBox.height; // assume container ~400px tall
  const x = (pos.x - viewBox.x) * scaleX;
  const y = (pos.y - viewBox.y) * scaleY;

  return (
    <div
      className="absolute z-10 pointer-events-none"
      style={{
        left: `${x + 20}px`,
        top: `${y - 10}px`,
      }}
    >
      <div className="bg-card text-foreground text-xs rounded p-2 min-w-[180px] shadow-lg border">
        <div className="font-mono font-medium mb-1">{node.label}</div>
        <div className="text-muted-foreground mb-1">
          <T>Worker:</T> {worker.name}
        </div>
        <div className="text-muted-foreground mb-1">
          <T>Role:</T> {worker.role}
        </div>
        <div className="text-muted-foreground">
          <T>Type:</T> {node.type}
        </div>
        {node.violations && (
          <div className="text-destructive mt-1 font-medium">
            <T>⚠ Scope Violation</T>
          </div>
        )}
        {node.dependencies.length > 0 && (
          <div className="text-muted-foreground mt-1">
            <T>Deps:</T> {node.dependencies.length}
          </div>
        )}
      </div>
    </div>
  );
}

export function ScopeRadar({
  data,
  workers,
  selectedWorkerId,
  onWorkerSelect,
  className,
}: ScopeRadarProps) {
  const m = useMessages();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  // Calculate layout using force-directed or simple grid
  const layout = computeLayout(data);
  const viewBox = computeViewBox(layout);
  const edges = computeEdges(data, layout.positions);

  if (data.nodes.length === 0) {
    return (
      <div className={cn("flex items-center justify-center h-64 text-muted-foreground", className)}>
        <div className="text-center">
          <T>No scope data available</T>
          <p className="text-sm mt-1">
            <T>Run a swarm to see ownerFiles scope radar</T>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("relative bg-card rounded-lg border", className)}>
      <div className="p-4 border-b flex items-center justify-between">
        <h3 className="font-semibold text-foreground">
          <T>OwnerFiles Scope Radar</T>
        </h3>
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <Badge variant="destructive">
            <span className="w-2 h-2 rounded-full bg-current opacity-80" aria-hidden="true" />
            <T>
              <Var>{data.violations.length}</Var> violations
            </T>
          </Badge>
          <Badge variant="info">
            <span className="w-2 h-2 rounded-full bg-current opacity-80" aria-hidden="true" />
            <T>
              <Var>{data.nodes.length}</Var> files
            </T>
          </Badge>
        </div>
      </div>

      <div className="relative p-2" style={{ minHeight: "400px" }}>
        <svg
          ref={svgRef}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
          className="w-full h-full"
          role="img"
          aria-label={m(
            msg("Scope radar visualization showing worker file ownership and dependencies"),
          )}
        >
          {/* Definitions for gradients and markers */}
          <defs>
            <marker
              id="arrowhead"
              markerWidth="10"
              markerHeight="7"
              refX="9"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 10 3.5, 0 7" fill="currentColor" />
            </marker>
            <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Worker group backgrounds */}
          {Array.from(layout.workerGroups.entries()).map(([workerId, nodes]) => {
            const worker = workers.find((w) => w.id === workerId);
            return (
              <WorkerGroupBackground
                key={workerId}
                workerId={workerId}
                nodes={nodes}
                worker={worker!}
                layout={layout}
              />
            );
          })}

          {/* Edges */}
          <g strokeWidth={1.5} strokeLinecap="round">
            {edges.map((edge) => (
              <EdgeLine key={edge.id} edge={edge} />
            ))}
          </g>

          {/* Nodes */}
          <g>
            {data.nodes.map((node) => {
              const pos = layout.positions.get(node.id);
              if (!pos) return null;

              const worker = workers.find((w) => w.id === node.workerId);
              const isViolation = node.violations || data.violations.includes(node.workerId);
              const isSelected = selectedWorkerId === node.workerId;
              const isHovered = hoveredNode === node.id;

              return (
                <ScopeNodeElement
                  key={node.id}
                  node={node}
                  pos={pos}
                  worker={worker}
                  isViolation={isViolation}
                  isSelected={isSelected}
                  isHovered={isHovered}
                  onMouseEnter={() => setHoveredNode(node.id)}
                  onMouseLeave={() => setHoveredNode(null)}
                  onClick={() => onWorkerSelect(node.workerId)}
                />
              );
            })}
          </g>
        </svg>

        {/* Tooltip */}
        {hoveredNode && (
          <ScopeTooltip
            node={data.nodes.find((n) => n.id === hoveredNode)!}
            worker={workers.find(
              (w) => w.id === data.nodes.find((n) => n.id === hoveredNode)?.workerId,
            )!}
            viewBox={viewBox}
            layout={layout}
          />
        )}
      </div>

      {/* Legend */}
      <div className="p-4 border-t flex flex-wrap gap-4 text-xs text-muted-foreground">
        <Badge variant="destructive" size="sm">
          <span className="w-2 h-2 rounded-full bg-current opacity-80" aria-hidden="true" />
          <T>Scope Violation</T>
        </Badge>
        <Badge variant="outline" size="sm">
          <span
            className="w-2 h-2 rounded-full border border-current bg-background"
            aria-hidden="true"
          />
          <T>Normal File</T>
        </Badge>
        <Badge variant="outline" size="sm">
          <svg width="16" height="16" viewBox="0 0 16 16">
            <line
              x1="0"
              y1="8"
              x2="16"
              y2="8"
              stroke="currentColor"
              strokeWidth="1.5"
              markerEnd="url(#arrowhead)"
            />
          </svg>
          <T>Dependency</T>
        </Badge>
        <Badge variant="destructive" size="sm">
          <svg width="16" height="16" viewBox="0 0 16 16">
            <line
              x1="0"
              y1="8"
              x2="16"
              y2="8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="4,2"
              markerEnd="url(#arrowhead)"
            />
          </svg>
          <T>Violation Edge</T>
        </Badge>
      </div>
    </div>
  );
}
