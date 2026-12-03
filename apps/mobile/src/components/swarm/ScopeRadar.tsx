import { useMemo, useState, useCallback } from "react";
import { View, StyleSheet, Dimensions, TouchableOpacity } from "react-native";
import { T, Var, useGT } from "gt-react-native";
import { AppText as TextComponent } from "../ui/AppText";
import { ScopeRadarData, ScopeNode, WorkerCard, WorkerRole } from "./types";
import Svg, {
  Circle,
  Line,
  G,
  Text as SvgText,
  Rect,
  Defs,
  LinearGradient,
  Stop,
} from "react-native-svg";
import { PanGestureHandler, State } from "react-native-gesture-handler";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const RADAR_SIZE = Math.min(SCREEN_WIDTH - 32, 400);
const NODE_RADIUS = 18;

const WAVE_COLORS: Record<string, string> = {
  W1: "#8b5cf6", // purple
  W2: "#3b82f6", // blue
  W3: "#10b981", // emerald
};

const ROLE_COLORS: Record<WorkerRole, string> = {
  coordinator: "#8b5cf6",
  research: "#3b82f6",
  implementation: "#10b981",
  review: "#f59e0b",
  audit: "#ef4444",
  design: "#ec4899",
  test: "#06b6d4",
  monitor: "#6b7280",
  general: "#94a3b8",
};

interface ScopeRadarProps {
  data: ScopeRadarData;
  workers: WorkerCard[];
  onNodePress?: (node: ScopeNode, worker: WorkerCard | undefined) => void;
  selectedNodeId?: string;
  style?: any;
}

function forceDirectedLayout(
  nodes: ScopeNode[],
  width: number,
  height: number,
  iterations = 50,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.min(width, height) * 0.35;

  // Group nodes by worker
  const workerGroups = new Map<string, ScopeNode[]>();
  nodes.forEach((node) => {
    const group = workerGroups.get(node.workerId) || [];
    group.push(node);
    workerGroups.set(node.workerId, group);
  });

  const workerIds = Array.from(workerGroups.keys());
  const angleStep = (2 * Math.PI) / Math.max(workerIds.length, 1);

  // Initial positions in a circle by worker group
  workerIds.forEach((workerId, groupIndex) => {
    const groupNodes = workerGroups.get(workerId) || [];
    const groupAngle = groupIndex * angleStep - Math.PI / 2;
    const groupCenterX = centerX + Math.cos(groupAngle) * radius * 0.6;
    const groupCenterY = centerY + Math.sin(groupAngle) * radius * 0.6;

    groupNodes.forEach((node, nodeIndex) => {
      const nodeAngle = (nodeIndex / Math.max(groupNodes.length, 1)) * 2 * Math.PI;
      const nodeRadius = 30 + nodeIndex * 15;
      positions.set(node.id, {
        x: groupCenterX + Math.cos(nodeAngle) * nodeRadius,
        y: groupCenterY + Math.sin(nodeAngle) * nodeRadius,
      });
    });
  });

  // Force-directed iterations
  for (let iter = 0; iter < iterations; iter++) {
    const forces = new Map<string, { x: number; y: number }>();

    // Repulsion between all nodes
    const nodeArray = Array.from(positions.entries());
    for (let i = 0; i < nodeArray.length; i++) {
      const entry1 = nodeArray[i];
      if (!entry1) continue;
      const [id1, pos1] = entry1;
      if (!forces.has(id1)) forces.set(id1, { x: 0, y: 0 });

      for (let j = i + 1; j < nodeArray.length; j++) {
        const entry2 = nodeArray[j];
        if (!entry2) continue;
        const [id2, pos2] = entry2;
        if (!forces.has(id2)) forces.set(id2, { x: 0, y: 0 });

        const dx = pos1.x - pos2.x;
        const dy = pos1.y - pos2.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = 200 / (dist * dist);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        const f1 = forces.get(id1)!;
        f1.x += fx;
        f1.y += fy;

        const f2 = forces.get(id2)!;
        f2.x -= fx;
        f2.y -= fy;
      }
    }

    // Attraction for connected nodes
    nodes.forEach((node) => {
      node.dependencies.forEach((depId) => {
        const pos1 = positions.get(node.id);
        const pos2 = positions.get(depId);
        if (pos1 && pos2) {
          const dx = pos2.x - pos1.x;
          const dy = pos2.y - pos1.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const force = (dist * dist) / 500;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;

          if (!forces.has(node.id)) forces.set(node.id, { x: 0, y: 0 });
          if (!forces.has(depId)) forces.set(depId, { x: 0, y: 0 });

          const f1 = forces.get(node.id)!;
          f1.x += fx;
          f1.y += fy;

          const f2 = forces.get(depId)!;
          f2.x -= fx;
          f2.y -= fy;
        }
      });
    });

    // Center attraction
    nodeArray.forEach((entry) => {
      if (!entry) return;
      const [id, pos] = entry;
      const dx = centerX - pos.x;
      const dy = centerY - pos.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius) {
        const force = (dist - radius) * 0.1;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (!forces.has(id)) forces.set(id, { x: 0, y: 0 });
        const f = forces.get(id)!;
        f.x += fx;
        f.y += fy;
      }
    });

    // Apply forces
    forces.forEach((force, id) => {
      const pos = positions.get(id);
      if (pos) {
        pos.x += force.x * 0.1;
        pos.y += force.y * 0.1;
      }
    });
  }

  return positions;
}

