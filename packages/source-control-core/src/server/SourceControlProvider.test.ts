import { assert, it } from "@effect/vitest";

import {
  repositoryPathFromRemoteUrl,
  transportSafeSourceControlErrorValue,
} from "./SourceControlProvider.ts";

it("removes URL credentials, query parameters, and fragments from error transport values", () => {
  assert.strictEqual(
    transportSafeSourceControlErrorValue(
      "https://user:secret@example.test/org/repo/pull/42?token=secret#discussion",
    ),
    "https://example.test/org/repo/pull/42",
  );
});

it.each([
  ["git@github.com:T3Tools/subjectcode.git", "T3Tools/subjectcode"],
  ["git@github.com:/T3Tools/subjectcode.git", "T3Tools/subjectcode"],
  ["github.com:T3Tools/subjectcode.git", "T3Tools/subjectcode"],
  ["github.com:/T3Tools/subjectcode.git", "T3Tools/subjectcode"],
  ["gitlab.com:T3Tools/platform/subjectcode", "T3Tools/platform/subjectcode"],
  ["hg::user@host:Owner/Repo.git", null],
  ["https://github.com/T3Tools/subjectcode.git", "T3Tools/subjectcode"],
  ["https://github.com/T3Tools/subjectcode.git?view=compact", "T3Tools/subjectcode"],
  ["https://github.com/T3Tools/subjectcode.git#section", "T3Tools/subjectcode"],
  ["C:/repos/subjectcode", null],
  ["file:///tmp/T3Tools/subjectcode.git", null],
])("reads the repository path of %s", (remoteUrl, expected) => {
  assert.strictEqual(repositoryPathFromRemoteUrl(remoteUrl), expected);
});
