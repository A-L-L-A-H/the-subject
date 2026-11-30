import {
  threadRuntimeCanArchive,
  type ThreadRuntimeSummary,
} from "@thesubject/client-runtime/state/models";

export function threadCanArchive(runtime: ThreadRuntimeSummary | null | undefined): boolean {
  return threadRuntimeCanArchive(runtime);
}
