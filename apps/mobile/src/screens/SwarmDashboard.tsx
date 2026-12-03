import { useState, useCallback, useMemo } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { T, Var, useGT } from "gt-react-native";
import type { SwarmScopeViolation, SwarmWorkerAssignment } from "@thesubject/contracts";
import { AppText as TextComponent } from "../components/ui/AppText";
import { Badge } from "../components/ui/Badge";
import { TabView } from "react-native-tab-view";

import { useSwarm } from "../hooks/useSwarm";
import { WaveSwimlaneView } from "../components/swarm/WaveSwimlaneView";
import { OffloadTelemetryBar } from "../components/swarm/OffloadTelemetryBar";
import { ScopeRadar } from "../components/swarm/ScopeRadar";
import { TelegraphicFeed } from "../components/swarm/TelegraphicFeed";
import { WorkerCard, WaveSwimlane, TelegraphicEntry } from "../components/swarm/types";

const TABS = [
  { key: "swimlanes", title: <T>Swimlanes</T> },
  { key: "radar", title: <T>Scope Radar</T> },
  { key: "feed", title: <T>Telegraphic</T> },
];

export function SwarmDashboard() {
  const gt = useGT();
  const {
    swimlanes,
    telemetry,
    scopeRadar,
    telegraphicEntries,
    assignments,
    violations,
    selectedWorkerId,
    selectedEntry,
    isLoading,
    error,
    selectWorker,
    selectEntry,
    reorderWorker,
    refresh,
  } = useSwarm();

  const [refreshing, setRefreshing] = useState(false);
  const [tabIndex, setTabIndex] = useState(0);

  const allWorkers = useMemo(() => swimlanes.flatMap((s: WaveSwimlane) => s.workers), [swimlanes]);

  const partialAssignments = useMemo(() => {
    const assignedIds = new Set(allWorkers.map((w) => w.id));
    return assignments.filter((a) => !assignedIds.has(a.workerId));
  }, [allWorkers, assignments]);

  const selectedWorker = useMemo(
    () => (selectedWorkerId ? allWorkers.find((w) => w.id === selectedWorkerId) : undefined),
    [allWorkers, selectedWorkerId],
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  const handleWorkerPress = useCallback(
    (worker: WorkerCard) => {
      selectWorker(worker.id);
    },
    [selectWorker],
  );

  const handleReorder = useCallback(
    (workerId: string, targetWave: WaveSwimlane["wave"], targetIndex: number) => {
      reorderWorker(workerId, targetWave, targetIndex);
    },
    [reorderWorker],
  );

  const handleEntryPress = useCallback(
    (entry: TelegraphicEntry) => {
      selectEntry(entry);
    },
    [selectEntry],
  );

  const handleCloseSheet = useCallback(() => {
    selectEntry(null);
  }, [selectEntry]);

  const renderSwimlanesTab = useCallback(
    () => (
      <View style={styles.tabContent}>
        <OffloadTelemetryBar
          telemetry={telemetry}
          onRefresh={handleRefresh}
          refreshing={refreshing}
        />
        {isLoading ? (
          <View style={styles.loadingContainer}>
            <TextComponent style={styles.loadingText} selectable={false}>
              <T>Loading swarm data...</T>
            </TextComponent>
          </View>
        ) : error ? (
          <View style={styles.errorContainer}>
            <TextComponent style={styles.errorText} selectable={false}>
              <T>
                <Var>{error}</Var>
              </T>
            </TextComponent>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={handleRefresh}
              accessibilityLabel={gt("Retry")}
            >
              <TextComponent style={styles.retryButtonText} selectable={false}>
                <T>Retry</T>
              </TextComponent>
            </TouchableOpacity>
          </View>
        ) : allWorkers.length === 0 && partialAssignments.length === 0 ? (
          <View style={styles.emptyContainer}>
            <TextComponent style={styles.emptyTitle} selectable={false}>
              <T>No persisted swarm workers yet</T>
            </TextComponent>
            <TextComponent style={styles.emptySubtitle} selectable={false}>
              <T>Workers, review verdicts, and scope violations will appear once persisted.</T>
            </TextComponent>
          </View>
        ) : (
          <View style={styles.swimlanesContent}>
            {allWorkers.length > 0 && (
              <WaveSwimlaneView
                swimlanes={swimlanes}
                onReorder={handleReorder}
                onWorkerPress={handleWorkerPress}
                selectedWorkerId={selectedWorkerId ?? undefined}
                style={styles.swimlanesContent}
              />
            )}
            {partialAssignments.length > 0 && (
              <PartialAssignmentsSection assignments={partialAssignments} />
            )}
          </View>
        )}
      </View>
    ),
    [
      telemetry,
      refreshing,
      isLoading,
      error,
      allWorkers.length,
      partialAssignments,
      swimlanes,
      selectedWorkerId,
      handleRefresh,
      handleReorder,
      handleWorkerPress,
      gt,
    ],
  );

  const renderRadarTab = useCallback(
    () => (
      <View style={styles.tabContent}>
        <OffloadTelemetryBar
          telemetry={telemetry}
          onRefresh={handleRefresh}
          refreshing={refreshing}
        />
        {isLoading ? (
          <View style={styles.loadingContainer}>
            <TextComponent style={styles.loadingText} selectable={false}>
              <T>Loading scope radar...</T>
            </TextComponent>
          </View>
        ) : scopeRadar.nodes.length === 0 && violations.length === 0 ? (
          <View style={styles.emptyContainer}>
            <TextComponent style={styles.emptyTitle} selectable={false}>
              <T>No scope data persisted</T>
            </TextComponent>
          </View>
        ) : (
          <View style={styles.radarContent}>
            {scopeRadar.nodes.length > 0 && (
              <ScopeRadar
                data={scopeRadar}
                workers={allWorkers}
                onNodePress={(_node, worker) => {
                  if (worker) selectWorker(worker.id);
                }}
                selectedNodeId={undefined}
                style={styles.radarContent}
              />
            )}
            {violations.length > 0 && <ScopeViolationsList violations={violations} />}
          </View>
        )}
      </View>
    ),
    [
      telemetry,
      refreshing,
      isLoading,
      scopeRadar,
      violations,
      allWorkers,
      selectWorker,
      handleRefresh,
    ],
  );

  const renderFeedTab = useCallback(
    () => (
      <View style={styles.tabContent}>
        <OffloadTelemetryBar
          telemetry={telemetry}
          onRefresh={handleRefresh}
          refreshing={refreshing}
        />
        <TelegraphicFeed
          entries={telegraphicEntries}
          onEntryPress={handleEntryPress}
          selectedEntry={selectedEntry}
          onCloseSheet={handleCloseSheet}
          style={styles.feedContent}
        />
      </View>
    ),
    [
      telemetry,
      refreshing,
      telegraphicEntries,
      selectedEntry,
      handleEntryPress,
      handleCloseSheet,
      handleRefresh,
    ],
  );

  const renderScene = useCallback(
    (props: { route: { key: string } }) => {
      const renderer = {
        swimlanes: renderSwimlanesTab,
        radar: renderRadarTab,
        feed: renderFeedTab,
      }[props.route.key];
      return renderer ? renderer() : null;
    },
    [renderSwimlanesTab, renderRadarTab, renderFeedTab],
  );

  const renderTabBar = useCallback(
    (props: any) => (
      <View style={styles.tabBar} pointerEvents="box-none">
        {TABS.map((tab, i) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tabButton, i === tabIndex && styles.tabButtonActive]}
            onPress={() => {
              props.navigation.jumpTo(tab.key);
              setTabIndex(i);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === tabIndex }}
          >
            <TextComponent
              style={[styles.tabButtonText, i === tabIndex && styles.tabButtonTextActive]}
              selectable={false}
            >
              {tab.title}
            </TextComponent>
          </TouchableOpacity>
        ))}
        <View
          style={[
            styles.tabIndicator,
            {
              transform: [
                {
                  translateX: (props.layout.width / TABS.length) * tabIndex,
                },
              ],
            },
          ]}
        />
      </View>
    ),
    [tabIndex],
  );

  return (
    <View style={styles.container}>
      <TabView
        navigationState={{ index: tabIndex, routes: TABS }}
        renderScene={renderScene}
        renderTabBar={renderTabBar}
        onIndexChange={setTabIndex}
        initialLayout={{ width: 0 }} // Will be measured
        style={styles.tabView}
      />

      {/* Selected Worker Detail Panel */}
      {selectedWorker && (
        <View style={styles.detailPanel}>
          <View style={styles.detailHeader}>
            <TextComponent style={styles.detailTitle} selectable={false}>
              <T>Worker Details</T>
            </TextComponent>
            <TouchableOpacity
              onPress={() => selectWorker(null)}
              accessibilityLabel={gt("Close details")}
              style={styles.detailClose}
            >
              <TextComponent selectable={false} style={styles.detailCloseText}>
                <T>✕</T>
              </TextComponent>
            </TouchableOpacity>
          </View>
          <WorkerDetailPanel worker={selectedWorker} />
        </View>
      )}
    </View>
  );
}

