"use strict";

const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join, relative, sep } = require("node:path");

// Self-host guardrail: forbids Clerk/Alchemy SaaS dependencies globally and legacy T3 branding on
// entry surfaces. Internal backward-compat T3CODE_* env vars, wire headers, and legacy migration
// keys remain exempt until a breaking wire bump.

const GLOBAL_FORBIDDEN_PATTERNS = [
  "@clerk/",
  "clerk.t3.codes",
  "T3CODE_CLERK_",
  "@alchemy.run/",
  "apps/marketing",
  "infra/relay",
  "infra/task-cache",
];

const ENTRY_SURFACE_PATTERNS = [
  "T3 Code",
  "T3 Connect",
  "app.t3.codes",
  "relay.t3.codes",
  "pingdotgg/t3code",
  "com.t3tools",
];

const ENTRY_SURFACE_EXACT = new Set([
  "apps/web/index.html",
  "apps/web/public/manifest.webmanifest",
  "apps/web/vite.config.ts",
  "package.json",
  "Dockerfile",
  "docker-compose.yml",
  ".env.example",
]);

function isEntrySurface(file) {
  if (ENTRY_SURFACE_EXACT.has(file)) return true;
  if (/^(apps|packages)\/[^/]+\/package\.json$/.test(file)) return true;
  if (file.startsWith(".github/workflows/")) return true;
  return false;
}

const EXCLUDES = [
  ".repos/",
  "patches/",
  "docs/",
  "evals/",
  "node_modules/",
  "dist/",
  "build/",
  "coverage/",
  "generated-",
];

function normalizeSep(p) {
  return p.split(sep).join("/");
}

const SELF_FILES = new Set([
  normalizeSep(relative(process.cwd(), join(__dirname, "check-brand-auth.cjs"))),
  normalizeSep(relative(process.cwd(), join(__dirname, "check-brand-auth.test.cjs"))),
]);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compilePatterns(patterns) {
  const seen = new Set();
  const compiled = [];
  for (const pattern of patterns) {
    const key = pattern.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    compiled.push({ pattern, re: new RegExp(escapeRegExp(pattern), "i") });
  }
  return compiled;
}

const GLOBAL_REGEXES = compilePatterns(GLOBAL_FORBIDDEN_PATTERNS);
const ENTRY_REGEXES = compilePatterns(ENTRY_SURFACE_PATTERNS);

function isExcludedGlobal(file) {
  if (SELF_FILES.has(file)) return true;
  if (file.endsWith(".md")) return true;
  if (EXCLUDES.some((ex) => file.startsWith(ex))) return true;
  if (
    file.includes(".test.") ||
    file.includes(".spec.") ||
    file.includes(".e2e.") ||
    file.includes("/test/") ||
    file.includes("/tests/") ||
    file.includes("/fixtures/") ||
    file.includes("fixtures/")
  ) {
    return true;
  }
  return false;
}

function getTrackedFiles() {
  let out;
  try {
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

function main() {
  const files = getTrackedFiles();
  let violations = 0;

  for (const file of files) {
    const entrySurface = isEntrySurface(file);
    const skipGlobal = isExcludedGlobal(file);
    if (skipGlobal && !entrySurface) continue;

    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }

    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!skipGlobal) {
        for (const { pattern, re } of GLOBAL_REGEXES) {
          if (re.test(line)) {
            console.log(`${file}:${i + 1}:${pattern}`);
            violations += 1;
          }
        }
      }
      if (entrySurface) {
        for (const { pattern, re } of ENTRY_REGEXES) {
          if (re.test(line)) {
            console.log(`${file}:${i + 1}:${pattern}`);
            violations += 1;
          }
        }
      }
    }
  }

  process.exit(violations > 0 ? 1 : 0);
}

main();
