import { ChatAttachmentId, type ChatAttachment } from "@thesubject/contracts";
import {
  applyHashlineEdits,
  formatHashlines,
  validateEditPreflight,
  type HashlineEditOp,
} from "@thesubject/llm-router/agent/hashline";
import * as ProviderHost from "@thesubject/provider-core/server/ProviderHost";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { SubjectAgentToolDefinition, SubjectAgentToolExecutionContext } from "./types.ts";
import { resolveBoundedPath } from "./workspacePath.ts";

const DEFAULT_MAX_READ_LINES = 400;
const MAX_READ_BYTES = 256 * 1024;
const MAX_DIFF_PREVIEW_LINES = 120;

const IGNORED_DIRS = new Set([".git", "node_modules", ".subject", ".thesubject", "dist"]);

function detectPreflightLanguage(filePath: string): "json" | "ts" | "tsx" | "js" | "jsx" | "text" {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".tsx")) return "tsx";
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) return "ts";
  if (lower.endsWith(".jsx")) return "jsx";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return "js";
  return "text";
}

export function buildLineDiffPreview(
  filePath: string,
  before: string,
  after: string,
): { readonly diffStr: string; readonly additions: number; readonly deletions: number } {
  const oldLines = before.replace(/\r\n/g, "\n").split("\n");
  const newLines = after.replace(/\r\n/g, "\n").split("\n");
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);
  const header = `--- a/${filePath}\n+++ b/${filePath}\n@@ -${prefix + 1},${removed.length} +${prefix + 1},${added.length} @@`;
  const bodyLines = [...removed.map((line) => `-${line}`), ...added.map((line) => `+${line}`)];
  const capped =
    bodyLines.length > MAX_DIFF_PREVIEW_LINES
      ? [
          ...bodyLines.slice(0, MAX_DIFF_PREVIEW_LINES),
          `... (${bodyLines.length - MAX_DIFF_PREVIEW_LINES} more diff lines omitted)`,
        ]
      : bodyLines;
  return {
    diffStr: `${header}\n${capped.join("\n")}`,
    additions: added.length,
    deletions: removed.length,
  };
}

function parseEditOps(args: Record<string, unknown>): ReadonlyArray<HashlineEditOp> | string {
  if (Array.isArray(args["ops"])) {
    const ops: Array<HashlineEditOp> = [];
    for (const rawOp of args["ops"]) {
      if (typeof rawOp !== "object" || rawOp === null) {
        return "Each entry in ops must be an object.";
      }
      const op = rawOp as Record<string, unknown>;
      const kind = op["kind"];
      if (
        kind === "replace_range" &&
        typeof op["startRef"] === "string" &&
        typeof op["replacement"] === "string"
      ) {
        ops.push({
          kind: "replace_range",
          startRef: op["startRef"],
          ...(typeof op["endRef"] === "string" ? { endRef: op["endRef"] } : {}),
          replacement: op["replacement"],
        });
      } else if (
        kind === "insert_after" &&
        typeof op["anchorRef"] === "string" &&
        typeof op["content"] === "string"
      ) {
        ops.push({ kind: "insert_after", anchorRef: op["anchorRef"], content: op["content"] });
      } else if (kind === "delete_range" && typeof op["startRef"] === "string") {
        ops.push({
          kind: "delete_range",
          startRef: op["startRef"],
          ...(typeof op["endRef"] === "string" ? { endRef: op["endRef"] } : {}),
        });
      } else if (
        kind === "search_replace" &&
        typeof op["search"] === "string" &&
        typeof op["replace"] === "string"
      ) {
        ops.push({
          kind: "search_replace",
          search: op["search"],
          replace: op["replace"],
          ...(typeof op["allowMultiple"] === "boolean"
            ? { allowMultiple: op["allowMultiple"] }
            : {}),
        });
      } else {
        return "Invalid op entry in ops array.";
      }
    }
    return ops;
  }

  if (typeof args["startRef"] === "string" && typeof args["replacement"] === "string") {
    return [
      {
        kind: "replace_range",
        startRef: args["startRef"],
        ...(typeof args["endRef"] === "string" ? { endRef: args["endRef"] } : {}),
        replacement: args["replacement"],
      },
    ];
  }

  if (typeof args["anchorRef"] === "string" && typeof args["content"] === "string") {
    return [{ kind: "insert_after", anchorRef: args["anchorRef"], content: args["content"] }];
  }

  const search = typeof args["oldText"] === "string" ? args["oldText"] : args["search"];
  const replace = typeof args["newText"] === "string" ? args["newText"] : args["replace"];
  if (typeof search === "string" && typeof replace === "string") {
    return [
      {
        kind: "search_replace",
        search,
        replace,
        ...(typeof args["allowMultiple"] === "boolean"
          ? { allowMultiple: args["allowMultiple"] }
          : {}),
      },
    ];
  }

  return "Provide hashline anchors (startRef/replacement or anchorRef/content or ops) or exact oldText/newText.";
}

