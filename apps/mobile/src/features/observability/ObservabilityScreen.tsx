import { T, useGT, Var } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";

type RowProps = {
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly detail?: ReactNode;
  readonly actionLabel?: ReactNode;
  readonly onAction?: () => void;
};

function Section(props: { readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{props.title}</Text>
      {props.children}
    </View>
  );
}

function Row(props: RowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.rowCopy}>
        <Text style={styles.rowLabel}>{props.label}</Text>
        <Text style={styles.rowValue}>{props.value}</Text>
        {props.detail ? <Text style={styles.rowDetail}>{props.detail}</Text> : null}
      </View>
      {props.actionLabel && props.onAction ? (
        <Pressable onPress={props.onAction} accessibilityRole="button">
          <Text style={styles.link}>{props.actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ObservabilityScreen() {
  const gt = useGT();
  const milestoneCount = 4;
  const activeWorkflowCount = 2;
  const metricCount = 6;

  return (
    <>
      <AppBar title={gt("Observability")} />
      <ScreenScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>
          <T>Activity across your workflows, milestones, and model usage.</T>
        </Text>

        <Section title={<T>Workflows</T>}>
          <Row
            label={<T>Active workflows</T>}
            value={
              <T>
                <Var>{activeWorkflowCount}</Var> running
              </T>
            }
            detail={<T>Long-running tasks are tracked from start to completion.</T>}
            actionLabel={<T>View details</T>}
            onAction={() => undefined}
          />
          <Row
            label={<T>Milestones reached</T>}
            value={<Var>{milestoneCount}</Var>}
            detail={<T>Recent project checkpoints are listed here.</T>}
          />
        </Section>

        <Section title={<T>LLM metrics</T>}>
          <Row
            label={<T>Tracked metrics</T>}
            value={<Var>{metricCount}</Var>}
            detail={<T>Latency and token summaries stay attached to each run.</T>}
          />
          <Row
            label={<T>Last updated</T>}
            value={<T>Just now</T>}
            detail={<T>Metrics refresh as new agent activity arrives.</T>}
            actionLabel={<T>Refresh metrics</T>}
            onAction={() => undefined}
          />
        </Section>
      </ScreenScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  heading: { fontSize: 16, color: "#57606a" },
  section: { gap: 10 },
  sectionTitle: { fontSize: 16, color: "#1f2328", fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 10 },
  rowCopy: { flex: 1, gap: 3 },
  rowLabel: { fontSize: 16, color: "#1f2328", fontWeight: "500" },
  rowValue: { fontSize: 16, color: "#1f2328" },
  rowDetail: { fontSize: 16, color: "#57606a" },
  link: { fontSize: 16, color: "#0366d6" },
});
