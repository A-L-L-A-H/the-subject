import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { SubjectProjectFile } from "@thesubject/contracts";

import { fromLenientJson } from "./schemaJson.ts";

export const SubjectProjectFileFromJson = fromLenientJson(SubjectProjectFile);

const decodeSubjectProjectFile = Schema.decodeExit(SubjectProjectFileFromJson);

export function parseSubjectProjectFile(contents: string): SubjectProjectFile | null {
  const decoded = decodeSubjectProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}
