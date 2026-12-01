"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { execFileSync, execSync } = require("node:child_process");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, relative, sep } = require("node:path");

const CHECKER = join(__dirname, "check-brand-auth.cjs");

function normalizeSep(p) {
  return p.split(sep).join("/");
}

test("check-brand-auth fails on global Clerk/Alchemy and entry-surface brand violations", () => {
  const dir = mkdtempSync(join(tmpdir(), "brand-auth-fixture-"));
  writeFileSync(
    join(dir, "violating.ts"),
    [
      'import { ClerkProvider } from "@clerk/react";',
      "const env = process.env.T3CODE_CLERK_PUBLISHABLE_KEY;",
      'import { defineApp } from "@alchemy.run/core";',
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "t3code-sample",
      description: "T3 Code / T3 Connect",
      homepage: "https://app.t3.codes",
      bundleId: "com.t3tools.t3code",
    }),
    "utf8",
  );
  writeFileSync(join(dir, "safe.ts"), 'export const product = "The Subject";\n', "utf8");
  execSync("git init -q", { cwd: dir, stdio: "ignore" });
  execSync("git add -A", { cwd: dir, stdio: "ignore" });
  execSync('git -c user.name="fixture" -c user.email="fixture@example" commit -qm init', {
    cwd: dir,
    stdio: "ignore",
  });

  let exitCode = 0;
  let stdout = "";
  try {
    stdout = execFileSync(process.execPath, [CHECKER], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    exitCode = err.status ?? 1;
    stdout = err.stdout || "";
  }

  assert.notEqual(exitCode, 0, "checker must return nonzero for global + entry violations");
  assert.match(stdout, /violating\.ts:1:@clerk\//);
  assert.match(stdout, /violating\.ts:2:T3CODE_CLERK_/);
  assert.match(stdout, /violating\.ts:3:@alchemy\.run\//);
  assert.match(stdout, /package\.json:1:T3 Code/);
  assert.match(stdout, /package\.json:1:app\.t3\.codes/);
  assert.match(stdout, /package\.json:1:com\.t3tools/);

  rmSync(dir, { recursive: true, force: true });
});

test("check-brand-auth does not flag itself", () => {
  const repoRoot = join(__dirname, "..", "..");
  const checkerRel = normalizeSep(relative(repoRoot, CHECKER));

  let output = "";
  try {
    output = execFileSync(process.execPath, [CHECKER], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    output = err.stdout || "";
  }

  assert.ok(
    !output.includes(checkerRel),
    `checker script itself (${checkerRel}) must not be reported as a violation`,
  );
});
