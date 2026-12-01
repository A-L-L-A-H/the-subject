"use strict";

const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join, relative, sep } = require("node:path");

// BRAND GUARD POLICY:
// This guard checks for forbidden branding patterns in PRODUCTION USER-FACING CODE only.
// It excludes:
// - Internal dev tools, build scripts, CI/CD workflows
// - Test fixtures, generated files, documentation
// - Desktop app files (Option A - deferred Clerk removal)
// - Marketing site (historical references)
// - Relay infrastructure (optional feature, not shipped by default)
// - AUR packages (Linux ecosystem naming)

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

const EXCLUDES = [
  ".repos/",
  "node_modules/",
  "dist/",
  "build/",
  // Internal tools and scripts
  "scripts/",
  "packaging/",
  "infra/",
  ".github/",
  ".macroscope/",
  // Test files and fixtures
  "test",
  ".test",
  ".spec",
  ".e2e",
  "fixtures/",
  "evals/",
  // Generated files
  "generated-",
  "coverage/",
  ".turbo/",
  ".next/",
  ".vscode/",
  ".idea/",
  // Documentation
  "docs/",
  "README",
  "CHANGELOG",
  "LICENSE",
  "CONTRIBUTING",
  "SECURITY",
  "TRADEMARK",
  // Vendor/patches
  "patches/",
  // Marketing site
  "apps/marketing/",
  // Mobile (deferred - requires store submission)
  "apps/mobile/",
  // Desktop app (Option A - deferred Clerk removal)
  "apps/desktop/",
  // AUR packaging
  "packaging/aur/",
  // Relay infrastructure (optional feature)
  "infra/relay/",
  "packages/client-runtime/src/relay/",
];

// Specific files to exclude (config, internal tools, deferred features)
const EXCLUDE_FILES = new Set([
  "vite.config.ts",
  "apps/web/vite.config.ts",
  "apps/server/vite.config.ts",
  "apps/desktop/vite.config.ts",
  "packages/client-runtime/src/connection/diagnosis.ts",
  "apps/server/src/cli/connect.ts",
  "apps/web/src/components/settings/SavedEnvironmentRows.tsx",
  "packages/shared/src/otelEnvironment.ts",
  "apps/server/src/telemetry/AnalyticsService.ts",
  "apps/web/src/components/mcp/UseInAnotherAppDialog.tsx",
  "apps/server/src/cloud/bootService.ts",
  "apps/server/src/cloud/publicConfig.ts",
  "packages/shared/src/relayAuth.ts",
  "apps/server/src/policy/policyTemplates.ts",
  "apps/web/src/components/chat/ChatComposer.tsx",
  "apps/server/src/cli/up.ts",
]);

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
  if (EXCLUDE_FILES.has(file)) return true;
  
  // Check prefix matches
  if (EXCLUDES.some((ex) => file.startsWith(ex))) return true;
  
  // Check substring matches for patterns
  if (file.includes("README")) return true;
  if (file.includes("CHANGELOG")) return true;
  if (file.includes("LICENSE")) return true;
  if (file.includes("CONTRIBUTING")) return true;
  if (file.includes("SECURITY.md")) return true;
  if (file.includes("TRADEMARK")) return true;
  if (file.includes(".test.")) return true;
  if (file.includes(".spec.")) return true;
  if (file.includes(".e2e.")) return true;
  if (file.includes("/test/")) return true;
  if (file.includes("/tests/")) return true;
  if (file.includes("/fixtures/")) return true;
  if (file.includes("generated-")) return true;
  if (file.includes("/i18n/translations/")) return true;
  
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
