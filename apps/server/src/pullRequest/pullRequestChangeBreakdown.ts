import type { PullRequestChangeBreakdown } from "@thesubject/contracts";
import { summarizeChangedFiles } from "@thesubject/shared/changedFileKind";
import type { ProviderFileStats } from "@thesubject/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
