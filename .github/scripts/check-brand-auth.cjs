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

// Coordinator decision: fixtures, scenario/smoke scripts, and relay-deployment
// workflows carry legacy env names on purpose and are not production surface.
const EXCLUDE_EXACT = new Set([
  "scripts/setup-worktree.ts",
  ".github/workflows/deploy-relay.yml",
  ".github/workflows/relay-preview.yml",
  ".github/workflows/relay-preview-cleanup.yml",
]);
const EXCLUDE_SUFFIXES = [".test.ts", ".test.mjs", ".test.cjs", ".e2e.ts"];
const EXCLUDE_PREFIXES = ["scripts/scenarios/", "scripts/smoke-", "scripts/profile-startup."];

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
  if (EXCLUDE_EXACT.has(file)) return true;
  if (EXCLUDE_SUFFIXES.some((suffix) => file.endsWith(suffix))) return true;
  if (EXCLUDE_PREFIXES.some((prefix) => file.startsWith(prefix))) return true;
  return false;
}

// Dependency names and imports reference the SDK, not the brand.
function clerkExempt(file, line) {
  if (file.endsWith("package.json")) return true;
  if (line.includes("@clerk/")) return true;
  if (line.includes("THESUBJECT_CLERK_")) return true;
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
        if (!re.test(line)) continue;
        if (pattern === "clerk" && clerkExempt(file, line)) continue;
        console.log(`${file}:${i + 1}:${pattern}`);
        violations += 1;
      }
    }
  }
  process.exit(violations > 0 ? 1 : 0);
}

main();
