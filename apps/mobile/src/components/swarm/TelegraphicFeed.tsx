import { useMemo, useCallback } from "react";
import { View, StyleSheet, TouchableOpacity } from "react-native";
import { T, Var } from "gt-react-native";
import { AppText as TextComponent } from "../ui/AppText";
import { Badge } from "../ui/Badge";
import { TelegraphicEntry, WorkerState } from "./types";
import { BottomSheetModal, BottomSheetView, BottomSheetDraggableView } from "@gorhom/bottom-sheet";
import { LegendList } from "@legendapp/list/react-native";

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

const STATE_COLORS: Record<WorkerState, string> = {
  idle: "bg-gray-100 text-gray-700",
  queued: "bg-yellow-100 text-yellow-800",
  starting: "bg-blue-100 text-blue-800",
  running: "bg-green-100 text-green-800",
  waiting: "bg-orange-100 text-orange-800",
  completed: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
  cancelled: "bg-gray-100 text-gray-600",
  interrupted: "bg-red-100 text-red-700",
};

interface TelegraphicFeedProps {
  entries: TelegraphicEntry[];
  onEntryPress: (entry: TelegraphicEntry) => void;
  selectedEntry: TelegraphicEntry | null;
  onCloseSheet: () => void;
  style?: any;
}

const AGENT_COLORS: Record<string, string> = {
  coordinator: "bg-purple-100 text-purple-800",
  "router-core": "bg-blue-100 text-blue-800",
  "green-anchor": "bg-indigo-100 text-indigo-800",
  reviewer: "bg-orange-100 text-orange-800",
  "orchestrator-ops": "bg-green-100 text-green-800",
  "local-router-discovery": "bg-emerald-100 text-emerald-800",
  "git-hygiene-guard": "bg-cyan-100 text-cyan-800",
  "ci-triage-service": "bg-blue-100 text-blue-800",
  "rebrand-t3": "bg-pink-100 text-pink-800",
  "multi-surface-wiring": "bg-violet-100 text-violet-800",
  "ui-web": "bg-slate-100 text-slate-800",
};

function getAgentColor(agent: string): string {
  return AGENT_COLORS[agent] || "bg-gray-100 text-gray-800";
}

function getAgentShortName(agent: string): string {
  const shortNames: Record<string, string> = {
    coordinator: "CORD",
    "router-core": "RCORE",
    "green-anchor": "GANCH",
    reviewer: "REV",
    "orchestrator-ops": "ORCH",
    "local-router-discovery": "LRD",
    "git-hygiene-guard": "GIT",
    "ci-triage-service": "CI",
    "rebrand-t3": "RBT3",
    "multi-surface-wiring": "MSW",
    "ui-web": "UIW",
  };
  return shortNames[agent] || agent.slice(0, 5).toUpperCase();
}

function FeedSeparator() {
  return <View style={styles.separator} />;
}

