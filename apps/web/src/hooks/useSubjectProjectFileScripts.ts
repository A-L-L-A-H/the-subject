import {
  SUBJECT_PROJECT_FILE_NAME,
  type EnvironmentId,
  type SubjectProjectFile,
  type SubjectProjectFileScript,
} from "@thesubject/contracts";
import { parseSubjectProjectFile } from "@thesubject/shared/subjectProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<SubjectProjectFileScript> = [];

export interface SubjectProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: SubjectProjectFile | null;
  scripts: ReadonlyArray<SubjectProjectFileScript>;
  refresh: () => void;
}

export function useSubjectProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): SubjectProjectFileState {
  const query = useProjectFileQuery(
    environmentId,
    cwd ?? "",
    SUBJECT_PROJECT_FILE_NAME,
    cwd !== null,
  );
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  const refresh = query.refresh;
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
      refresh,
    } as const;
  }
  const file = parseSubjectProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS, refresh } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS, refresh } as const;
}
