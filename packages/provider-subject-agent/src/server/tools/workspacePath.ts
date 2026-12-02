import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HostProcess from "@thesubject/shared/HostProcess";

export type WorkspacePathResolution =
  | { readonly ok: true; readonly resolvedPath: string; readonly rootPath: string }
  | { readonly ok: false; readonly reason: string };

const resolveCanonicalRoot = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const normalized = path.resolve(root);
  return yield* fs.realPath(normalized).pipe(Effect.orElseSucceed(() => normalized));
});

const resolveCanonicalTarget = Effect.fnUntraced(function* (candidate: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const normalized = path.resolve(candidate);
  const direct = yield* fs.realPath(normalized).pipe(Effect.option);
  if (direct._tag === "Some") return direct.value;

  const missingSegments: Array<string> = [];
  let cursor = normalized;
  while (true) {
    const parent = path.dirname(cursor);
    missingSegments.unshift(path.basename(cursor));
    if (parent === cursor) {
      return normalized;
    }
    const parentReal = yield* fs.realPath(parent).pipe(Effect.option);
    if (parentReal._tag === "Some") {
      return path.join(parentReal.value, ...missingSegments);
    }
    cursor = parent;
  }
});

const isInsideRoot = (
  path: Path.Path,
  platform: NodeJS.Platform,
  target: string,
  root: string,
): boolean => {
  const normalizedTarget = platform === "win32" ? target.toLowerCase() : target;
  const normalizedRoot = platform === "win32" ? root.toLowerCase() : root;
  const relative = path.relative(normalizedRoot, normalizedTarget);
  if (relative === "") return true;
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || relative.startsWith("../")) {
    return false;
  }
  return !path.isAbsolute(relative);
};

export const resolveBoundedPath = Effect.fn("resolveBoundedPath")(function* (input: {
  readonly cwd: string;
  readonly extraRoots: ReadonlyArray<string>;
  readonly rawPath: string;
  readonly attachmentsDir?: string | undefined;
}): Effect.fn.Return<WorkspacePathResolution, never, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const trimmed = input.rawPath.trim();
  if (trimmed.length === 0 || trimmed.includes("\0")) {
    return { ok: false, reason: "Path must be a non-empty string without null bytes." };
  }

  const candidate = path.isAbsolute(trimmed) ? trimmed : path.resolve(input.cwd, trimmed);
  const canonicalTarget = yield* resolveCanonicalTarget(candidate);
  const candidateRoots = [
    input.cwd,
    ...input.extraRoots,
    ...(input.attachmentsDir === undefined ? [] : [input.attachmentsDir]),
  ];

  for (const root of candidateRoots) {
    const canonicalRoot = yield* resolveCanonicalRoot(root);
    if (isInsideRoot(path, platform, canonicalTarget, canonicalRoot)) {
      return { ok: true, resolvedPath: canonicalTarget, rootPath: canonicalRoot };
    }
  }

  return {
    ok: false,
    reason: `Path "${input.rawPath}" escapes workspace boundaries (${input.cwd}).`,
  };
});
