import { signalProcessGroup } from "@thesubject/provider-core/server/processGroup";
import * as HostProcess from "@thesubject/shared/HostProcess";
import { toolOutputIndicatesFailure } from "@thesubject/shared/toolOutput";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import type { SubjectAgentToolDefinition, SubjectAgentToolExecutionContext } from "./types.ts";
import { resolveBoundedPath } from "./workspacePath.ts";

const MAX_RETAINED_RAW_BYTES = 512 * 1024;
const MAX_TOOL_RETURN_CHARS = 8_000;
const HEAD_LINES_TO_KEEP = 8;
const VERIFICATION_COMMAND_REGEX =
  /\b(test|vitest|jest|pytest|cargo\s+test|go\s+test|typecheck|tsc|tsgo|lint|oxlint|eslint|build|check)\b/i;

export function pruneShellOutputTail(rawOutput: string, exitCode: number): string {
  const normalized = rawOutput.replace(/\r\n/g, "\n").trimEnd();
  if (normalized.length <= MAX_TOOL_RETURN_CHARS) {
    return normalized.length === 0 ? `(exit code ${exitCode}, no output)` : normalized;
  }
  const lines = normalized.split("\n");
  const head = lines.slice(0, HEAD_LINES_TO_KEEP).join("\n");
  const tailBudget = Math.max(1_000, MAX_TOOL_RETURN_CHARS - head.length - 160);
  const tail = normalized.slice(-tailBudget);
  const omittedChars = normalized.length - head.length - tail.length;
  return `${head}\n\n... [${omittedChars} chars omitted; tail-only sufficiency-pruned] ...\n\n${tail}`;
}

function trySignalProcessGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    signalProcessGroup(pid, signal);
  } catch {
    // Process may have exited or tests may supply a synthetic PID.
  }
}

export const executeShellCommand = Effect.fn("SubjectAgent.executeShellCommand")(function* (input: {
  readonly command: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly ctx: SubjectAgentToolExecutionContext;
  readonly checkName?: string | undefined;
}): Effect.fn.Return<
  {
    readonly exitCode: number;
    readonly prunedOutput: string;
    readonly rawOutput: string;
    readonly timedOut: boolean;
  },
  never,
  ChildProcessSpawner.ChildProcessSpawner
> {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const platform = yield* HostProcess.Platform;
  const env = yield* HostProcess.Environment;

  const shellCommand = platform === "win32" ? "cmd.exe" : "/bin/sh";
  const shellArgs =
    platform === "win32" ? ["/d", "/s", "/c", input.command] : ["-c", input.command];

  const spawned = yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* spawner.spawn(
        ChildProcess.make(shellCommand, shellArgs, {
          cwd: input.cwd,
          env,
          ...(platform !== "win32" ? { detached: true } : {}),
        }),
      );

      let totalBytes = 0;
      const chunks: Array<string> = [];
      const decoder = new TextDecoder();

      const forwardStream = <E>(stream: Stream.Stream<Uint8Array, E>) =>
        Stream.runForEach(stream, (bytes) =>
          Effect.gen(function* () {
            const text = decoder.decode(bytes, { stream: true });
            if (text.length === 0) return;
            totalBytes += bytes.byteLength;
            if (totalBytes <= MAX_RETAINED_RAW_BYTES) {
              chunks.push(text);
            } else {
              chunks.push(text);
              while (
                chunks.length > 1 &&
                chunks.reduce((n, s) => n + s.length, 0) > MAX_RETAINED_RAW_BYTES
              ) {
                chunks.shift();
              }
            }
            // Stream raw output ONLY through command_output.delta, never via turn_item.updated.
            yield* input.ctx.emitEvent({
              type: "command_output.delta",
              driver: input.ctx.driver,
              threadId: input.ctx.threadId,
              itemId: input.ctx.itemId,
              chunk: text,
            });
          }),
        ).pipe(Effect.ignore);

      const terminated = yield* Deferred.make<void>();
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          const isDone = yield* Deferred.isDone(terminated);
          if (isDone) return;
          if (platform !== "win32") {
            trySignalProcessGroup(Number(child.pid), "SIGTERM");
          }
          yield* child.kill({ killSignal: "SIGKILL" }).pipe(Effect.ignore);
          if (platform !== "win32") {
            trySignalProcessGroup(Number(child.pid), "SIGKILL");
          }
        }),
      );

      const collectAndExit = Effect.all(
        [
          forwardStream(child.stdout),
          forwardStream(child.stderr),
          child.exitCode.pipe(Effect.map(Number)),
        ],
        { concurrency: "unbounded" },
      ).pipe(Effect.map(([, , exitCode]) => exitCode));

      const timed = yield* collectAndExit.pipe(
        Effect.timeoutOption(Duration.millis(input.timeoutMs)),
      );

      if (Option.isNone(timed)) {
        if (platform !== "win32") {
          trySignalProcessGroup(Number(child.pid), "SIGTERM");
        }
        yield* child.kill({ killSignal: "SIGKILL" }).pipe(Effect.ignore);
        if (platform !== "win32") {
          trySignalProcessGroup(Number(child.pid), "SIGKILL");
        }
        yield* Deferred.succeed(terminated, undefined);
        const raw = chunks.join("");
        return {
          exitCode: 124,
          rawOutput: raw,
          prunedOutput: `${pruneShellOutputTail(raw, 124)}\n[Command timed out after ${input.timeoutMs} ms]`,
          timedOut: true,
        };
      }

      yield* Deferred.succeed(terminated, undefined);
      const exitCode = timed.value;
      const raw = chunks.join("");
      return {
        exitCode,
        rawOutput: raw,
        prunedOutput: pruneShellOutputTail(raw, exitCode),
        timedOut: false,
      };
    }),
  ).pipe(
    Effect.catch((cause) =>
      Effect.succeed({
        exitCode: 1,
        rawOutput: String(cause),
        prunedOutput: `Failed to execute command: ${String(cause)}`,
        timedOut: false,
      }),
    ),
  );

  const checkName =
    input.checkName ??
    (VERIFICATION_COMMAND_REGEX.test(input.command) ? "shell_verification" : undefined);
  if (checkName !== undefined) {
    input.ctx.onCheckCompleted?.({
      checkName,
      command: input.command,
      exitCode: spawned.exitCode,
      rawOutput: spawned.rawOutput,
      passed: spawned.exitCode === 0 && !spawned.timedOut,
    });
  }

  return spawned;
});

