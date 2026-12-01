"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { execSync } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, relative, sep } = require("node:path");

const CHECKER = join(__dirname, "check-brand-auth.cjs");

function normalizeSep(p) {
  return p.split(sep).join("/");
}

const FIXTURE_CONTENT = [
  "T3CODE_CLERK_PUBLISHABLE_KEY=pk_live_example",
  'product: "T3 Connect"',
  "com.t3tools.t3code",
  "urn:t3:params:oauth:token-type:environment-bootstrap",
  "x-t3-relay-delivery",
  "",
  "safe line with no violations",
].join("\n");

test("check-brand-auth fails on fixture containing brand/auth violations", () => {
  const dir = mkdtempSync(join(tmpdir(), "brand-auth-fixture-"));
  const tracked = join(dir, "violating.config");
  writeFileSync(tracked, FIXTURE_CONTENT, "utf8");
  writeFileSync(join(dir, "safe.config"), "nothing to see here\n", "utf8");
  execSync("git init -q", { cwd: dir, stdio: "ignore" });
  execSync("git add -A", { cwd: dir, stdio: "ignore" });
  execSync('git -c user.name="fixture" -c user.email="fixture@example" commit -qm init', {
    cwd: dir,
    stdio: "ignore",
  });

  let exitCode;
  try {
    execSync(`node "${CHECKER}"`, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    exitCode = err.status;
  }
  assert.notEqual(exitCode, 0, "checker must return nonzero for a fixture with violations");

  rmSync(dir, { recursive: true, force: true });
});

test("check-brand-auth does not flag itself", () => {
  const repoRoot = join(__dirname, "..", "..");
  const checkerRel = normalizeSep(relative(repoRoot, CHECKER));

  let output = "";
  try {
    output = execSync(`node "${CHECKER}"`, {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    output = err.stdout || "";
  }

  assert.ok(
    !output.includes(checkerRel),
    `checker script itself (${checkerRel}) must not be reported as a violation`
  );
});