function relativeDisplayPath(path: Path.Path, cwd: string, resolvedPath: string): string {
  const rel = path.relative(cwd, resolvedPath);
  return rel.length > 0 && !rel.startsWith("..") ? rel.replaceAll("\\", "/") : resolvedPath;
}

function makeAttachmentStub(id: string): ChatAttachment {
  return {
    type: "file",
    id: ChatAttachmentId.make(id),
    name: id,
    mimeType: "application/octet-stream",
    sizeBytes: 0,
  };
}

export const readFileTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "read_file",
    description:
      "Read a file from the workspace or a chat attachment (via attachmentId), formatted with Hashline anchors (line:hash|content).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Workspace-relative or absolute path to read." },
        attachmentId: {
          type: "string",
          description:
            "Optional chat attachment ID resolved via ProviderHost without copying into workspace.",
        },
        startLine: { type: "integer", minimum: 1, description: "1-based start line." },
        maxLines: {
          type: "integer",
          minimum: 1,
          maximum: 1000,
          description: "Maximum lines to return.",
        },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.readFile")(function* (args, ctx) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const host = yield* ProviderHost.ProviderHost;

    const attachmentId =
      typeof args["attachmentId"] === "string" ? args["attachmentId"].trim() : "";
    let targetPath: string;
    if (attachmentId.length > 0) {
      const resolvedAttachment = host.resolveAttachmentPath(makeAttachmentStub(attachmentId));
      if (resolvedAttachment === null) {
        return {
          output: `Attachment "${attachmentId}" could not be resolved safely inside attachments storage.`,
          isError: true,
        };
      }
      targetPath = resolvedAttachment;
    } else {
      const rawPath = typeof args["path"] === "string" ? args["path"] : "";
      const bounded = yield* resolveBoundedPath({
        cwd: ctx.cwd,
        extraRoots: ctx.extraRoots,
        rawPath,
        attachmentsDir: host.paths.attachmentsDir,
      });
      if (!bounded.ok) {
        return { output: bounded.reason, isError: true };
      }
      targetPath = bounded.resolvedPath;
    }

    const extracted = host.resolveExtractedTextPath
      ? yield* host.resolveExtractedTextPath(targetPath).pipe(Effect.orElseSucceed(() => undefined))
      : undefined;
    const readPath = extracted ?? targetPath;

    const bytes = yield* fs.readFile(readPath).pipe(Effect.option);
    if (bytes._tag === "None") {
      return { output: `File not found or unreadable: ${targetPath}`, isError: true };
    }
    if (bytes.value.byteLength > MAX_READ_BYTES && args["startLine"] === undefined) {
      // Bound initial slices of huge files while still allowing paged reads.
      const sliceText = new TextDecoder().decode(bytes.value.subarray(0, MAX_READ_BYTES));
      const allLines = sliceText.replace(/\r\n/g, "\n").split("\n");
      const maxLines =
        typeof args["maxLines"] === "number" && args["maxLines"] > 0
          ? Math.min(1000, Math.trunc(args["maxLines"]))
          : DEFAULT_MAX_READ_LINES;
      const shown = allLines.slice(0, maxLines).join("\n");
      return {
        output:
          `File: ${relativeDisplayPath(path, ctx.cwd, targetPath)} (showing lines 1-${Math.min(allLines.length, maxLines)}; truncated large file)\n` +
          formatHashlines(shown, { startLine: 1 }),
      };
    }

    const text = new TextDecoder().decode(bytes.value);
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const startLine =
      typeof args["startLine"] === "number" && args["startLine"] >= 1
        ? Math.trunc(args["startLine"])
        : 1;
    const maxLines =
      typeof args["maxLines"] === "number" && args["maxLines"] >= 1
        ? Math.min(1000, Math.trunc(args["maxLines"]))
        : DEFAULT_MAX_READ_LINES;
    const slice = lines.slice(startLine - 1, startLine - 1 + maxLines);
    const formatted = formatHashlines(slice.join("\n"), { startLine });
    const remaining = Math.max(0, lines.length - (startLine - 1 + slice.length));
    const header = `File: ${relativeDisplayPath(path, ctx.cwd, targetPath)} (${lines.length} lines total${remaining > 0 ? `, ${remaining} more lines below` : ""})`;
    return { output: `${header}\n${formatted}` };
  }),
};