export const runCommandTool: SubjectAgentToolDefinition = {
  category: "shell",
  definition: {
    name: "run_command",
    description:
      "Execute a shell command in the workspace. Streams live output directly to the command drawer and returns a sufficiency-pruned tail summary.",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string" },
        cwd: { type: "string", description: "Optional workspace-bounded subdirectory." },
        timeoutMs: { type: "integer", minimum: 1000, maximum: 1800000 },
      },
      required: ["command"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.runCommand")(function* (args, ctx) {
    const command = typeof args["command"] === "string" ? args["command"].trim() : "";
    if (command.length === 0) {
      return { output: "Missing required parameter: command", isError: true };
    }
    const rawCwd =
      typeof args["cwd"] === "string" && args["cwd"].trim().length > 0 ? args["cwd"] : ".";
    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath: rawCwd,
    });
    if (!bounded.ok) {
      return { output: bounded.reason, isError: true };
    }

    const timeoutMs =
      typeof args["timeoutMs"] === "number" && args["timeoutMs"] >= 1_000
        ? Math.min(1_800_000, Math.trunc(args["timeoutMs"]))
        : ctx.settings.shellTimeoutMs;

    const decision = yield* ctx.permissionGate.authorize({
      toolName: "run_command",
      category: "shell",
      requestKind: "command",
      title: `Run command`,
      prompt: `Allow shell command in ${bounded.resolvedPath}?\n\n$ ${command}`,
      approvalKey: `run_command:${bounded.resolvedPath}:${command}`,
      commandPreview: command,
    });
    if (!decision.allowed) {
      return {
        output: decision.reason,
        isError: true,
        itemOverride: {
          type: "command_execution",
          title: command.slice(0, 120),
          input: command,
          exitCode: 1,
          outputIndicatesFailure: true,
        },
      };
    }

    const result = yield* executeShellCommand({
      command,
      cwd: bounded.resolvedPath,
      timeoutMs,
      ctx,
    });

    const failed =
      result.exitCode !== 0 || result.timedOut || toolOutputIndicatesFailure(result.rawOutput);
    return {
      output: `Exit code: ${result.exitCode}\n${result.prunedOutput}`,
      isError: result.exitCode !== 0 || result.timedOut,
      itemOverride: {
        type: "command_execution",
        title: command.slice(0, 120),
        input: command,
        exitCode: result.exitCode,
        outputIndicatesFailure: failed,
      },
    };
  }),
};

export const shellTools: ReadonlyArray<SubjectAgentToolDefinition> = [runCommandTool];