export function TelegraphicFeed({
  entries,
  onEntryPress,
  selectedEntry,
  onCloseSheet,
  style,
}: TelegraphicFeedProps) {
  const reversedEntries = useMemo(() => [...entries].reverse(), [entries]);

  const renderItem = useCallback(
    ({ item }: { item: TelegraphicEntry }) => (
      <TouchableOpacity
        style={[styles.row, styles.rowPressable]}
        onPress={() => onEntryPress(item)}
        accessibilityRole="button"
      >
        <View style={styles.rowLeft}>
          <TextComponent style={styles.seq} selectable={false}>
            <Var>#{item.seq}</Var>
          </TextComponent>
          <Badge variant="outline" className={`gap-1 text-[10px] ${getAgentColor(item.agent)}`}>
            <TextComponent selectable={false}>{getAgentShortName(item.agent)}</TextComponent>
          </Badge>
          <Badge variant="outline" className={`gap-1 text-[10px] ${STATE_COLORS[item.status]}`}>
            <TextComponent selectable={false}>
              {STATE_ICONS[item.status]}{" "}
              <T>
                <Var>{item.status}</Var>
              </T>
            </TextComponent>
          </Badge>
        </View>
        <View style={styles.rowRight}>
          <TextComponent style={styles.delta} selectable={false} numberOfLines={1}>
            {item.delta}
          </TextComponent>
          <TextComponent style={styles.timestamp} selectable={false}>
            <Var>{new Date(item.timestamp).toLocaleTimeString()}</Var>
          </TextComponent>
        </View>
      </TouchableOpacity>
    ),
    [onEntryPress],
  );

  // Bottom Sheet for expanded entry
  const renderSheet = useCallback(() => {
    if (!selectedEntry) return null;

    return (
      <BottomSheetModal
        index={selectedEntry ? 1 : 0}
        onChange={onCloseSheet}
        snapPoints={["25%", "75%", "90%"]}
        enablePanDownToClose={true}
        enableOverDrag={true}
      >
        <BottomSheetView style={styles.sheetContent}>
          <BottomSheetDraggableView style={styles.sheetHandle}>
            <View style={styles.sheetHandleBar} />
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderLeft}>
                <Badge variant="outline" className={`gap-1 ${getAgentColor(selectedEntry.agent)}`}>
                  <TextComponent selectable={false}>
                    {getAgentShortName(selectedEntry.agent)}
                  </TextComponent>
                </Badge>
                <Badge variant="outline" className={`gap-1 ${STATE_COLORS[selectedEntry.status]}`}>
                  <TextComponent selectable={false}>
                    {STATE_ICONS[selectedEntry.status]}{" "}
                    <T>
                      <Var>{selectedEntry.status}</Var>
                    </T>
                  </TextComponent>
                </Badge>
              </View>
              <TextComponent style={styles.sheetSeq} selectable={false}>
                <T>
                  Entry #<Var>{selectedEntry.seq}</Var>
                </T>
              </TextComponent>
            </View>
          </BottomSheetDraggableView>

          <View style={styles.sheetBody}>
            <View style={styles.sheetSection}>
              <TextComponent style={styles.sheetSectionTitle} selectable={false}>
                <T>Summary</T>
              </TextComponent>
              <TextComponent style={styles.sheetSectionText} selectable={false}>
                {selectedEntry.delta}
              </TextComponent>
            </View>

            <View style={styles.sheetSection}>
              <TextComponent style={styles.sheetSectionTitle} selectable={false}>
                <T>Timestamp</T>
              </TextComponent>
              <TextComponent style={styles.sheetSectionText} selectable={false}>
                <Var>{new Date(selectedEntry.timestamp).toLocaleString()}</Var>
              </TextComponent>
            </View>

            {selectedEntry.fullDiff && (
              <View style={styles.sheetSection}>
                <TextComponent style={styles.sheetSectionTitle} selectable={false}>
                  <T>Full Diff</T>
                </TextComponent>
                <TextComponent
                  style={[
                    styles.sheetSectionText,
                    styles.sheetCodeBlock,
                    { fontFamily: "monospace" },
                  ]}
                  selectable={true}
                >
                  {selectedEntry.fullDiff}
                </TextComponent>
              </View>
            )}

            {selectedEntry.testOutput && (
              <View style={styles.sheetSection}>
                <TextComponent style={styles.sheetSectionTitle} selectable={false}>
                  <T>Test Output</T>
                </TextComponent>
                <TextComponent
                  style={[
                    styles.sheetSectionText,
                    styles.sheetCodeBlock,
                    { fontFamily: "monospace" },
                  ]}
                  selectable={true}
                >
                  {selectedEntry.testOutput}
                </TextComponent>
              </View>
            )}

            {selectedEntry.attackVectors && selectedEntry.attackVectors.length > 0 && (
              <View style={styles.sheetSection}>
                <TextComponent style={styles.sheetSectionTitle} selectable={false}>
                  <T>Attack Vectors Probed</T>
                </TextComponent>
                <View style={styles.attackVectorsList}>
                  {selectedEntry.attackVectors.map((vector) => (
                    <View key={vector} style={styles.attackVectorItem}>
                      <TextComponent style={styles.attackVectorBullet} selectable={false}>
                        ▸
                      </TextComponent>
                      <TextComponent style={styles.attackVectorText} selectable={false}>
                        {vector}
                      </TextComponent>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </View>
        </BottomSheetView>
      </BottomSheetModal>
    );
  }, [selectedEntry, onCloseSheet]);

  return (
    <View style={[styles.container, style]}>
      {/* oxlint-disable-next-line thesubject/require-registered-list-scroll -- feed rendered inside TabView scene without native header scroll registration */}
      <LegendList
        data={reversedEntries}
        keyExtractor={(item) => String(item.seq)}
        renderItem={renderItem}
        ItemSeparatorComponent={FeedSeparator}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <TextComponent style={styles.emptyText} selectable={false}>
              <T>No telegraphic entries</T>
            </TextComponent>
          </View>
        }
      />
      {renderSheet()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    paddingBottom: 100, // Space for bottom sheet handle
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: "#fafafa",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  rowPressable: {
    // Pressable handled by TouchableOpacity
  },
  rowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  rowRight: {
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 2,
    minWidth: 80,
  },
  seq: {
    fontSize: 11,
    fontWeight: "600",
    color: "#6b7280",
    fontFamily: "monospace",
    minWidth: 36,
  },
  delta: {
    fontSize: 13,
    color: "#111827",
    textAlign: "right",
  },
  timestamp: {
    fontSize: 10,
    color: "#9ca3af",
    fontFamily: "monospace",
    textAlign: "right",
  },
  separator: {
    height: 8,
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  emptyText: {
    fontSize: 14,
    color: "#9ca3af",
    textAlign: "center",
  },
  // Bottom Sheet Styles
  sheetContent: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    flex: 1,
  },
  sheetHandle: {
    paddingTop: 8,
  },
  sheetHandleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#d1d5db",
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  sheetHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sheetSeq: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
  },
  sheetBody: {
    flex: 1,
    padding: 16,
    gap: 16,
  },
  sheetSection: {
    gap: 8,
  },
  sheetSectionTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  sheetSectionText: {
    fontSize: 13,
    color: "#111827",
    lineHeight: 20,
  },
  sheetCodeBlock: {
    backgroundColor: "#1f2937",
    borderRadius: 8,
    padding: 12,
    color: "#e5e7eb",
    fontSize: 11,
    lineHeight: 18,
  },
  attackVectorsList: {
    gap: 8,
  },
  attackVectorItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  attackVectorBullet: {
    fontSize: 13,
    fontWeight: "600",
    color: "#ef4444",
    marginTop: 1,
  },
  attackVectorText: {
    fontSize: 13,
    color: "#111827",
    flex: 1,
  },
});

export default TelegraphicFeed;