function PartialAssignmentsSection({
  assignments,
}: {
  assignments: ReadonlyArray<SwarmWorkerAssignment>;
}) {
  return (
    <View style={styles.partialSection}>
      <TextComponent style={styles.partialSectionTitle} selectable={false}>
        <T>Unassigned Workers</T>
      </TextComponent>
      <ScrollView style={styles.partialList} showsVerticalScrollIndicator={false}>
        {assignments.map((assignment) => (
          <View
            key={`${assignment.swarmSessionId}:${assignment.workerId}`}
            style={styles.partialCard}
          >
            <TextComponent style={styles.partialName} selectable={false}>
              {assignment.name ?? assignment.workerId}
            </TextComponent>
            <TextComponent style={styles.partialBrief} selectable={false}>
              {assignment.brief ? assignment.brief : <T>No brief provided</T>}
            </TextComponent>
            <View style={styles.partialBadges}>
              <Badge variant="outline" className="text-[11px] px-2 py-0.5">
                <TextComponent selectable={false}>
                  {assignment.wave ? assignment.wave : <T>Unassigned wave</T>}
                </TextComponent>
              </Badge>
              <Badge variant="outline" className="text-[11px] px-2 py-0.5">
                <TextComponent selectable={false}>
                  {assignment.modelTier ? assignment.modelTier : <T>No model tier</T>}
                </TextComponent>
              </Badge>
              <Badge variant="outline" className="text-[11px] px-2 py-0.5">
                <TextComponent selectable={false}>
                  <T>
                    <Var>{assignment.state ?? "idle"}</Var>
                  </T>
                </TextComponent>
              </Badge>
              {assignment.ownerFiles && assignment.ownerFiles.length > 0 && (
                <Badge variant="outline" className="text-[11px] px-2 py-0.5">
                  <TextComponent selectable={false}>
                    <T>
                      <Var>{assignment.ownerFiles.length}</Var> files
                    </T>
                  </TextComponent>
                </Badge>
              )}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function ScopeViolationsList({ violations }: { violations: ReadonlyArray<SwarmScopeViolation> }) {
  return (
    <View style={styles.violationsSection}>
      <TextComponent style={styles.violationsTitle} selectable={false}>
        <T>
          Scope Violations (<Var>{violations.length}</Var>)
        </T>
      </TextComponent>
      <ScrollView style={styles.violationsList} showsVerticalScrollIndicator={false}>
        {violations.map((violation) => (
          <View
            key={`${violation.guardRunId}:${violation.workerId}:${violation.filePath}`}
            style={styles.violationRow}
          >
            <TextComponent style={styles.violationWorker} selectable={false}>
              {violation.workerId}
            </TextComponent>
            <TextComponent style={styles.violationPath} selectable={false}>
              {violation.filePath}
            </TextComponent>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

interface WorkerDetailPanelProps {
  worker: WorkerCard;
}

function WorkerDetailPanel({ worker }: WorkerDetailPanelProps) {
  const ROLE_ICONS: Record<WorkerCard["role"], string> = {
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

  const STATE_ICONS: Record<WorkerCard["state"], string> = {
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

  const TIER_ICONS: Record<WorkerCard["modelTier"], string> = {
    local: "🏠",
    "tier-1": "1️⃣",
    "tier-2": "2️⃣",
    "tier-3": "3️⃣",
    "tier-4": "4️⃣",
  };

  const ROLE_COLORS: Record<WorkerCard["role"], string> = {
    coordinator: "bg-purple-100 text-purple-800",
    research: "bg-blue-100 text-blue-800",
    implementation: "bg-green-100 text-green-800",
    review: "bg-orange-100 text-orange-800",
    audit: "bg-red-100 text-red-800",
    design: "bg-pink-100 text-pink-800",
    test: "bg-cyan-100 text-cyan-800",
    monitor: "bg-gray-100 text-gray-800",
    general: "bg-slate-100 text-slate-800",
  };

  const STATE_COLORS: Record<WorkerCard["state"], string> = {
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

  const REVIEW_BADGE_CLASSES: Record<string, string> = {
    UNBROKEN: "bg-emerald-100 text-emerald-800 border-emerald-300",
    REJECT: "bg-red-100 text-red-800 border-red-300",
    BLOCKED: "bg-amber-100 text-amber-800 border-amber-300",
  };

  return (
    <ScrollView style={styles.detailScroll} showsVerticalScrollIndicator={false}>
      <View style={styles.detailCard}>
        <View style={styles.detailHeaderRow}>
          <TextComponent style={styles.detailRoleIcon} selectable={false}>
            {ROLE_ICONS[worker.role]}
          </TextComponent>
          <View style={styles.detailMainInfo}>
            <TextComponent style={styles.detailName} selectable={false}>
              {worker.name}
            </TextComponent>
            <TextComponent style={styles.detailBrief} selectable={false}>
              {worker.brief ? worker.brief : <T>No brief provided</T>}
            </TextComponent>
          </View>
        </View>

        <View style={styles.detailBadges}>
          <Badge variant="outline" className={`gap-1 ${ROLE_COLORS[worker.role]}`}>
            <TextComponent selectable={false}>
              {ROLE_ICONS[worker.role]}{" "}
              <T>
                <Var>{worker.role}</Var>
              </T>
            </TextComponent>
          </Badge>
          <Badge variant="outline" className="gap-1">
            <TextComponent selectable={false}>
              {TIER_ICONS[worker.modelTier]}{" "}
              <T>
                <Var>{worker.modelTier.toUpperCase()}</Var>
              </T>
            </TextComponent>
          </Badge>
          <Badge variant="outline" className={`gap-1 ${STATE_COLORS[worker.state]}`}>
            <TextComponent selectable={false}>
              {STATE_ICONS[worker.state]}{" "}
              <T>
                <Var>{worker.state}</Var>
              </T>
            </TextComponent>
          </Badge>
          <Badge variant="outline" className="gap-1 bg-blue-50 text-blue-700 border-blue-200">
            <TextComponent selectable={false}>
              📁{" "}
              <T>
                <Var>{worker.ownerFiles.length}</Var> files
              </T>
            </TextComponent>
          </Badge>
        </View>

        {worker.reviewStatus && (
          <View style={styles.detailReviewSection}>
            <Badge
              variant="outline"
              className={`gap-1 font-mono ${REVIEW_BADGE_CLASSES[worker.reviewStatus] ?? "bg-gray-100 text-gray-600 border-gray-300"}`}
            >
              <TextComponent selectable={false}>
                <T>
                  <Var>{worker.reviewStatus}</Var>
                </T>
                {worker.reviewRounds > 0 && (
                  <>
                    <TextComponent style={styles.detailReviewSeparator} selectable={false}>
                      ·
                    </TextComponent>
                    <TextComponent style={styles.detailReviewRounds} selectable={false}>
                      <T>
                        Round <Var>{worker.reviewRounds}</Var>
                      </T>
                    </TextComponent>
                  </>
                )}
              </TextComponent>
            </Badge>
            <TextComponent style={styles.detailReviewNote} selectable={false}>
              <T>r1/r2 counter from reviewer verdicts</T>
            </TextComponent>
          </View>
        )}

        <View style={styles.detailOwnerFiles}>
          <TextComponent style={styles.detailSectionTitle} selectable={false}>
            <T>Owner Files</T>
          </TextComponent>
          {worker.ownerFiles.length === 0 ? (
            <TextComponent style={styles.detailEmptyFiles} selectable={false}>
              <T>No files assigned</T>
            </TextComponent>
          ) : (
            <View style={styles.detailFilesList}>
              {worker.ownerFiles.map((file) => (
                <Badge key={file} variant="outline" className="text-[11px] px-2 py-1">
                  <TextComponent selectable={false}>{file}</TextComponent>
                </Badge>
              ))}
            </View>
          )}
        </View>

        <View style={styles.detailTimestamps}>
          <View style={styles.detailTimestamp}>
            <TextComponent style={styles.detailTimestampLabel} selectable={false}>
              <T>Assigned</T>
            </TextComponent>
            <TextComponent style={styles.detailTimestampValue} selectable={false}>
              <Var>{new Date(worker.assignedAt).toLocaleString()}</Var>
            </TextComponent>
          </View>
          <View style={styles.detailTimestamp}>
            <TextComponent style={styles.detailTimestampLabel} selectable={false}>
              <T>Updated</T>
            </TextComponent>
            <TextComponent style={styles.detailTimestampValue} selectable={false}>
              <Var>{new Date(worker.updatedAt).toLocaleString()}</Var>
            </TextComponent>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#fff",
  },
  tabView: {
    flex: 1,
  },
  tabBar: {
    flexDirection: "row",
    height: 48,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
    alignItems: "center",
    position: "relative",
  },
  tabButton: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  tabButtonActive: {
    // Active state handled by text color
  },
  tabButtonText: {
    fontSize: 13,
    fontWeight: "500",
    color: "#9ca3af",
  },
  tabButtonTextActive: {
    color: "#3b82f6",
    fontWeight: "600",
  },
  tabIndicator: {
    position: "absolute",
    bottom: 0,
    height: 3,
    width: "33.33%",
    backgroundColor: "#3b82f6",
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  tabContent: {
    flex: 1,
  },
  swimlanesContent: {
    flex: 1,
  },
  radarContent: {
    flex: 1,
  },
  feedContent: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  loadingText: {
    fontSize: 16,
    color: "#6b7280",
  },
  errorContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 16,
  },
  errorText: {
    fontSize: 14,
    color: "#ef4444",
    textAlign: "center",
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    backgroundColor: "#3b82f6",
    borderRadius: 8,
  },
  retryButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#fff",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#374151",
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#6b7280",
    textAlign: "center",
  },
  partialSection: {
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxHeight: "45%",
  },
  partialSectionTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  partialList: {
    flexGrow: 0,
  },
  partialCard: {
    backgroundColor: "#f9fafb",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 12,
    marginBottom: 8,
    gap: 6,
  },
  partialName: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
  },
  partialBrief: {
    fontSize: 12,
    color: "#6b7280",
  },
  partialBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  violationsSection: {
    borderTopWidth: 1,
    borderTopColor: "#fecaca",
    backgroundColor: "#fef2f2",
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxHeight: "40%",
  },
  violationsTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#b91c1c",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  violationsList: {
    flexGrow: 0,
  },
  violationRow: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#fee2e2",
    gap: 2,
  },
  violationWorker: {
    fontSize: 12,
    fontWeight: "600",
    color: "#991b1b",
  },
  violationPath: {
    fontSize: 12,
    color: "#b91c1c",
    fontFamily: "monospace",
  },
  detailPanel: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    maxHeight: "60%",
    backgroundColor: "#fff",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
    zIndex: 10,
  },
  detailHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  detailTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111827",
  },
  detailClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
    justifyContent: "center",
  },
  detailCloseText: {
    fontSize: 18,
    color: "#6b7280",
  },
  detailScroll: {
    flex: 1,
    padding: 16,
  },
  detailCard: {
    backgroundColor: "#fafafa",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 16,
  },
  detailHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 12,
  },
  detailRoleIcon: {
    fontSize: 32,
  },
  detailMainInfo: {
    flex: 1,
  },
  detailName: {
    fontSize: 18,
    fontWeight: "600",
    color: "#111827",
  },
  detailBrief: {
    fontSize: 14,
    color: "#6b7280",
    marginTop: 4,
  },
  detailBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 16,
  },
  detailReviewSection: {
    marginBottom: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  detailReviewSeparator: {
    marginHorizontal: 4,
  },
  detailReviewRounds: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    fontSize: 10,
    fontWeight: "700",
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.5)",
  },
  detailReviewNote: {
    fontSize: 11,
    color: "#9ca3af",
    marginTop: 4,
  },
  detailOwnerFiles: {
    marginBottom: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  detailSectionTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  detailEmptyFiles: {
    fontSize: 13,
    color: "#9ca3af",
    fontStyle: "italic",
  },
  detailFilesList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  detailTimestamps: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  detailTimestamp: {
    flexDirection: "column",
  },
  detailTimestampLabel: {
    fontSize: 11,
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  detailTimestampValue: {
    fontSize: 12,
    color: "#6b7280",
    marginTop: 2,
    fontFamily: "monospace",
  },
});

export default SwarmDashboard;
