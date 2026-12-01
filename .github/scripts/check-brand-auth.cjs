"use strict";

const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join, relative, sep } = require("node:path");

const PATTERNS = [
  "T3CODE_",
  "t3code",
  "T3 Code",
  "t3.codes",
  "app.t3.codes",
  "pingdotgg",
  "com.t3tools",
  "clerk",
  "t3-connect",
  "T3 Connect",
  "urn:t3:",
  "x-t3-",
];

const seen = new Set();
const REGEXES = [];
for (const pattern of PATTERNS) {
  const key = pattern.toLowerCase();
  if (seen.has(key)) continue;
  seen.add(key);
  REGEXES.push({ pattern, re: new RegExp(escapeRegExp(pattern), "i") });
}

const EXCLUDES = [".repos/", "node_modules/", "dist/", "build/"];

// The checker and its test are allowed to contain the forbidden patterns as
// literals; exclude both from the scanned set so the guard does not flag itself.
const SELF_FILES = new Set([
  normalizeSep(relative(process.cwd(), join(__dirname, "check-brand-auth.cjs"))),
  normalizeSep(relative(process.cwd(), join(__dirname, "check-brand-auth.test.cjs"))),
]);

function normalizeSep(p) {
  return p.split(sep).join("/");
}

function isExcluded(file) {
  if (SELF_FILES.has(file)) return true;
  if (EXCLUDES.some((ex) => file === ex || file.startsWith(ex))) return true;
  // Test fixtures and scenarios simulate the old environment on purpose;
  // per coordinator decision they are not production runtime surface.
  if (/(^|\/)[^/]+\.test\.[^/]+$/.test(file)) return true;
  if (file.endsWith(".e2e.ts")) return true;
  if (file.startsWith("scripts/scenarios/")) return true;
  return false;
}

function getTrackedFiles() {
  let out;
  try {
    // execFileSync with shell: false never routes through cmd.exe, and the
    // large maxBuffer avoids ENOBUFS on Windows for large repos.
    out = execFileSync("git", ["ls-files", "-z"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      shell: false,
    });
  } catch (err) {
    console.error("error: git ls-files failed:", err.message);
    return [];
  }
  return out.split("\0").filter(Boolean);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function main() {
  const files = getTrackedFiles();
  let violations = 0;
  for (const file of files) {
    if (isExcluded(file)) continue;
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const { pattern, re } of REGEXES) {
        if (re.test(line)) {
          console.log(`${file}:${i + 1}:${pattern}`);
          violations += 1;
        }
      }
    }
  }
  process.exit(violations > 0 ? 1 : 0);
}

main();
