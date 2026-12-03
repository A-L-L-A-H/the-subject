import {
  SUBJECT_PROJECT_FILE_NAME,
  type EnvironmentId,
  type ProjectReadFileResult,
  type SubjectProjectFile,
} from "@thesubject/contracts";
import { parseSubjectProjectFile } from "@thesubject/shared/subjectProjectFile";
import { executeAtomQuery } from "@thesubject/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

function toSubjectProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  result: ProjectReadFileResult | null,
): SubjectProjectFile | null {
  const data = resolveProjectFileQueryData(
    environmentId,
    workspaceRoot,
    SUBJECT_PROJECT_FILE_NAME,
    result,
  );
  if (data === null || data.exists === false || data.truncated) return null;
  return parseSubjectProjectFile(data.contents);
}

export async function readSubjectProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  signal?: AbortSignal,
): Promise<SubjectProjectFile | null> {
  const result = await executeAtomQuery(
    appAtomRegistry,
    getProjectFileQueryAtom(environmentId, workspaceRoot, SUBJECT_PROJECT_FILE_NAME),
    { reportDefect: false, reportFailure: false, signal },
  );
  return toSubjectProjectFile(
    environmentId,
    workspaceRoot,
    result._tag === "Success" ? result.value : null,
  );
}

/** The project's subject.json from an earlier read, or `undefined` when none has loaded yet. */
export function peekSubjectProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): SubjectProjectFile | null | undefined {
  const result = appAtomRegistry.get(
    getProjectFileQueryAtom(environmentId, workspaceRoot, SUBJECT_PROJECT_FILE_NAME),
  );
  return AsyncResult.isSuccess(result)
    ? toSubjectProjectFile(environmentId, workspaceRoot, result.value)
    : undefined;
}
