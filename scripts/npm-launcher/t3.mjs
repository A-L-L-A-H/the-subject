#!/usr/bin/env node
// Legacy launcher - delegates to subject.mjs for backward compatibility
import { spawn } from "node:child_process";
import path from "node:path";

const subjectLauncher = path.join(import.meta.dirname, "subject.mjs");
const child = spawn(process.execPath, [subjectLauncher, ...process.argv.slice(2)], {
  stdio: "inherit",
});

child.on("error", (error) => {
  process.stderr.write(`t3: ${error.message}\n`);
  process.exit(1);
});

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
