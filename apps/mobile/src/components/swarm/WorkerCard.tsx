import { useMemo } from "react";
import { View, TouchableOpacity, StyleSheet } from "react-native";
import { T, Var } from "gt-react-native";
import { AppText as TextComponent } from "../ui/AppText";
import { Badge } from "../ui/Badge";
import { WorkerCard, WorkerRole, ModelTier, WorkerState, ReviewVerdict } from "./types";

interface WorkerCardProps {
  worker: WorkerCard;
  compact?: boolean;
  showReviewBadge?: boolean;
  showScopeBadge?: boolean;
  onPress?: () => void;
  selected?: boolean;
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

const ROLE_COLORS: Record<WorkerRole, string> = {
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

const REVIEW_BADGE_CLASSES: Record<ReviewVerdict, string> = {
  UNBROKEN: "bg-emerald-100 text-emerald-800 border-emerald-300",
  REJECT: "bg-red-100 text-red-800 border-red-300",
  BLOCKED: "bg-amber-100 text-amber-800 border-amber-300",
};

export function WorkerCardComponent({
  worker,
  compact = false,
  showReviewBadge = true,
  showScopeBadge = true,
  onPress,
  selected = false,
}: WorkerCardProps) {
  const tierInfo = TIER_ICONS[worker.modelTier];
  const roleIcon = ROLE_ICONS[worker.role];
  const stateIcon = STATE_ICONS[worker.state];

  const baseStyle = useMemo(
    () => [styles.card, onPress && styles.cardPressable, selected && styles.cardSelected],
    [onPress, selected],
  );

  if (compact) {
    return (
      <TouchableOpacity
        style={baseStyle}
        onPress={onPress}
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityState={{ selected }}
      >
        <View style={styles.compactHeader}>
          <View style={styles.compactMain}>
            <TextComponent style={styles.roleIcon} selectable={false}>
              {roleIcon}
            </TextComponent>
            <View style={styles.compactInfo}>
              <TextComponent style={styles.compactName} selectable={false}>
                {worker.name}
              </TextComponent>
              <TextComponent style={styles.compactBrief} selectable={false}>
                {worker.brief}
              </TextComponent>
            </View>
          </View>
          <View style={styles.compactState}>
            <Badge variant="outline" className="text-xs">
              <TextComponent selectable={false}>
                {stateIcon}{" "}
                <T>
                  <Var>{worker.state}</Var>
                </T>
              </TextComponent>
            </Badge>
          </View>
        </View>

        <View style={styles.compactBadges}>
          <Badge variant="outline" className={`gap-1 ${ROLE_COLORS[worker.role]}`}>
            <TextComponent selectable={false}>
              {roleIcon}{" "}
              <T>
                <Var>{worker.role}</Var>
              </T>
            </TextComponent>
          </Badge>
          <Badge variant="outline" className="gap-1">
            <TextComponent selectable={false}>
              {tierInfo}{" "}
              <T>
                <Var>{worker.modelTier.toUpperCase()}</Var>
              </T>
            </TextComponent>
          </Badge>
          {showScopeBadge && worker.ownerFiles.length > 0 && (
            <Badge variant="outline" className="gap-1 bg-blue-50 text-blue-700 border-blue-200">
              <TextComponent selectable={false}>
                📁{" "}
                <T>
                  <Var>{worker.ownerFiles.length}</Var> files
                </T>
              </TextComponent>
            </Badge>
          )}
        </View>

        {showReviewBadge && worker.reviewStatus && (
          <View style={styles.reviewBadgeRow}>
            <Badge
              variant="outline"
              className={`gap-1 font-mono ${REVIEW_BADGE_CLASSES[worker.reviewStatus]}`}
            >
              <TextComponent selectable={false}>
                <T>
                  <Var>{worker.reviewStatus}</Var>
                </T>
                {worker.reviewRounds > 0 && (
                  <TextComponent style={styles.reviewRounds} selectable={false}>
                    r{worker.reviewRounds}
                  </TextComponent>
                )}
              </TextComponent>
            </Badge>
          </View>
        )}

        <View style={styles.compactTimestamps}>
          <View style={styles.timestamp}>
            <TextComponent style={styles.timestampLabel} selectable={false}>
              <T>Assigned</T>
            </TextComponent>
            <TextComponent style={styles.timestampValue} selectable={false}>
              <Var>{new Date(worker.assignedAt).toLocaleTimeString()}</Var>
            </TextComponent>
          </View>
          <View style={styles.timestamp}>
            <TextComponent style={styles.timestampLabel} selectable={false}>
              <T>Updated</T>
            </TextComponent>
            <TextComponent style={styles.timestampValue} selectable={false}>
              <Var>{new Date(worker.updatedAt).toLocaleTimeString()}</Var>
            </TextComponent>
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  // Full card view
  return (
    <TouchableOpacity
      style={baseStyle}
      onPress={onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={{ selected }}
    >
      <View style={styles.header}>
        <View style={styles.mainInfo}>
          <TextComponent style={styles.roleIconLarge} selectable={false}>
            {roleIcon}
          </TextComponent>
          <View style={styles.mainInfoText}>
            <TextComponent style={styles.name} selectable={false}>
              {worker.name}
            </TextComponent>
            <TextComponent style={styles.brief} selectable={false}>
              {worker.brief}
            </TextComponent>
            <View style={styles.badgesRow}>
              <Badge variant="outline" className={`gap-1 ${ROLE_COLORS[worker.role]}`}>
                <TextComponent selectable={false}>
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
            </View>
          </View>
        </View>
      </View>

      <View style={styles.details}>
        <View style={styles.ownerFilesRow}>
          <TextComponent style={styles.ownerFilesIcon} selectable={false}>
            📁
          </TextComponent>
          <TextComponent style={styles.ownerFilesLabel} selectable={false}>
            <T>Owner Files:</T>
          </TextComponent>
          <TextComponent style={styles.ownerFilesCount} selectable={false}>
            <Var>{worker.ownerFiles.length}</Var>
          </TextComponent>
          {worker.ownerFiles.length > 0 && (
            <View style={styles.ownerFilesList}>
              {worker.ownerFiles.slice(0, 3).map((file) => (
                <Badge key={file} variant="outline" className="text-[10px] px-1.5 py-0.5">
                  <TextComponent selectable={false}>{file}</TextComponent>
                </Badge>
              ))}
              {worker.ownerFiles.length > 3 && (
                <Badge
                  variant="outline"
                  className="text-[10px] px-1.5 py-0.5 text-muted-foreground"
                >
                  <TextComponent selectable={false}>
                    +{worker.ownerFiles.length - 3} more
                  </TextComponent>
                </Badge>
              )}
            </View>
          )}
        </View>

        {showReviewBadge && worker.reviewStatus && (
          <View style={styles.reviewSection}>
            <View style={styles.reviewRow}>
              <Badge
                variant="outline"
                className={`gap-1 font-mono ${REVIEW_BADGE_CLASSES[worker.reviewStatus]}`}
              >
                <TextComponent selectable={false}>
                  <T>
                    <Var>{worker.reviewStatus}</Var>
                  </T>
                  {worker.reviewRounds > 0 && (
                    <>
                      <TextComponent style={styles.reviewSeparator} selectable={false}>
                        ·
                      </TextComponent>
                      <TextComponent style={styles.reviewRoundsFull} selectable={false}>
                        <T>
                          Round <Var>{worker.reviewRounds}</Var>
                        </T>
                      </TextComponent>
                    </>
                  )}
                </TextComponent>
              </Badge>
              <TextComponent style={styles.reviewNote} selectable={false}>
                <T>r1/r2 counter from reviewer verdicts</T>
              </TextComponent>
            </View>
          </View>
        )}

        <View style={styles.timestamps}>
          <View style={styles.timestampFull}>
            <TextComponent style={styles.timestampLabelFull} selectable={false}>
              <T>Assigned</T>
            </TextComponent>
            <TextComponent style={styles.timestampValueFull} selectable={false}>
              <Var>{new Date(worker.assignedAt).toLocaleString()}</Var>
            </TextComponent>
          </View>
          <View style={styles.timestampFull}>
            <TextComponent style={styles.timestampLabelFull} selectable={false}>
              <T>Updated</T>
            </TextComponent>
            <TextComponent style={styles.timestampValueFull} selectable={false}>
              <Var>{new Date(worker.updatedAt).toLocaleString()}</Var>
            </TextComponent>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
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
    minWidth: 280,
    maxWidth: 320,
  },
  cardPressable: {
    // Pressable styles handled by TouchableOpacity
  },
  cardSelected: {
    borderWidth: 2,
    borderColor: "#3b82f6",
    backgroundColor: "#eff6ff",
  },
  compactHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
  },
  compactMain: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  roleIcon: {
    fontSize: 24,
  },
  roleIconLarge: {
    fontSize: 32,
  },
  compactInfo: {
    minWidth: 0,
    flex: 1,
  },
  compactName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111827",
  },
  compactBrief: {
    fontSize: 12,
    color: "#6b7280",
    marginTop: 2,
  },
  compactState: {
    flexShrink: 0,
  },
  compactBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  reviewBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  reviewRounds: {
    marginLeft: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 10,
    fontWeight: "700",
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.5)",
  },
  compactTimestamps: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#f3f4f6",
  },
  timestamp: {
    flexDirection: "column",
    alignItems: "flex-start",
  },
  timestampLabel: {
    fontSize: 10,
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  timestampValue: {
    fontSize: 11,
    color: "#6b7280",
    fontFamily: "monospace",
  },
  header: {
    marginBottom: 12,
  },
  mainInfo: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  mainInfoText: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 18,
    fontWeight: "600",
    color: "#111827",
  },
  brief: {
    fontSize: 14,
    color: "#6b7280",
    marginTop: 4,
  },
  badgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  details: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#f3f4f6",
  },
  ownerFilesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  ownerFilesIcon: {
    fontSize: 16,
  },
  ownerFilesLabel: {
    fontSize: 14,
    color: "#6b7280",
  },
  ownerFilesCount: {
    fontSize: 14,
    fontWeight: "500",
    color: "#111827",
    fontFamily: "monospace",
  },
  ownerFilesList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 4,
    marginLeft: 24,
  },
  reviewSection: {
    marginBottom: 12,
  },
  reviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  reviewSeparator: {
    marginHorizontal: 4,
  },
  reviewRoundsFull: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    fontSize: 10,
    fontWeight: "700",
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.5)",
  },
  reviewNote: {
    fontSize: 11,
    color: "#9ca3af",
  },
  timestamps: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  timestampFull: {
    flexDirection: "column",
  },
  timestampLabelFull: {
    fontSize: 12,
    fontWeight: "500",
    color: "#6b7280",
  },
  timestampValueFull: {
    fontSize: 12,
    color: "#6b7280",
    marginTop: 2,
    fontFamily: "monospace",
  },
});

export default WorkerCardComponent;
