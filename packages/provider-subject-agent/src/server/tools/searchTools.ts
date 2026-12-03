import { computeLineHash } from "@thesubject/llm-router/agent/hashline";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { SubjectAgentToolDefinition } from "./types.ts";
import { resolveBoundedPath } from "./workspacePath.ts";

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".subject",
  ".thesubject",
  "dist",
  "dist-electron",
]);
const MAX_SEARCH_FILE_BYTES = 512 * 1024;
const MAX_SCAN_FILES = 5_000;

function compileSearchRegex(rawPattern: string, caseSensitive: boolean): RegExp {
  try {
    return new RegExp(rawPattern, caseSensitive ? "" : "i");
  } catch {
    const escaped = rawPattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(escaped, caseSensitive ? "" : "i");
  }
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replaceAll("\\", "/").replace(/^\.\//, "");
  let regex = "^";
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i]!;
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          regex += "(?:.*/)?";
          i += 3;
          continue;
        }
        regex += ".*";
        i += 2;
        continue;
      }
      regex += "[^/]*";
      i += 1;
      continue;
    }
    if (ch === "?") {
      regex += "[^/]";
      i += 1;
      continue;
    }
    if (ch === "{") {
      const close = normalized.indexOf("}", i);
      if (close !== -1) {
        const inner = normalized
          .slice(i + 1, close)
          .split(",")
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        regex += `(?:${inner.join("|")})`;
        i = close + 1;
        continue;
      }
    }
    regex += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    i += 1;
  }
  regex += "$";
  return new RegExp(regex);
}

const collectWorkspaceFiles = Effect.fnUntraced(function* (
  rootDir: string,
  maxFiles = MAX_SCAN_FILES,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files: Array<{ readonly abs: string; readonly rel: string }> = [];

  const walk = Effect.fnUntraced(function* (
    dir: string,
    relPrefix: string,
  ): Effect.fn.Return<void> {
    if (files.length >= maxFiles) return;
    const entries = yield* fs.readDirectoryEntries(dir).pipe(Effect.orElseSucceed(() => []));
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of sorted) {
      if (files.length >= maxFiles) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const rel = relPrefix.length === 0 ? entry.name : `${relPrefix}/${entry.name}`;
      if (entry.type === "Directory") {
        yield* walk(abs, rel);
      } else if (entry.type === "File") {
        files.push({ abs, rel });
      }
    }
  });

  yield* walk(rootDir, "");
  return files;
});

const SYMBOL_LINE_REGEX =
  /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\*?\s+|class\s+|interface\s+|type\s+|enum\s+|const\s+|let\s+|def\s+|fn\s+|pub\s+(?:fn|struct|enum|trait)\s+|struct\s+|func\s+)([A-Za-z_$][\w$]*)/;

export function extractFileSymbols(content: string, maxSymbols = 18): ReadonlyArray<string> {
  const symbols: Array<string> = [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length && symbols.length < maxSymbols; i += 1) {
    const line = lines[i] ?? "";
    const match = SYMBOL_LINE_REGEX.exec(line);
    if (match?.[1]) {
      symbols.push(`${i + 1}:${match[1]}`);
    }
  }
  return symbols;
}

export const buildRepoSkeleton = Effect.fn("SubjectAgent.buildRepoSkeleton")(function* (input: {
  readonly cwd: string;
  readonly extraRoots?: ReadonlyArray<string> | undefined;
  readonly subPath?: string | undefined;
  readonly maxFiles?: number | undefined;
  readonly maxChars?: number | undefined;
}) {
  const fs = yield* FileSystem.FileSystem;
  const rawPath = input.subPath?.trim() || ".";
  const bounded = yield* resolveBoundedPath({
    cwd: input.cwd,
    extraRoots: input.extraRoots ?? [],
    rawPath,
  });
  if (!bounded.ok) {
    return { ok: false as const, error: bounded.reason };
  }
  const maxFiles = Math.min(300, Math.max(10, input.maxFiles ?? 120));
  const maxChars = Math.min(24_000, Math.max(500, input.maxChars ?? 10_000));
  const files = yield* collectWorkspaceFiles(bounded.resolvedPath, maxFiles);
  const lines: Array<string> = [];
  let charCount = 0;

  for (const file of files) {
    let entryLine = file.rel;
    if (/\.(ts|tsx|js|jsx|mts|cts|py|rs|go)$/i.test(file.rel)) {
      const content = yield* fs.readFileString(file.abs).pipe(Effect.orElseSucceed(() => ""));
      if (content.length > 0 && content.length <= MAX_SEARCH_FILE_BYTES) {
        const symbols = extractFileSymbols(content);
        if (symbols.length > 0) {
          entryLine = `${file.rel} [${symbols.join(", ")}]`;
        }
      }
    }
    if (charCount + entryLine.length + 1 > maxChars) {
      lines.push(`... (${files.length - lines.length} more files omitted)`);
      break;
    }
    lines.push(entryLine);
    charCount += entryLine.length + 1;
  }

  return {
    ok: true as const,
    skeleton: lines.join("\n"),
    fileCount: files.length,
  };
});

