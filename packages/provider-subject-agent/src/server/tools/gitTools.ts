import { collectStreamAsString } from "@thesubject/provider-core/server/snapshotProbe";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import type { SubjectAgentToolDefinition } from "./types.ts";
import { resolveBoundedPath } from "./workspacePath.ts";

const GIT_TIMEOUT_MS = 15_000;
const MAX_GIT_OUTPUT_BYTES = 128 * 1024;

const runGit = Effect.fn("SubjectAgent.tool.runGit")(function* (
  cwd: string,
  args: ReadonlyArray<string>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(ChildProcess.make("git", args, { cwd }));
      const result = yield* Effect.all(
        [
          collectStreamAsString(child.stdout, { maxBytes: MAX_GIT_OUTPUT_BYTES }),
          collectStreamAsString(child.stderr, { maxBytes: MAX_GIT_OUTPUT_BYTES }),
          child.exitCode.pipe(Effect.map(Number)),
        ],
        { concurrency: "unbounded" },
      ).pipe(Effect.timeoutOption(Duration.millis(GIT_TIMEOUT_MS)));

      if (Option.isNone(result)) {
        yield* child.kill({ killSignal: "SIGKILL" }).pipe(Effect.ignore);
        return { ok: false as const, error: `git ${args[0] ?? ""} timed out.` };
      }
      const [stdout, stderr, code] = result.value;
      if (code !== 0) {
        return {
          ok: false as const,
          error: stderr.trim() || stdout.trim() || `git exited with code ${code}`,
        };
      }
      return { ok: true as const, output: stdout };
    }),
  ).pipe(Effect.catch((cause) => Effect.succeed({ ok: false as const, error: String(cause) })));
});

export const gitStatusTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "git_status",
    description: "Inspect repository branch and working tree status.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Optional repository path inside workspace." },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.gitStatus")(function* (args, ctx) {
    const rawPath =
      typeof args["path"] === "string" && args["path"].trim().length > 0 ? args["path"] : ".";
    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath,
    });
    if (!bounded.ok) return { output: bounded.reason, isError: true };
    const res = yield* runGit(bounded.resolvedPath, ["status", "--porcelain=v1", "--branch"]);
    return res.ok
      ? { output: res.output.trim() || "(clean working tree)" }
      : { output: res.error, isError: true };
  }),
};

export const gitDiffTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "git_diff",
    description: "Inspect git diff for unstaged, staged, or path-filtered changes.",
    inputSchema: {
      type: "object",
      properties: {
        staged: { type: "boolean" },
        path: { type: "string" },
        baseRef: { type: "string" },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.gitDiff")(function* (args, ctx) {
    const gitArgs: Array<string> = ["diff"];
    if (args["staged"] === true) gitArgs.push("--cached");
    if (typeof args["baseRef"] === "string" && args["baseRef"].trim().length > 0) {
      gitArgs.push(args["baseRef"].trim());
    }
    if (typeof args["path"] === "string" && args["path"].trim().length > 0) {
      const bounded = yield* resolveBoundedPath({
        cwd: ctx.cwd,
        extraRoots: ctx.extraRoots,
        rawPath: args["path"],
      });
      if (!bounded.ok) return { output: bounded.reason, isError: true };
      gitArgs.push("--", bounded.resolvedPath);
    }
    const res = yield* runGit(ctx.cwd, gitArgs);
    return res.ok
      ? { output: res.output.trim() || "(no diff)" }
      : { output: res.error, isError: true };
  }),
};

export const gitLogTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "git_log",
    description: "Inspect recent git commit history.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 100 },
        path: { type: "string" },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.gitLog")(function* (args, ctx) {
    const limit =
      typeof args["limit"] === "number" && args["limit"] >= 1
        ? Math.min(100, Math.trunc(args["limit"]))
        : 20;
    const gitArgs: Array<string> = ["log", "-n", String(limit), "--oneline", "--decorate"];
    if (typeof args["path"] === "string" && args["path"].trim().length > 0) {
      const bounded = yield* resolveBoundedPath({
        cwd: ctx.cwd,
        extraRoots: ctx.extraRoots,
        rawPath: args["path"],
      });
      if (!bounded.ok) return { output: bounded.reason, isError: true };
      gitArgs.push("--", bounded.resolvedPath);
    }
    const res = yield* runGit(ctx.cwd, gitArgs);
    return res.ok
      ? { output: res.output.trim() || "(no commits)" }
      : { output: res.error, isError: true };
  }),
};

export const gitTools: ReadonlyArray<SubjectAgentToolDefinition> = [
  gitStatusTool,
  gitDiffTool,
  gitLogTool,
];
