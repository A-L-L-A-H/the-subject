import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

export interface HashlineRef {
  readonly line: number;
  readonly hash: string;
}

export type HashlineEditOp =
  | {
      readonly kind: "replace_range";
      readonly startRef: string;
      readonly endRef?: string | undefined;
      readonly replacement: string;
    }
  | {
      readonly kind: "insert_after";
      readonly anchorRef: string;
      readonly content: string;
    }
  | {
      readonly kind: "delete_range";
      readonly startRef: string;
      readonly endRef?: string | undefined;
    }
  | {
      readonly kind: "search_replace";
      readonly search: string;
      readonly replace: string;
      readonly allowMultiple?: boolean | undefined;
    };

export interface HashlineApplyError {
  readonly opIndex: number;
  readonly reason: string;
}

export type HashlineApplyResult =
  | {
      readonly ok: true;
      readonly content: string;
      readonly appliedOps: number;
    }
  | {
      readonly ok: false;
      readonly error: HashlineApplyError;
    };

export interface PreflightDiagnostic {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

export interface PreflightValidationResult {
  readonly valid: boolean;
  readonly diagnostics: ReadonlyArray<PreflightDiagnostic>;
}

export function computeLineHash(line: string): string {
  const normalized = line.endsWith("\r") ? line.slice(0, -1) : line;
  const digest = sha256(utf8ToBytes(normalized));
  return bytesToHex(digest.subarray(0, 1));
}

export function formatHashlines(
  content: string,
  options?: { readonly startLine?: number | undefined },
): string {
  const startLine = options?.startLine ?? 1;
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  return lines
    .map((line, index) => {
      const lineNumber = startLine + index;
      return `${lineNumber}:${computeLineHash(line)}|${line}`;
    })
    .join("\n");
}

export function parseHashlineRef(ref: string): HashlineRef | null {
  const match = /^\s*(\d+):([0-9a-fA-F]{2})(?:\|.*)?$/.exec(ref);
  if (!match?.[1] || !match[2]) return null;
  const line = Number(match[1]);
  if (!Number.isInteger(line) || line < 1) return null;
  return { line, hash: match[2].toLowerCase() };
}

function splitLinesPreservingEol(content: string): {
  readonly eol: "\r\n" | "\n";
  readonly lines: string[];
} {
  const eol: "\r\n" | "\n" = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  return { eol, lines };
}

function verifyAnchoredLine(
  lines: ReadonlyArray<string>,
  rawRef: string,
): { readonly ok: true; readonly index: number } | { readonly ok: false; readonly reason: string } {
  const parsed = parseHashlineRef(rawRef);
  if (!parsed) {
    return {
      ok: false,
      reason: `Invalid hashline reference "${rawRef}" (expected "<line>:<2-hex>")`,
    };
  }
  const index = parsed.line - 1;
  if (index < 0 || index >= lines.length) {
    return {
      ok: false,
      reason: `Line ${parsed.line} out of bounds (file has ${lines.length} lines)`,
    };
  }
  const actualHash = computeLineHash(lines[index] ?? "");
  if (actualHash !== parsed.hash) {
    return {
      ok: false,
      reason: `Hash mismatch at line ${parsed.line}: expected ${parsed.hash}, actual ${actualHash}`,
    };
  }
  return { ok: true, index };
}

export function applyHashlineEdits(
  content: string,
  ops: ReadonlyArray<HashlineEditOp>,
): HashlineApplyResult {
  const { eol, lines } = splitLinesPreservingEol(content);
  let workingLines = [...lines];

  // Validate and apply operations sequentially so line indices stay deterministic.
  for (let opIndex = 0; opIndex < ops.length; opIndex += 1) {
    const op = ops[opIndex]!;
    if (op.kind === "search_replace") {
      if (op.search.length === 0) {
        return {
          ok: false,
          error: { opIndex, reason: "search_replace requires non-empty search text" },
        };
      }
      const joined = workingLines.join("\n");
      const searchNormalized = op.search.replace(/\r\n/g, "\n");
      const replaceNormalized = op.replace.replace(/\r\n/g, "\n");
      const firstIdx = joined.indexOf(searchNormalized);
      if (firstIdx === -1) {
        return {
          ok: false,
          error: { opIndex, reason: "search_replace target text not found" },
        };
      }
      if (!op.allowMultiple) {
        const secondIdx = joined.indexOf(searchNormalized, firstIdx + searchNormalized.length);
        if (secondIdx !== -1) {
          return {
            ok: false,
            error: {
              opIndex,
              reason:
                "search_replace matched multiple locations; set allowMultiple or use hashline anchor",
            },
          };
        }
        const replaced =
          joined.slice(0, firstIdx) +
          replaceNormalized +
          joined.slice(firstIdx + searchNormalized.length);
        workingLines = replaced.split("\n");
      } else {
        workingLines = joined.split(searchNormalized).join(replaceNormalized).split("\n");
      }
      continue;
    }

    if (op.kind === "insert_after") {
      const anchor = verifyAnchoredLine(workingLines, op.anchorRef);
      if (!anchor.ok) {
        return { ok: false, error: { opIndex, reason: anchor.reason } };
      }
      const inserted = op.content.replace(/\r\n/g, "\n").split("\n");
      workingLines.splice(anchor.index + 1, 0, ...inserted);
      continue;
    }

    const start = verifyAnchoredLine(workingLines, op.startRef);
    if (!start.ok) {
      return { ok: false, error: { opIndex, reason: start.reason } };
    }
    const end = op.endRef !== undefined ? verifyAnchoredLine(workingLines, op.endRef) : start;
    if (!end.ok) {
      return { ok: false, error: { opIndex, reason: end.reason } };
    }
    if (end.index < start.index) {
      return {
        ok: false,
        error: { opIndex, reason: `endRef line precedes startRef line` },
      };
    }

    const deleteCount = end.index - start.index + 1;
    if (op.kind === "delete_range") {
      workingLines.splice(start.index, deleteCount);
    } else {
      const replacementLines = op.replacement.replace(/\r\n/g, "\n").split("\n");
      workingLines.splice(start.index, deleteCount, ...replacementLines);
    }
  }

  return {
    ok: true,
    content: workingLines.join(eol),
    appliedOps: ops.length,
  };
}

export function validateEditPreflight(
  content: string,
  language: "json" | "ts" | "tsx" | "js" | "jsx" | "text" = "ts",
): PreflightValidationResult {
  if (language === "text") {
    return { valid: true, diagnostics: [] };
  }

  if (language === "json") {
    try {
      JSON.parse(content);
      return { valid: true, diagnostics: [] };
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Invalid JSON";
      return {
        valid: false,
        diagnostics: [{ line: 1, column: 1, message: msg }],
      };
    }
  }

  const diagnostics: PreflightDiagnostic[] = [];
  const stack: Array<{
    readonly open: string;
    readonly close: string;
    readonly line: number;
    readonly column: number;
  }> = [];
  const matchingClose: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const closingToOpen: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

  let line = 1;
  let column = 0;
  let mode: "code" | "single" | "double" | "template" | "line_comment" | "block_comment" = "code";
  let stringStartLine = 1;
  let stringStartColumn = 1;
  const templateBraceDepthStack: number[] = [];

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i]!;
    const next = content[i + 1];
    if (ch === "\n") {
      if (mode === "line_comment") {
        mode = "code";
      } else if (mode === "single" || mode === "double") {
        diagnostics.push({
          line: stringStartLine,
          column: stringStartColumn,
          message: "Unterminated string literal",
        });
        mode = "code";
      }
      line += 1;
      column = 0;
      continue;
    }
    column += 1;

