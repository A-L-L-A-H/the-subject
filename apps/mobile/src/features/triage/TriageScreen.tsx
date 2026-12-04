import { errorDisplayMessage } from "@thesubject/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@thesubject/client-runtime/state/runtime";
import type { EnvironmentId } from "@thesubject/contracts";
import { T, msg, useGT, useMessages } from "gt-react-native";
import { useState, useCallback } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Chip } from "../../components/ui/Chip";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useRemoteConnectionStatus } from "../../state/use-remote-environment-registry";
import { usePrepareTriage } from "./usePrepareTriage";
import { useStartTriage } from "./useStartTriage";
import { triageTarget, type TriageKind, type TriageTarget } from "./triageTarget";

type TargetInput = TriageTarget | null;

type TriageKindEntry = {
  readonly kind: TriageKind;
  readonly label: ReturnType<typeof msg>;
  readonly description: ReturnType<typeof msg>;
  readonly icon: {
    ios: "doc.text.magnifyingglass" | "ant" | "shield.checkered";
    android: "magnifyingglass" | "psychology" | "construction";
  };
};

const TRIAGE_KINDS: ReadonlyArray<TriageKindEntry> = [
  {
    kind: "review",
    label: msg("Code review"),
    description: msg("Ask an agent to review the selected work for issues."),
    icon: { ios: "doc.text.magnifyingglass", android: "magnifyingglass" },
  },
  {
    kind: "bug",
    label: msg("Bug"),
    description: msg("Ask an agent to investigate and fix the selected work."),
    icon: { ios: "ant", android: "psychology" },
  },
  {
    kind: "security",
    label: msg("Security"),
    description: msg("Ask an agent to check the selected work for security risks."),
    icon: { ios: "shield.checkered", android: "construction" },
  },
];