export function ScopeRadar({ data, workers, onNodePress, selectedNodeId, style }: ScopeRadarProps) {
  const gt = useGT();
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  const workerMap = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  // Compute layout when data changes
  const positions = useMemo(
    () => forceDirectedLayout(data.nodes, RADAR_SIZE, RADAR_SIZE),
    [data.nodes],
  );

  const handlePanStart = useCallback(
    (e: any) => {
      setPanStart({ x: e.nativeEvent.x - transform.x, y: e.nativeEvent.y - transform.y });
    },
    [transform],
  );

  const handlePan = useCallback(
    (e: any) => {
      if (e.nativeEvent.state === State.ACTIVE) {
        setTransform((prev) => ({
          ...prev,
          x: e.nativeEvent.x - panStart.x,
          y: e.nativeEvent.y - panStart.y,
        }));
      }
    },
    [panStart],
  );

  const handleNodePress = useCallback(
    (node: ScopeNode) => {
      const worker = workerMap.get(node.workerId);
      onNodePress?.(node, worker);
    },
    [workerMap, onNodePress],
  );

  // Build edges
  const edges = useMemo(() => {
    const edgeList: Array<{
      id: string;
      from: { x: number; y: number };
      to: { x: number; y: number };
      violation: boolean;
    }> = [];

    data.nodes.forEach((node) => {
      const fromPos = positions.get(node.id);
      if (!fromPos) return;

      node.dependencies.forEach((depId) => {
        const toPos = positions.get(depId);
        if (!toPos) return;

        const toNode = data.nodes.find((n) => n.id === depId);
        const violation = node.violations || toNode?.violations || false;

        edgeList.push({ id: `${node.id}->${depId}`, from: fromPos, to: toPos, violation });
      });
    });

    return edgeList;
  }, [data.nodes, positions]);

  // Build worker group hulls for background
  const workerGroups = useMemo(() => {
    const groups = new Map<string, ScopeNode[]>();
    data.nodes.forEach((node) => {
      const group = groups.get(node.workerId) || [];
      group.push(node);
      groups.set(node.workerId, group);
    });
    return groups;
  }, [data.nodes]);

  return (
    <View style={[styles.container, style]}>
      <PanGestureHandler onGestureEvent={handlePanStart} onHandlerStateChange={handlePan}>
        <Svg
          width={RADAR_SIZE}
          height={RADAR_SIZE}
          style={[
            styles.svg,
            {
              transform: [
                { translateX: transform.x },
                { translateY: transform.y },
                { scale: transform.scale },
              ],
            },
          ]}
        >
          <Defs>
            <LinearGradient id="gridGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#f3f4f6" stopOpacity="0.3" />
              <Stop offset="100%" stopColor="#e5e7eb" stopOpacity="0.3" />
            </LinearGradient>
          </Defs>

          {/* Background grid */}
          <Rect
            x={0}
            y={0}
            width={RADAR_SIZE}
            height={RADAR_SIZE}
            fill="url(#gridGradient)"
            rx={12}
          />

          {/* Worker group backgrounds */}
          {Array.from(workerGroups.entries()).map(([workerId, nodes]) => {
            const worker = workerMap.get(workerId);
            if (!worker || nodes.length === 0) return null;

            const groupPositions = nodes
              .map((n) => positions.get(n.id))
              .filter((p): p is { x: number; y: number } => p !== undefined);

            if (groupPositions.length < 3) return null;

            // Compute convex hull (simplified - just bounding box with padding)
            const minX = Math.min(...groupPositions.map((p) => p.x)) - 30;
            const maxX = Math.max(...groupPositions.map((p) => p.x)) + 30;
            const minY = Math.min(...groupPositions.map((p) => p.y)) - 30;
            const maxY = Math.max(...groupPositions.map((p) => p.y)) + 30;
            const waveColor = WAVE_COLORS[worker.wave] || "#6b7280";

            return (
              <Rect
                key={workerId}
                x={minX}
                y={minY}
                width={maxX - minX}
                height={maxY - minY}
                rx={16}
                fill={waveColor}
                fillOpacity={0.06}
                stroke={waveColor}
                strokeOpacity={0.2}
                strokeWidth={1}
                strokeDasharray="4,4"
              />
            );
          })}

          {/* Edges */}
          {edges.map((edge) => (
            <Line
              key={edge.id}
              x1={edge.from.x}
              y1={edge.from.y}
              x2={edge.to.x}
              y2={edge.to.y}
              stroke={edge.violation ? "#ef4444" : "#9ca3af"}
              strokeWidth={edge.violation ? 2.5 : 1.5}
              strokeDasharray={edge.violation ? "6,3" : "none"}
              strokeLinecap="round"
              opacity={0.7}
            />
          ))}

          {/* Nodes */}
          {data.nodes.map((node) => {
            const pos = positions.get(node.id);
            if (!pos) return null;

            const worker = workerMap.get(node.workerId);
            const isSelected = selectedNodeId === node.id;
            const isViolation = node.violations || data.violations.includes(node.workerId);
            const nodeColor = isViolation
              ? "#ef4444"
              : worker
                ? ROLE_COLORS[worker.role]
                : "#6b7280";
            const borderColor = isSelected ? "#3b82f6" : nodeColor;
            const borderWidth = isSelected ? 3 : isViolation ? 2.5 : 2;

            return (
              <G key={node.id}>
                <Circle
                  cx={pos.x}
                  cy={pos.y}
                  r={NODE_RADIUS + (isSelected ? 2 : 0)}
                  fill="#fff"
                  stroke={borderColor}
                  strokeWidth={borderWidth}
                  onPress={() => handleNodePress(node)}
                />
                <SvgText
                  x={pos.x}
                  y={pos.y + 4}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight="600"
                  fill={isViolation ? "#ef4444" : "#111827"}
                  fontFamily="monospace"
                >
                  {node.label.length > 12 ? node.label.slice(0, 10) + ".." : node.label}
                </SvgText>
                {isViolation && (
                  <SvgText
                    x={pos.x + NODE_RADIUS - 4}
                    y={pos.y - NODE_RADIUS + 4}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight="700"
                    fill="#fff"
                  >
                    !
                  </SvgText>
                )}
              </G>
            );
          })}
        </Svg>
      </PanGestureHandler>

      {/* Legend */}
      <View style={styles.legend}>
        <View style={styles.legendRow}>
          {Array.from(new Set(workers.map((w) => w.wave))).map((wave) => (
            <View key={wave} style={styles.legendItem}>
              <View
                style={[styles.legendDot, { backgroundColor: WAVE_COLORS[wave] || "#6b7280" }]}
              />
              <TextComponent style={styles.legendLabel} selectable={false}>
                <T>
                  <Var>{wave}</Var>
                </T>
              </TextComponent>
            </View>
          ))}
        </View>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: "#ef4444" }]} />
            <TextComponent style={styles.legendLabel} selectable={false}>
              <T>Violation</T>
            </TextComponent>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.legendLine} />
            <TextComponent style={styles.legendLabel} selectable={false}>
              <T>Contract</T>
            </TextComponent>
          </View>
          <View style={styles.legendItem}>
            <View style={styles.legendLineViolation} />
            <TextComponent style={styles.legendLabel} selectable={false}>
              <T>Violation Edge</T>
            </TextComponent>
          </View>
        </View>
      </View>

      {/* Zoom controls */}
      <View style={styles.zoomControls}>
        <TouchableOpacity
          onPress={() =>
            setTransform((prev) => ({ ...prev, scale: Math.min(3, prev.scale * 1.3) }))
          }
          accessibilityLabel={gt("Zoom in")}
          style={styles.zoomButton}
        >
          <TextComponent selectable={false} style={styles.zoomButtonText}>
            <T>+</T>
          </TextComponent>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() =>
            setTransform((prev) => ({ ...prev, scale: Math.max(0.5, prev.scale / 1.3) }))
          }
          accessibilityLabel={gt("Zoom out")}
          style={styles.zoomButton}
        >
          <TextComponent selectable={false} style={styles.zoomButtonText}>
            <T>−</T>
          </TextComponent>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTransform({ x: 0, y: 0, scale: 1 })}
          accessibilityLabel={gt("Reset view")}
          style={styles.zoomButton}
        >
          <TextComponent selectable={false} style={styles.zoomButtonText}>
            <T>↻</T>
          </TextComponent>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  svg: {
    borderRadius: 8,
    backgroundColor: "#fafafa",
  },
  legend: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 16,
    marginBottom: 8,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendLine: {
    width: 20,
    height: 2,
    backgroundColor: "#9ca3af",
    borderRadius: 1,
  },
  legendLineViolation: {
    width: 20,
    height: 2,
    backgroundColor: "#ef4444",
    borderRadius: 1,
  },
  legendLabel: {
    fontSize: 11,
    color: "#6b7280",
  },
  zoomControls: {
    position: "absolute",
    bottom: 16,
    right: 16,
    flexDirection: "row",
    gap: 8,
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  zoomButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
    justifyContent: "center",
  },
  zoomButtonText: {
    fontSize: 18,
    fontWeight: "600",
    color: "#374151",
  },
});

export default ScopeRadar;
