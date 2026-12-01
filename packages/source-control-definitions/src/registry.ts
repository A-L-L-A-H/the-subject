import { makeSourceControlDefinitionRegistry } from "@thesubject/source-control-core/shared/definition";
import * as Forgejo from "@thesubject/source-control-forgejo/shared/definition";
import * as GitHub from "@thesubject/source-control-github/shared/definition";
import * as GitLab from "@thesubject/source-control-gitlab/shared/definition";

export const builtInSourceControlDefinitions = makeSourceControlDefinitionRegistry(
  [GitHub.definition, GitLab.definition, Forgejo.definition],
  {
    recognizeRemotesIn: [
      Forgejo.definition.kind,
      GitHub.definition.kind,
      GitLab.definition.kind,
    ],
  },
);