export const globFilesTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "glob_files",
    description: "Find workspace files matching a glob pattern (e.g. 'src/**/*.ts').",
    inputSchema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        path: { type: "string" },
        maxResults: { type: "integer", minimum: 1, maximum: 500 },
      },
      required: ["pattern"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.globFiles")(function* (args, ctx) {
    const pattern = typeof args["pattern"] === "string" ? args["pattern"].trim() : "";
    if (pattern.length === 0) {
      return { output: "Missing required parameter: pattern", isError: true };
    }
    const rawPath =
      typeof args["path"] === "string" && args["path"].trim().length > 0 ? args["path"] : ".";
    const maxResults =
      typeof args["maxResults"] === "number" && args["maxResults"] >= 1
        ? Math.min(500, Math.trunc(args["maxResults"]))
        : 200;

    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath,
    });
    if (!bounded.ok) {
      return { output: bounded.reason, isError: true };
    }

    const matcher = globToRegExp(pattern);
    const files = yield* collectWorkspaceFiles(bounded.resolvedPath);
    const matched = files.filter((file) => matcher.test(file.rel)).slice(0, maxResults);
    return {
      output: matched.length === 0 ? "(no matches)" : matched.map((f) => f.rel).join("\n"),
      itemOverride: {
        type: "file_search",
        pattern,
        results: matched.slice(0, 50).map((f) => ({ fileName: f.rel })),
      },
    };
  }),
};

export const grepSearchTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "grep_search",
    description:
      "Search text or regex across workspace files, returning Hashline-formatted match locations.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        path: { type: "string" },
        glob: { type: "string" },
        caseSensitive: { type: "boolean" },
        maxResults: { type: "integer", minimum: 1, maximum: 300 },
      },
      required: ["pattern"],
    },
  },
  execute: Effect.fn("SubjectAgent.tool.grepSearch")(function* (args, ctx) {
    const fs = yield* FileSystem.FileSystem;
    const rawPattern = typeof args["pattern"] === "string" ? args["pattern"] : "";
    if (rawPattern.length === 0) {
      return { output: "Missing required parameter: pattern", isError: true };
    }
    const rawPath =
      typeof args["path"] === "string" && args["path"].trim().length > 0 ? args["path"] : ".";
    const maxResults =
      typeof args["maxResults"] === "number" && args["maxResults"] >= 1
        ? Math.min(300, Math.trunc(args["maxResults"]))
        : 100;
    const caseSensitive = args["caseSensitive"] !== false;
    const globFilter =
      typeof args["glob"] === "string" && args["glob"].trim().length > 0
        ? globToRegExp(args["glob"].trim())
        : null;

    const regex = compileSearchRegex(rawPattern, caseSensitive);

    const bounded = yield* resolveBoundedPath({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      rawPath,
    });
    if (!bounded.ok) {
      return { output: bounded.reason, isError: true };
    }

    const files = yield* collectWorkspaceFiles(bounded.resolvedPath);
    const hits: Array<{
      readonly file: string;
      readonly line: number;
      readonly hash: string;
      readonly text: string;
    }> = [];

    for (const file of files) {
      if (hits.length >= maxResults) break;
      if (globFilter !== null && !globFilter.test(file.rel)) continue;
      const bytes = yield* fs.readFile(file.abs).pipe(Effect.option);
      if (bytes._tag === "None" || bytes.value.byteLength > MAX_SEARCH_FILE_BYTES) continue;
      if (bytes.value.includes(0)) continue;
      const lines = new TextDecoder().decode(bytes.value).replace(/\r\n/g, "\n").split("\n");
      for (let idx = 0; idx < lines.length && hits.length < maxResults; idx += 1) {
        const lineText = lines[idx] ?? "";
        if (regex.test(lineText)) {
          hits.push({
            file: file.rel,
            line: idx + 1,
            hash: computeLineHash(lineText),
            text: lineText.slice(0, 240),
          });
        }
      }
    }

    return {
      output:
        hits.length === 0
          ? "(no matches)"
          : hits.map((hit) => `${hit.file}:${hit.line}:${hit.hash}|${hit.text}`).join("\n"),
      itemOverride: {
        type: "file_search",
        pattern: rawPattern,
        results: hits.slice(0, 50).map((hit) => ({
          fileName: hit.file,
          line: hit.line,
          preview: hit.text,
        })),
      },
    };
  }),
};

export const repoSkeletonTool: SubjectAgentToolDefinition = {
  category: "read",
  definition: {
    name: "repo_skeleton",
    description:
      "Generate a compact AST/symbol skeleton of files and exported symbols in the workspace.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        maxFiles: { type: "integer", minimum: 10, maximum: 300 },
        maxChars: { type: "integer", minimum: 500, maximum: 24000 },
      },
    },
  },
  execute: Effect.fn("SubjectAgent.tool.repoSkeleton")(function* (args, ctx) {
    const res = yield* buildRepoSkeleton({
      cwd: ctx.cwd,
      extraRoots: ctx.extraRoots,
      subPath: typeof args["path"] === "string" ? args["path"] : undefined,
      maxFiles: typeof args["maxFiles"] === "number" ? args["maxFiles"] : undefined,
      maxChars: typeof args["maxChars"] === "number" ? args["maxChars"] : undefined,
    });
    if (!res.ok) {
      return { output: res.error, isError: true };
    }
    return {
      output: res.skeleton.length === 0 ? "(empty workspace)" : res.skeleton,
    };
  }),
};

export const searchTools: ReadonlyArray<SubjectAgentToolDefinition> = [
  globFilesTool,
  grepSearchTool,
  repoSkeletonTool,
];