const applyFileWrite = Effect.fn("SubjectAgent.tool.applyFileWrite")(function* (input: {
  readonly ctx: SubjectAgentToolExecutionContext;
  readonly rawPath: string;
  readonly nextContent: string;
  readonly prevContent: string | null;
  readonly toolName: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const bounded = yield* resolveBoundedPath({
    cwd: input.ctx.cwd,
    extraRoots: input.ctx.extraRoots,
    rawPath: input.rawPath,
  });
  if (!bounded.ok) {
    return { ok: false as const, error: bounded.reason };
  }

  const language = detectPreflightLanguage(bounded.resolvedPath);
  const preflight = validateEditPreflight(input.nextContent, language);
  if (!preflight.valid) {
    const details = preflight.diagnostics
      .slice(0, 5)
      .map((d) => `Line ${d.line}:${d.column} - ${d.message}`)
      .join("\n");
    return {
      ok: false as const,
      error: `Syntax/AST pre-flight failed for ${input.rawPath} (${language}):\n${details}`,
    };
  }

  const displayPath = relativeDisplayPath(path, input.ctx.cwd, bounded.resolvedPath);
  const diff = buildLineDiffPreview(displayPath, input.prevContent ?? "", input.nextContent);
  const decision = yield* input.ctx.permissionGate.authorize({
    toolName: input.toolName,
    category: "write",
    requestKind: "file-change",
    title: `${input.toolName} ${displayPath}`,
    prompt: `Allow ${input.toolName} on ${displayPath}?\n\n${diff.diffStr}`,
    approvalKey: `${input.toolName}:${bounded.resolvedPath}`,
    filePath: displayPath,
    diffPreview: diff.diffStr,
  });
  if (!decision.allowed) {
    return { ok: false as const, error: decision.reason };
  }

  const parentDir = path.dirname(bounded.resolvedPath);
  yield* fs.makeDirectory(parentDir, { recursive: true }).pipe(Effect.ignore);
  yield* fs
    .writeFileString(bounded.resolvedPath, input.nextContent)
    .pipe(Effect.catch((cause) => Effect.logWarning("Failed to write file", { cause })));
  input.ctx.onFilesModified?.([displayPath]);
  return {
    ok: true as const,
    displayPath,
    resolvedPath: bounded.resolvedPath,
    diff,
  };
});

export const writeFileTool: SubjectAgentToolDefinition = {
  category: "write",
  definition: {
    name: "write_file",
    description:
      "Write or create a file inside the workspace. Runs syntax/AST pre-flight validation before writing.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.writeFile")(function* (args, ctx) {
    const fs = yield* FileSystem.FileSystem;
    const rawPath = typeof args["path"] === "string" ? args["path"] : "";
    const content = typeof args["content"] === "string" ? args["content"] : undefined;
    if (content === undefined) {
      return { output: "Missing required string parameter: content", isError: true };
    }
    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath,
    });
    if (!bounded.ok) {
      return { output: bounded.reason, isError: true };
    }
    const prevContent = yield* fs
      .readFileString(bounded.resolvedPath)
      .pipe(Effect.orElseSucceed(() => null));

    const result = yield* applyFileWrite({
      ctx,
      rawPath,
      nextContent: content,
      prevContent,
      toolName: "write_file",
    });
    if (!result.ok) {
      return { output: result.error, isError: true };
    }
    return {
      output: `Wrote ${result.displayPath} (+${result.diff.additions}/-${result.diff.deletions} lines).`,
      itemOverride: {
        type: "file_change",
        title: `write ${result.displayPath}`,
        fileName: result.displayPath,
        additions: result.diff.additions,
        deletions: result.diff.deletions,
        diffStr: result.diff.diffStr,
      },
    };
  }),
};

