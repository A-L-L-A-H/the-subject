import { useCallback, useMemo } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { PanGestureHandler, State } from "react-native-gesture-handler";
import { T, Var } from "gt-react-native";
import { Badge } from "../ui/Badge";
import { AppText as TextComponent } from "../ui/AppText";
import { WorkerCard, WaveId, WaveSwimlane } from "./types";
import { WorkerCardComponent } from "./WorkerCard";
import { LegendList } from "@legendapp/list/react-native";

interface WaveSwimlaneViewProps {
  swimlanes: WaveSwimlane[];
  onReorder: (workerId: string, targetWave: WaveId, targetIndex: number) => void;
  onWorkerPress: (worker: WorkerCard) => void;
  selectedWorkerId?: string;
  style?: any;
}

const WAVE_ORDER: WaveId[] = ["W1", "W2", "W3"];

const WAVE_LABELS: Record<WaveId, string> = {
  W1: "Wave 1: Core Router & Scope Contracts",
  W2: "Wave 2: Server Effect Services",
  W3: "Wave 3: T3→Subject Transform & Multi-Surface Wiring",
};

interface SortableWorkerCardProps {
  worker: WorkerCard;
  index: number;
  isSelected: boolean;
  onPress: () => void;
  onDragStart: (workerId: string) => void;
  onDragEnd: (workerId: string, targetIndex: number) => void;
}

function SortableWorkerCard({
  worker,
  index,
  isSelected,
  onPress,
  onDragStart,
  onDragEnd,
}: SortableWorkerCardProps) {
  return (
    <PanGestureHandler
      onGestureEvent={(_e) => {
        onDragStart(worker.id);
      }}
      onHandlerStateChange={(e) => {
        if (e.nativeEvent.state === State.END) {
          const translationX = e.nativeEvent.translationX;
          // Estimate target index based on swipe distance
          const cardWidth = 300; // approximate card width + gap
          const targetOffset = Math.round(translationX / cardWidth);
          const targetIndex = Math.max(0, Math.min(index + targetOffset, 10)); // clamp
          onDragEnd(worker.id, targetIndex);
        }
      }}
    >
      <View style={[styles.cardWrapper, isSelected && styles.cardWrapperSelected]}>
        <TouchableOpacity
          style={styles.cardTouchable}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityState={{ selected: isSelected }}
        >
          <WorkerCardComponent worker={worker} compact={true} />
        </TouchableOpacity>
      </View>
    </PanGestureHandler>
  );
}

function CardSeparator() {
  return <View style={styles.cardSeparator} />;
}

export function WaveSwimlaneView({
  swimlanes,
  onReorder,
  onWorkerPress,
  selectedWorkerId,
  style,
}: WaveSwimlaneViewProps) {
  // Sort swimlanes by wave order
  const orderedSwimlanes = useMemo(
    () => [...swimlanes].sort((a, b) => WAVE_ORDER.indexOf(a.wave) - WAVE_ORDER.indexOf(b.wave)),
    [swimlanes],
  );

  // We need a shared state for drag operations
  // For simplicity, we'll track the currently dragged worker
  // In a real implementation, this would use a more sophisticated drag-drop library

  const renderSwimlane = useCallback(
    (swimlane: WaveSwimlane) => (
      <View key={swimlane.wave} style={styles.swimlaneContainer}>
        <View style={styles.swimlaneHeader}>
          <TextComponent style={styles.swimlaneTitle} selectable={false}>
            <T>
              <Var>{WAVE_LABELS[swimlane.wave]}</Var>
            </T>
          </TextComponent>
          <Badge variant="outline" className="text-xs">
            <TextComponent selectable={false}>
              <T>
                <Var>{swimlane.workers.length}</Var> workers
              </T>
            </TextComponent>
          </Badge>
        </View>

        {swimlane.workers.length === 0 ? (
          <View style={styles.emptySwimlane}>
            <TextComponent style={styles.emptyText} selectable={false}>
              <T>No workers in this wave</T>
            </TextComponent>
          </View>
        ) : (
          // oxlint-disable-next-line thesubject/require-registered-list-scroll -- horizontal swimlane list nested inside outer horizontal ScrollView
          <LegendList
            data={swimlane.workers}
            keyExtractor={(item) => item.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.swimlaneContent}
            extraData={selectedWorkerId}
            renderItem={({ item, index }) => (
              <SortableWorkerCard
                worker={item}
                index={index}
                isSelected={selectedWorkerId === item.id}
                onPress={() => onWorkerPress(item)}
                onDragStart={() => {}}
                onDragEnd={(workerId, targetIndex) => {
                  onReorder(workerId, swimlane.wave, targetIndex);
                }}
              />
            )}
            ItemSeparatorComponent={CardSeparator}
          />
        )}
      </View>
    ),
    [onReorder, onWorkerPress, selectedWorkerId],
  );

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.container, style]}
    >
      {orderedSwimlanes.map(renderSwimlane)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flex: 1,
  },
  swimlaneContainer: {
    minWidth: 320,
    maxWidth: 320,
    flex: 1,
  },
  swimlaneHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    marginBottom: 12,
  },
  swimlaneTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
    flex: 1,
  },
  swimlaneContent: {
    paddingHorizontal: 8,
    paddingBottom: 16,
    gap: 12,
  },
  cardWrapper: {
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  cardWrapperSelected: {
    borderWidth: 2,
    borderColor: "#3b82f6",
    backgroundColor: "#eff6ff",
  },
  cardTouchable: {
    // TouchableOpacity handles press
  },
  cardSeparator: {
    width: 12,
  },
  emptySwimlane: {
    flex: 1,
    minWidth: 280,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    backgroundColor: "#f9fafb",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderStyle: "dashed",
  },
  emptyText: {
    fontSize: 14,
    color: "#9ca3af",
    textAlign: "center",
  },
});

export default WaveSwimlaneView;
