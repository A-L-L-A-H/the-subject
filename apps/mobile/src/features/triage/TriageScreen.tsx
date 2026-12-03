import { errorDisplayMessage } from "@thesubject/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@thesubject/client-runtime/state/runtime";
import type { EnvironmentId } from "@thesubject/contracts";
import { useAtomValue } from "@effect/atom-react";
import { type MessageResolver, T, msg, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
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

const TRIAGE_KINDS: ReadonlyArray<{
  readonly kind: TriageKind;
  readonly label: ReturnType<typeof msg>;
  readonly description: ReturnType<typeof msg>;
  readonly icon: string;
}> = [
  {
    kind: "review",
    label: msg("Code review"),
    description: msg("Ask an agent to review the selected work for issues."),
    icon: "doc.text.magnifyingglass",
  },
  {
    kind: "bug",
    label: msg("Bug"),
    description: msg("Ask an agent to investigate and fix the selected work."),
    icon: "ant",
  },
  {
    kind: "security",
    label: msg("Security"),
    description: msg("Ask an agent to check the selected work for security risks."),
    icon: "shield.checkered",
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

  const environmentId = selectedEnvironmentId ?? connectedEnvironments[0]?.environmentId ?? null;
  const prepared = usePrepareTriage(environmentId);
  const prepare = useAtomValue(prepared.canPrepareAtom);
  const canStart = useAtomValue(prepared.canStartAtom);

  const prepareTarget = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);
    const result = await prepared.prepare({ kind });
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
  };

  const startTriageState = useStartTriage(environmentId, target);
  const start = async () => {
    if (target === null) return;
    setErrorMessage(null);
    setNoticeMessage(null);
    const result = await startTriageState.start();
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
  };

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
                  label={environment.label}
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
              {TRIAGE_KINDS.map((entry) => (
                <Chip
                  key={entry.kind}
                  icon={entry.icon}
                  label={resolve(entry.label)}
                  description={resolve(entry.description)}
                  selected={kind === entry.kind}
                  disabled={prepared.isPreparing}
                  onPress={() => setKind(entry.kind)}
                />
              ))}
            </View>
          </View>

          <View className="gap-2">
            <Text textRole="heading" className="text-foreground">
              {gt("Prepare triage")}
            </Text>
            <Text className="text-sm text-foreground-muted">
              {gt("Prepares a target thread and workspace snapshot for triage.")}
            </Text>
            <ListActionRow
              icon="bot"
              label={
                prepared.isPreparing
                  ? gt("Preparing triage…")
                  : gt("Prepare {kind} triage", {
                      kind: resolve(
                        TRIAGE_KINDS.find((entry) => entry.kind === kind)?.label ??
                          msg("review"),
                      ),
                    })
              }
              description={gt("Environment: {environment}", {
                environment:
                  connectedEnvironments.find((environment) => environment.environmentId === environmentId)?.label ??
                  gt("unknown"),
              })}
              disabled={!prepare || prepared.isPreparing}
              loading={prepared.isPreparing}
              onPress={() => void prepareTarget()}
            />
            {!prepare ? (
              <Text className="text-sm text-foreground-muted">
                {gt("The selected environment cannot prepare triage right now.")}
              </Text>
            ) : null}
          </View>

          <View className="gap-2">
            <Text textRole="heading" className="text-foreground">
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
                  icon="play"
                  label={startTriageState.isStarting ? gt("Starting triage…") : gt("Start triage")}
                  description={gt("Launch an agent thread for the prepared target.")}
                  disabled={!canStart || startTriageState.isStarting || prepared.isPreparing}
                  loading={startTriageState.isStarting}
                  onPress={() => void start()}
                />
                {!canStart ? (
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
