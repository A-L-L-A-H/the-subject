import type {
  EnvironmentId,
  LlmRouterGetMetricsResult,
  LlmRouterListLogsResult,
  LlmRouterRequestLogStatus,
} from "@thesubject/contracts";
import { useState } from "react";
import { T, useGT, useMessages } from "gt-react";

import { useEnvironmentQuery } from "~/state/query";
import { llmRouterEnvironment } from "~/state/llmRouter";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { RefreshIcon } from "../../ui/refresh-icon";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../ui/table";
import { SettingsRow, SettingsSection } from "../settingsLayout";
import {
  computeCacheHitRate,
  computeP50LatencyMs,
  formatUsd,
  paginateItems,
} from "../LlmRouterSettings.logic";

type LogFilterStatus = "all" | LlmRouterRequestLogStatus;
const LOG_PAGE_SIZE = 10;

function statusVariant(status: LlmRouterRequestLogStatus) {
  switch (status) {
    case "success":
      return "success";
    case "cached":
      return "info";
    case "blocked":
      return "warning";
    case "error":
      return "error";
  }
}

export function LlmRouterObservabilitySection({
  environmentId,
  metrics,
  canRead,
  onRefreshMetrics,
  settingProps,
}: {
  readonly environmentId: EnvironmentId;
  readonly metrics: LlmRouterGetMetricsResult | null;
  readonly canRead: boolean;
  readonly onRefreshMetrics: () => void;
  readonly settingProps: { readonly id: string; readonly title: string };
}) {
  const gt = useGT();
  const m = useMessages();
  const [statusFilter, setStatusFilter] = useState<LogFilterStatus>("all");
  const [pageIndex, setPageIndex] = useState(0);

  const logsQuery = useEnvironmentQuery<LlmRouterListLogsResult, unknown>(
    canRead
      ? llmRouterEnvironment.logs({
          environmentId,
          input: {
            limit: 200,
            ...(statusFilter === "all" ? {} : { status: statusFilter }),
          },
        })
      : null,
    m,
  );

  const allLogs = logsQuery.data?.logs ?? [];
  const paged = paginateItems(allLogs, pageIndex, LOG_PAGE_SIZE);
  const summary = metrics?.summary ?? null;
  const p50Ms = computeP50LatencyMs(allLogs);
  const cacheHitPct = summary ? computeCacheHitRate(summary) : 0;

  return (
    <SettingsSection
      {...settingProps}
      headerAction={
        <Button
          size="xs"
          variant="outline"
          disabled={!canRead || logsQuery.isPending}
          onClick={() => {
            onRefreshMetrics();
            logsQuery.refresh();
          }}
        >
          <RefreshIcon className="size-3" />
          <T>Refresh</T>
        </Button>
      }
    >
      <SettingsRow
        title={gt("Gateway metrics (24h)")}
        description={
          summary
            ? gt(
                "{total} requests ({ok} ok, {cached} cached, {failed} failed, {blocked} blocked)",
                {
                  total: summary.totalRequests,
                  ok: summary.successfulRequests,
                  cached: summary.cachedRequests,
                  failed: summary.failedRequests,
                  blocked: summary.blockedRequests,
                },
              )
            : gt("No metrics recorded yet.")
        }
      >
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-border/60 bg-background/60 p-2.5">
            <div className="text-xs text-muted-foreground">
              <T>Latency (P50 / P95)</T>
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
              {p50Ms !== null
                ? `${Math.round(p50Ms)}ms`
                : summary
                  ? `${Math.round(summary.averageLatencyMs)}ms`
                  : "-"}
              {" / "}
              {summary ? `${Math.round(summary.p95LatencyMs)}ms` : "-"}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-background/60 p-2.5">
            <div className="text-xs text-muted-foreground">
              <T>Cache hit rate</T>
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
              {cacheHitPct.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-background/60 p-2.5">
            <div className="text-xs text-muted-foreground">
              <T>Tokens saved</T>
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
              {summary ? summary.totalTokensSavedByCompression.toLocaleString() : "0"}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-background/60 p-2.5">
            <div className="text-xs text-muted-foreground">
              <T>Estimated spend</T>
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
              {summary ? formatUsd(summary.totalEstimatedCostUsd) : "$0.00"}
            </div>
          </div>
        </div>
      </SettingsRow>
      <SettingsRow
        title={gt("Metadata-only request log")}
        description={gt(
          "Records models, latencies, token counts, and guardrail flags. Prompts and responses are never stored.",
        )}
        control={
          <div className="w-40">
            <Select
              value={statusFilter}
              onValueChange={(value) => {
                if (value) {
                  setStatusFilter(value as LogFilterStatus);
                  setPageIndex(0);
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt("Filter request logs by status")}>
                <SelectValue>
                  {statusFilter === "all" ? gt("All statuses") : statusFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="all">{gt("All statuses")}</SelectItem>
                <SelectItem value="success">{gt("Success")}</SelectItem>
                <SelectItem value="cached">{gt("Cached")}</SelectItem>
                <SelectItem value="blocked">{gt("Blocked")}</SelectItem>
                <SelectItem value="error">{gt("Error")}</SelectItem>
              </SelectPopup>
            </Select>
          </div>
        }
      >
        <div className="mt-2 space-y-2">
          {paged.items.length === 0 ? (
            <p className="py-3 text-xs text-muted-foreground">
              <T>No matching router requests recorded yet.</T>
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{gt("Time")}</TableHead>
                  <TableHead>{gt("Model")}</TableHead>
                  <TableHead>{gt("Status")}</TableHead>
                  <TableHead>{gt("Latency")}</TableHead>
                  <TableHead>{gt("Tokens (in/out/saved)")}</TableHead>
                  <TableHead>{gt("Cost")}</TableHead>
                  <TableHead>{gt("Flags")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.items.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>
                      <span className="font-mono text-muted-foreground">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono">
                        <span>{entry.requestModel}</span>
                        {entry.resolvedModel && entry.resolvedModel !== entry.requestModel ? (
                          <span className="text-muted-foreground"> → {entry.resolvedModel}</span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge size="sm" variant={statusVariant(entry.status)}>
                        {entry.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono tabular-nums">
                        {Math.round(entry.latencyMs)}ms
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono tabular-nums">
                        {entry.inputTokens}/{entry.outputTokens}/{entry.tokensSavedByCompression}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono tabular-nums">
                        {formatUsd(entry.estimatedCostUsd)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {entry.cacheHit ? (
                          <Badge size="sm" variant="info">
                            {gt("cache")}
                          </Badge>
                        ) : null}
                        {entry.secretsRedactedCount > 0 ? (
                          <Badge size="sm" variant="warning">
                            {gt("{count} redacted", { count: entry.secretsRedactedCount })}
                          </Badge>
                        ) : null}
                        {entry.promptInjectionFlagged ? (
                          <Badge size="sm" variant="error">
                            {gt("injection")}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {gt("Page {page} of {totalPages} ({totalItems} total)", {
                page: paged.page + 1,
                totalPages: paged.totalPages,
                totalItems: paged.totalItems,
              })}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant="outline"
                disabled={paged.page <= 0}
                onClick={() => setPageIndex(Math.max(0, paged.page - 1))}
              >
                <T>Previous</T>
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={paged.page >= paged.totalPages - 1}
                onClick={() => setPageIndex(Math.min(paged.totalPages - 1, paged.page + 1))}
              >
                <T>Next</T>
              </Button>
            </div>
          </div>
        </div>
      </SettingsRow>
    </SettingsSection>
  );
}