export const editFileTool: SubjectAgentToolDefinition = {
  category: "write",
  definition: {
    name: "edit_file",
    description:
      "Edit an existing workspace file using Hashline anchors (startRef/endRef/replacement or anchorRef/content or ops) or exact oldText/newText search-replace. Validates syntax pre-flight before writing.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        startRef: { type: "string", description: "Hashline anchor '<line>:<2-hex>'." },
        endRef: { type: "string", description: "Optional ending Hashline anchor." },
        replacement: { type: "string" },
        anchorRef: { type: "string", description: "Hashline anchor for insert_after." },
        content: { type: "string", description: "Inserted content for insert_after." },
        oldText: { type: "string", description: "Exact search text fallback." },
        newText: { type: "string", description: "Exact replacement text fallback." },
        allowMultiple: { type: "boolean" },
        ops: { type: "array", items: { type: "object" } },
      },
      required: ["path"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.editFile")(function* (args, ctx) {
    const fs = yield* FileSystem.FileSystem;
    const rawPath = typeof args["path"] === "string" ? args["path"] : "";
    const opsOrErr = parseEditOps(args);
    if (typeof opsOrErr === "string") {
      return { output: opsOrErr, isError: true };
    }
    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath,
    });
    if (!bounded.ok) {
      return { output: bounded.reason, isError: true };
    }
    const prevContent = yield* fs
      .readFileString(bounded.resolvedPath)
      .pipe(Effect.orElseSucceed(() => null));
    if (prevContent === null) {
      return { output: `File not found: ${rawPath}`, isError: true };
    }
    const applied = applyHashlineEdits(prevContent, opsOrErr);
    if (!applied.ok) {
      return {
        output: `Edit failed at operation ${applied.error.opIndex}: ${applied.error.reason}`,
        isError: true,
      };
    }
    const result = yield* applyFileWrite({
      ctx,
      rawPath,
      nextContent: applied.content,
      prevContent,
      toolName: "edit_file",
    });
    if (!result.ok) {
      return { output: result.error, isError: true };
    }
    return {
      output: `Edited ${result.displayPath} (${applied.appliedOps} op(s), +${result.diff.additions}/-${result.diff.deletions}).`,
      itemOverride: {
        type: "file_change",
        title: `edit ${result.displayPath}`,
        fileName: result.displayPath,
        additions: result.diff.additions,
        deletions: result.diff.deletions,
        diffStr: result.diff.diffStr,
      },
    };
  }),
};

export const multiEditTool: SubjectAgentToolDefinition = {
  category: "write",
  definition: {
    name: "multi_edit",
    description:
      "Atomically validate and apply edits across one or more files using Hashline anchors or exact search-replace. Aborts all writes if any operation or syntax pre-flight fails.",
    inputSchema: {
      type: "object",
      properties: {
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              path: { type: "string" },
              ops: { type: "array", items: { type: "object" } },
              startRef: { type: "string" },
              endRef: { type: "string" },
              replacement: { type: "string" },
              oldText: { type: "string" },
              newText: { type: "string" },
            },
            required: ["path"],
          },
        },
      },
      required: ["edits"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.multiEdit")(function* (args, ctx) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const rawEdits = Array.isArray(args["edits"]) ? args["edits"] : [];
    if (rawEdits.length === 0) {
      return { output: "multi_edit requires a non-empty edits array.", isError: true };
    }

    const staged: Array<{
      readonly displayPath: string;
      readonly resolvedPath: string;
      readonly nextContent: string;
      readonly diffStr: string;
      readonly additions: number;
      readonly deletions: number;
    }> = [];
    const stagedContents = new Map<string, string>();

    for (let i = 0; i < rawEdits.length; i += 1) {
      const entry = rawEdits[i];
      if (typeof entry !== "object" || entry === null) {
        return { output: `Invalid edit entry at index ${i}.`, isError: true };
      }
      const record = entry as Record<string, unknown>;
      const rawPath = typeof record["path"] === "string" ? record["path"] : "";
      const opsOrErr = parseEditOps(record);
      if (typeof opsOrErr === "string") {
        return { output: `Edit ${i} (${rawPath}): ${opsOrErr}`, isError: true };
      }
      const bounded = yield* resolveBoundedPath({
        cwd: ctx.cwd,
        extraRoots: ctx.extraRoots,
        rawPath,
      });
      if (!bounded.ok) {
        return { output: bounded.reason, isError: true };
      }
      const existing =
        stagedContents.get(bounded.resolvedPath) ??
        (yield* fs.readFileString(bounded.resolvedPath).pipe(Effect.orElseSucceed(() => null)));
      if (existing === null) {
        return { output: `File not found: ${rawPath}`, isError: true };
      }
      const applied = applyHashlineEdits(existing, opsOrErr);
      if (!applied.ok) {
        return {
          output: `Edit ${i} (${rawPath}) failed at op ${applied.error.opIndex}: ${applied.error.reason}`,
          isError: true,
        };
      }
      const language = detectPreflightLanguage(bounded.resolvedPath);
      const preflight = validateEditPreflight(applied.content, language);
      if (!preflight.valid) {
        const details = preflight.diagnostics
          .slice(0, 5)
          .map((d) => `Line ${d.line}:${d.column} - ${d.message}`)
          .join("\n");
        return {
          output: `Syntax/AST pre-flight failed for ${rawPath}:\n${details}`,
          isError: true,
        };
      }
      stagedContents.set(bounded.resolvedPath, applied.content);
      const displayPath = relativeDisplayPath(path, ctx.cwd, bounded.resolvedPath);
      const diff = buildLineDiffPreview(displayPath, existing, applied.content);
      staged.push({
        displayPath,
        resolvedPath: bounded.resolvedPath,
        nextContent: applied.content,
        ...diff,
      });
    }

    const combinedDiff = staged.map((item) => item.diffStr).join("\n\n");
    const fileList = staged.map((item) => item.displayPath).join(", ");
    const decision = yield* ctx.permissionGate.authorize({
      toolName: "multi_edit",
      category: "write",
      requestKind: "file-change",
      title: `multi_edit (${staged.length} files)`,
      prompt: `Allow multi_edit on ${fileList}?\n\n${combinedDiff}`,
      approvalKey: `multi_edit:${fileList}`,
      filePath: staged[0]!.displayPath,
      diffPreview: combinedDiff,
    });
    if (!decision.allowed) {
      return { output: decision.reason, isError: true };
    }

    for (const [resolvedPath, content] of stagedContents.entries()) {
      const wrote = yield* fs.writeFileString(resolvedPath, content).pipe(Effect.result);
      if (wrote._tag === "Failure") {
        return {
          output: `Failed writing ${resolvedPath}: ${String(wrote.failure)}`,
          isError: true,
        };
      }
    }
    const modifiedPaths = staged.map((item) => item.displayPath);
    ctx.onFilesModified?.(modifiedPaths);
    const totalAdditions = staged.reduce((sum, item) => sum + item.additions, 0);
    const totalDeletions = staged.reduce((sum, item) => sum + item.deletions, 0);
    return {
      output: `Applied ${staged.length} edit(s) across ${new Set(modifiedPaths).size} file(s) (+${totalAdditions}/-${totalDeletions}).`,
      itemOverride: {
        type: "file_change",
        title: `multi_edit (${new Set(modifiedPaths).size} files)`,
        fileName: staged[0]!.displayPath,
        additions: totalAdditions,
        deletions: totalDeletions,
        diffStr: combinedDiff,
        changes: Array.from(new Set(modifiedPaths)).map((filePath) => ({
          operation: "edit",
          path: filePath,
        })),
      },
    };
  }),
};