export function TriageScreen() {
  const gt = useGT();
  const resolve = useMessages();
  const { connectedEnvironments } = useRemoteConnectionStatus();
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(null);
  const [kind, setKind] = useState<TriageKind>("review");
  const [target, setTarget] = useState<TargetInput>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  const environmentId = selectedEnvironmentId ?? connectedEnvironments[0]?.environmentId ?? null;
  const prepareTriage = usePrepareTriage();
  const startTriage = useStartTriage();

  const prepareTarget = useCallback(async () => {
    if (!environmentId || isPreparing) return;
    setErrorMessage(null);
    setNoticeMessage(null);
    setIsPreparing(true);
    try {
      const result = await prepareTriage(environmentId);
      if (result._tag === "Success") {
        const next = triageTarget(result.value);
        if (next === null) {
          setErrorMessage(gt("The prepared triage target was not recognized."));
          return;
        }
        setTarget(next);
        setNoticeMessage(gt("Triage target prepared."));
      } else if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setErrorMessage(
          failure instanceof Error
            ? (errorDisplayMessage(failure, resolve) ?? failure.message)
            : gt("Could not prepare triage."),
        );
      }
    } catch (_) {
      // Ignore errors, they're handled via result pattern
    } finally {
      setIsPreparing(false);
    }
  }, [environmentId, prepareTriage, gt, resolve, isPreparing]);

  const start = useCallback(async () => {
    if (!environmentId || !target || isStarting || isPreparing) return;
    setErrorMessage(null);
    setNoticeMessage(null);
    setIsStarting(true);
    try {
      const result = await startTriage(environmentId);
      if (result._tag === "Success") {
        setNoticeMessage(gt("Started triage in a new thread."));
        setTarget(null);
      } else if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setErrorMessage(
          failure instanceof Error
            ? (errorDisplayMessage(failure, resolve) ?? failure.message)
            : gt("Could not start triage."),
        );
      }
    } catch (_) {
      // Ignore errors, they're handled via result pattern
    } finally {
      setIsStarting(false);
    }
  }, [environmentId, target, startTriage, gt, resolve, isPreparing, isStarting]);

  return (
    <ScreenScrollView
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      className="flex-1"
      contentContainerClassName="gap-6 p-5"
    >
      <View className="gap-1">
        <Text className="text-2xl font-semibold text-foreground">{gt("Triage")}</Text>
        <Text className="text-sm text-foreground-muted">
          <T>Prepare an agent workspace, then launch an agent to investigate the selected work.</T>
        </Text>
      </View>

      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      {noticeMessage ? (
        <Notice
          icon="checkmark.circle"
          message={noticeMessage}
          onDismiss={() => setNoticeMessage(null)}
        />
      ) : null}

      {connectedEnvironments.length === 0 ? (
        <EmptyState
          title={gt("No connected environments")}
          detail={gt("Connect an environment before preparing or starting triage.")}
        />
      ) : (
        <View className="gap-6">
          <View className="gap-2">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Environment")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {connectedEnvironments.map((environment) => (
                <Chip
                  key={environment.environmentId}
                  label={environment.environmentLabel}
                  selected={environmentId === environment.environmentId}
                  onPress={() => {
                    setSelectedEnvironmentId(environment.environmentId);
                    setTarget(null);
                  }}
                />
              ))}
            </View>
          </View>

          <View className="gap-2">
            <Text textRole="footnote" className="text-foreground-muted">
              {gt("Triage kind")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {TRIAGE_KINDS.map((entry) => {
                const label = resolve(entry.label as string);
                const labelStr = Array.isArray(label) ? label[0] : label;
                return (
                  <Chip
                    key={entry.kind}
                    icon={entry.icon as import("../../components/ui/AppSymbol").AppSymbolName}
                    label={labelStr}
                    selected={kind === entry.kind}
                    disabled={isPreparing}
                    onPress={() => setKind(entry.kind)}
                  />
                );
              })}
            </View>
          </View>

          <View className="gap-2">
            <Text textRole="headline" className="text-foreground">
              {gt("Prepare triage")}
            </Text>
            <Text className="text-sm text-foreground-muted">
              {gt("Prepares a target thread and workspace snapshot for triage.")}
            </Text>
            <ListActionRow
              icon={{ ios: "cpu", android: "build" }}
              label={
                isPreparing
                  ? gt("Preparing triage…")
                  : gt("Prepare {kind} triage", {
                      kind: (() => {
                        const label =
                          TRIAGE_KINDS.find((entry) => entry.kind === kind)?.label ?? msg("review");
                        const resolved = resolve(label as string);
                        return Array.isArray(resolved) ? resolved[0] : resolved;
                      })(),
                    })
              }
              disabled={environmentId === null || isPreparing}
              loading={isPreparing}
              onPress={() => void prepareTarget()}
            />
            {environmentId === null ? (
              <Text className="text-sm text-foreground-muted">
                {gt("The selected environment cannot prepare triage right now.")}
              </Text>
            ) : null}
          </View>

          <View className="gap-2">
            <Text textRole="headline" className="text-foreground">
              {gt("Start triage")}
            </Text>
            {target === null ? (
              <EmptyState
                title={gt("No target prepared")}
                detail={gt("Prepare a triage target before starting an agent.")}
              />
            ) : (
              <View className="gap-2">
                <Text className="text-sm text-foreground">
                  {gt("Target: {title}", { title: target.title })}
                </Text>
                <Text className="text-sm text-foreground-muted">{target.detail}</Text>
                <ListActionRow
                  icon={{ ios: "play.fill", android: "play_arrow" }}
                  label={isStarting ? gt("Starting triage…") : gt("Start triage")}
                  disabled={environmentId === null || isStarting || isPreparing}
                  loading={isStarting}
                  onPress={() => void start()}
                />
                {environmentId === null ? (
                  <Text className="text-sm text-foreground-muted">
                    {gt("This environment cannot start triage right now.")}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
        </View>
      )}
    </ScreenScrollView>
  );
}
