import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { SUBJECT_PROJECT_FILE_NAME, type SubjectProjectFile } from "@thesubject/contracts";
import { SubjectProjectFileFromJson } from "@thesubject/shared/subjectProjectFile";

const decodeSubjectProjectFileJson = Schema.decodeEffect(SubjectProjectFileFromJson);

export class SubjectProjectFileLoadError extends Schema.TaggedError<SubjectProjectFileLoadError>()(
  "SubjectProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} project file at ${this.filePath}.`;
  }
}

export class SubjectProjectFileLoader extends Context.Service<
  SubjectProjectFileLoader,
  {
    /** Never fails; missing/unreadable/invalid files return none, with warnings for invalid files. */
    readonly load: (workspaceRoot: string) => Effect.Effect<Option.Option<SubjectProjectFile>>;
  }
>()("thesubject/project/SubjectProjectFileLoader") {}

const logSubjectProjectFileLoadError = (error: SubjectProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: SubjectProjectFileLoader["Service"]["load"] = Effect.fn(
    "SubjectProjectFileLoader.load",
  )(function* (workspaceRoot) {
    const filePath = path.join(workspaceRoot, SUBJECT_PROJECT_FILE_NAME);
    const raw = yield* fileSystem.readFileString(filePath).pipe(
      Effect.asSome,
      Effect.catchTags({
        PlatformError: (error) =>
          error.reason._tag === "NotFound"
            ? Effect.succeed(Option.none<string>())
            : logSubjectProjectFileLoadError(
                new SubjectProjectFileLoadError({
                  operation: "read",
                  workspaceRoot,
                  filePath,
                  cause: error,
                }),
              ).pipe(Effect.as(Option.none<string>())),
      }),
    );
    if (Option.isNone(raw)) {
      return Option.none<SubjectProjectFile>();
    }
    return yield* decodeSubjectProjectFileJson(raw.value).pipe(
      Effect.asSome,
      Effect.catchTags({
        SchemaError: (error) =>
          logSubjectProjectFileLoadError(
            new SubjectProjectFileLoadError({
              operation: "decode",
              workspaceRoot,
              filePath,
              cause: error,
            }),
          ).pipe(Effect.as(Option.none<SubjectProjectFile>())),
      }),
    );
  });

  return SubjectProjectFileLoader.of({ load });
});

export const layer = Layer.effect(SubjectProjectFileLoader, make);
