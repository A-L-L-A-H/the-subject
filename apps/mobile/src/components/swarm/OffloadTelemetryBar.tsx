import { View, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { RefreshControl } from "../ui/RefreshControl";
import { T, Var } from "gt-react-native";
import { AppText as TextComponent } from "../ui/AppText";
import { Badge } from "../ui/Badge";
import { OffloadTelemetry } from "./types";

interface OffloadTelemetryBarProps {
  telemetry: OffloadTelemetry;
  onRefresh: () => void;
  refreshing?: boolean;
}

const HEALTH_CLASSES: Record<OffloadTelemetry["routerHealth"], string> = {
  healthy: "bg-emerald-100 text-emerald-800 border-emerald-300",
  degraded: "bg-amber-100 text-amber-800 border-amber-300",
  down: "bg-red-100 text-red-800 border-red-300",
};

const HEALTH_ICONS: Record<OffloadTelemetry["routerHealth"], string> = {
  healthy: "✅",
  degraded: "⚠️",
  down: "❌",
};

export function OffloadTelemetryBar({
  telemetry,
  onRefresh,
  refreshing = false,
}: OffloadTelemetryBarProps) {
  const formattedTokenSavings = (() => {
    const n = telemetry.tokenSavingsEstimate;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  })();

  const progressColor = (() => {
    if (telemetry.offloadRatioPercent >= 70) return "#10b981"; // emerald
    if (telemetry.offloadRatioPercent >= 40) return "#f59e0b"; // amber
    return "#ef4444"; // red
  })();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={["#3b82f6"]}
          progressViewOffset={100}
        />
      }
      contentContainerStyle={styles.container}
      style={styles.scrollView}
    >
      <View style={[styles.card, styles.healthCard]}>
        <View style={styles.healthHeader}>
          <View style={styles.healthIcon}>
            <TextComponent selectable={false} style={styles.healthIconText}>
              {HEALTH_ICONS[telemetry.routerHealth]}
            </TextComponent>
          </View>
          <View style={styles.healthInfo}>
            <TextComponent style={styles.healthTitle} selectable={false}>
              <T>Router Health</T>
            </TextComponent>
            <TextComponent style={styles.healthSubtitle} selectable={false}>
              <T>Magpie Local Router</T>
            </TextComponent>
          </View>
          <Badge variant="outline" className={`gap-1 ${HEALTH_CLASSES[telemetry.routerHealth]}`}>
            <TextComponent selectable={false}>
              <T>
                <Var>{telemetry.routerHealth.toUpperCase()}</Var>
              </T>
            </TextComponent>
          </Badge>
        </View>
        <View style={styles.healthMetrics}>
          <View style={styles.metric}>
            <TextComponent style={styles.metricLabel} selectable={false}>
              <T>Group Latency</T>
            </TextComponent>
            <TextComponent style={styles.metricValue} selectable={false}>
              <Var>{telemetry.groupLatencyMs}ms</Var>
            </TextComponent>
          </View>
          <View style={styles.metric}>
            <TextComponent style={styles.metricLabel} selectable={false}>
              <T>Never-Stuck</T>
            </TextComponent>
            <TextComponent style={styles.metricValue} selectable={false}>
              <Var>{telemetry.neverStuckLatencyMs}ms</Var>
            </TextComponent>
          </View>
          <View style={styles.metric}>
            <TextComponent style={styles.metricLabel} selectable={false}>
              <T>Local Routers</T>
            </TextComponent>
            <TextComponent style={styles.metricValue} selectable={false}>
              <Var>{telemetry.localRouterDiscoveries}</Var>
            </TextComponent>
          </View>
        </View>
      </View>

      <View style={[styles.card, styles.offloadCard]}>
        <View style={styles.offloadHeader}>
          <TextComponent style={styles.offloadTitle} selectable={false}>
            <T>Offload Ratio</T>
          </TextComponent>
          <TextComponent style={styles.offloadPercent} selectable={false}>
            <Var>{telemetry.offloadRatioPercent.toFixed(1)}%</Var>
          </TextComponent>
        </View>
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${Math.min(telemetry.offloadRatioPercent, 100)}%` },
              { backgroundColor: progressColor },
            ]}
          />
        </View>
        <View style={styles.offloadLabels}>
          <TextComponent style={styles.offloadLabel} selectable={false}>
            <T>Local First</T>
          </TextComponent>
          <TextComponent style={styles.offloadLabel} selectable={false}>
            <T>Cloud Offload</T>
          </TextComponent>
        </View>
      </View>

      <View style={[styles.card, styles.savingsCard]}>
        <View style={styles.savingsHeader}>
          <TextComponent style={styles.savingsIcon} selectable={false}>
            💰
          </TextComponent>
          <View style={styles.savingsInfo}>
            <TextComponent style={styles.savingsTitle} selectable={false}>
              <T>Token Savings</T>
            </TextComponent>
            <TextComponent style={styles.savingsSubtitle} selectable={false}>
              <T>Estimated vs baseline</T>
            </TextComponent>
          </View>
        </View>
        <TextComponent style={styles.savingsValue} selectable={false}>
          <Var>{formattedTokenSavings}</Var>
        </TextComponent>
        <TextComponent style={styles.savingsUnit} selectable={false}>
          <T>tokens</T>
        </TextComponent>
      </View>

      <View style={[styles.card, styles.updatedCard]}>
        <TouchableOpacity
          onPress={onRefresh}
          accessibilityRole="button"
          style={styles.updatedButton}
        >
          <TextComponent style={styles.updatedIcon} selectable={false}>
            🔄
          </TextComponent>
          <View style={styles.updatedInfo}>
            <TextComponent style={styles.updatedLabel} selectable={false}>
              <T>Last Updated</T>
            </TextComponent>
            <TextComponent style={styles.updatedValue} selectable={false}>
              <Var>{new Date(telemetry.lastUpdated).toLocaleTimeString()}</Var>
            </TextComponent>
          </View>
          <TextComponent style={styles.updatedHint} selectable={false}>
            <T>Pull to refresh</T>
          </TextComponent>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollView: {
    backgroundColor: "#fafafa",
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  container: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 120,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
    minWidth: 160,
    flex: 1,
  },
  healthCard: {
    minWidth: 200,
  },
  offloadCard: {
    minWidth: 180,
  },
  savingsCard: {
    minWidth: 160,
  },
  updatedCard: {
    minWidth: 160,
  },
  healthHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  healthIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
    justifyContent: "center",
  },
  healthIconText: {
    fontSize: 16,
  },
  healthInfo: {
    flex: 1,
    minWidth: 0,
  },
  healthTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  healthSubtitle: {
    fontSize: 11,
    color: "#9ca3af",
    marginTop: 1,
  },
  healthMetrics: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  metric: {
    flex: 1,
    alignItems: "center",
  },
  metricLabel: {
    fontSize: 10,
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
    fontFamily: "monospace",
  },
  offloadHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  offloadTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  offloadPercent: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
    fontFamily: "monospace",
  },
  progressTrack: {
    height: 6,
    backgroundColor: "#e5e7eb",
    borderRadius: 3,
    overflow: "hidden",
    marginBottom: 8,
  },
  progressFill: {
    height: "100%",
    borderRadius: 3,
  },
  offloadLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  offloadLabel: {
    fontSize: 10,
    color: "#9ca3af",
  },
  savingsHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  savingsIcon: {
    fontSize: 20,
  },
  savingsInfo: {
    flex: 1,
  },
  savingsTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  savingsSubtitle: {
    fontSize: 11,
    color: "#9ca3af",
    marginTop: 1,
  },
  savingsValue: {
    fontSize: 24,
    fontWeight: "700",
    color: "#059669",
    fontFamily: "monospace",
  },
  savingsUnit: {
    fontSize: 11,
    color: "#9ca3af",
    marginTop: -4,
  },
  updatedButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  updatedIcon: {
    fontSize: 20,
  },
  updatedInfo: {
    flex: 1,
  },
  updatedLabel: {
    fontSize: 11,
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  updatedValue: {
    fontSize: 13,
    fontWeight: "500",
    color: "#111827",
    fontFamily: "monospace",
    marginTop: 2,
  },
  updatedHint: {
    fontSize: 11,
    color: "#3b82f6",
    fontWeight: "500",
  },
});

export default OffloadTelemetryBar;