    if (mode === "line_comment") continue;

    if (mode === "block_comment") {
      if (ch === "*" && next === "/") {
        mode = "code";
        i += 1;
        column += 1;
      }
      continue;
    }

    if (mode === "single" || mode === "double") {
      if (ch === "\\") {
        i += 1;
        column += 1;
        continue;
      }
      if ((mode === "single" && ch === "'") || (mode === "double" && ch === '"')) {
        mode = "code";
      }
      continue;
    }

    if (mode === "template") {
      if (ch === "\\") {
        i += 1;
        column += 1;
        continue;
      }
      if (ch === "`") {
        mode = "code";
        continue;
      }
      if (ch === "$" && next === "{") {
        templateBraceDepthStack.push(stack.length);
        stack.push({ open: "{", close: "}", line, column });
        mode = "code";
        i += 1;
        column += 1;
      }
      continue;
    }

    // code mode
    if (ch === "/" && next === "/") {
      mode = "line_comment";
      i += 1;
      column += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      mode = "block_comment";
      stringStartLine = line;
      stringStartColumn = column;
      i += 1;
      column += 1;
      continue;
    }
    if (ch === "'") {
      mode = "single";
      stringStartLine = line;
      stringStartColumn = column;
      continue;
    }
    if (ch === '"') {
      mode = "double";
      stringStartLine = line;
      stringStartColumn = column;
      continue;
    }
    if (ch === "`") {
      mode = "template";
      stringStartLine = line;
      stringStartColumn = column;
      continue;
    }

    const expectedClose = matchingClose[ch];
    if (expectedClose !== undefined) {
      stack.push({ open: ch, close: expectedClose, line, column });
      continue;
    }

    const expectedOpen = closingToOpen[ch];
    if (expectedOpen !== undefined) {
      const top = stack.pop();
      if (!top) {
        diagnostics.push({
          line,
          column,
          message: `Unmatched closing "${ch}"`,
        });
      } else if (top.close !== ch) {
        diagnostics.push({
          line,
          column,
          message: `Mismatched delimiter: expected "${top.close}" (opened at ${top.line}:${top.column}), found "${ch}"`,
        });
      } else if (
        ch === "}" &&
        templateBraceDepthStack.length > 0 &&
        stack.length === templateBraceDepthStack[templateBraceDepthStack.length - 1]
      ) {
        templateBraceDepthStack.pop();
        mode = "template";
      }
    }
  }

  if (mode === "single" || mode === "double" || mode === "template") {
    diagnostics.push({
      line: stringStartLine,
      column: stringStartColumn,
      message: `Unterminated ${mode === "template" ? "template" : "string"} literal`,
    });
  } else if (mode === "block_comment") {
    diagnostics.push({
      line: stringStartLine,
      column: stringStartColumn,
      message: "Unterminated block comment",
    });
  }

  for (const unclosed of stack) {
    diagnostics.push({
      line: unclosed.line,
      column: unclosed.column,
      message: `Unclosed "${unclosed.open}" (expected "${unclosed.close}")`,
    });
  }

  return {
    valid: diagnostics.length === 0,
    diagnostics,
  };
}