export const listDirTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "list_dir",
    description: "List files and subdirectories inside a workspace directory.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative or absolute directory path (default '.')." },
        maxDepth: { type: "integer", minimum: 1, maximum: 5 },
        maxEntries: { type: "integer", minimum: 1, maximum: 500 },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.listDir")(function* (args, ctx) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const rawPath =
      typeof args["path"] === "string" && args["path"].trim().length > 0 ? args["path"] : ".";
    const maxDepth =
      typeof args["maxDepth"] === "number" && args["maxDepth"] >= 1
        ? Math.min(5, Math.trunc(args["maxDepth"]))
        : 1;
    const maxEntries =
      typeof args["maxEntries"] === "number" && args["maxEntries"] >= 1
        ? Math.min(500, Math.trunc(args["maxEntries"]))
        : 200;

    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath,
    });
    if (!bounded.ok) {
      return { output: bounded.reason, isError: true };
    }

    const lines: Array<string> = [];
    const walk = Effect.fnUntraced(function* (
      dir: string,
      depth: number,
      prefix: string,
    ): Effect.fn.Return<void> {
      if (lines.length >= maxEntries) return;
      const entries = yield* fs.readDirectoryEntries(dir).pipe(Effect.orElseSucceed(() => []));
      const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of sorted) {
        if (lines.length >= maxEntries) break;
        if (depth > 1 && IGNORED_DIRS.has(entry.name)) continue;
        const isDir = entry.type === "Directory";
        const rel = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
        lines.push(isDir ? `${rel}/` : rel);
        if (isDir && depth < maxDepth && !IGNORED_DIRS.has(entry.name)) {
          yield* walk(path.join(dir, entry.name), depth + 1, rel);
        }
      }
    });

    yield* walk(bounded.resolvedPath, 1, "");
    if (lines.length === 0) {
      return { output: `(empty directory: ${rawPath})` };
    }
    return { output: lines.join("\n") };
  }),
};

export const filesystemTools: ReadonlyArray<SubjectAgentToolDefinition> = [
  readFileTool,
  writeFileTool,
  editFileTool,
  multiEditTool,
  listDirTool,
];
