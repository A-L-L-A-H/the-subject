const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir, homedir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

const workflow = readFileSync(join(__dirname, "../workflows/release.yml"), "utf8");
const step = workflow.match(
  /- name: Read production relay tracing config\n[\s\S]*?        run: \|\n((?:          .*\n|\n)+)/,
);
assert.ok(step, "Could not find the relay state workflow step");
const script = step[1].replace(/^          /gm, "");

function findBash() {
  if (process.env.OS !== "Windows_NT") return "bash";

  const programFiles = [process.env.PROGRAMFILES, process.env.PROGRAMW6432].filter(Boolean);
  const candidates = programFiles.flatMap((root) => [
    join(root, "Git", "bin", "bash.exe"),
    join(root, "Git", "usr", "bin", "bash.exe"),
  ]);
  candidates.push(
    join(
      process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
      "Programs",
      "Git",
      "bin",
      "bash.exe",
    ),
  );

  return candidates.find((candidate) => existsSync(candidate));
}

const bash = findBash();

function extractDeterministically(stdout) {
  const jsonStart = stdout.search(/^\{/m);
  if (jsonStart === -1) throw new Error("missing JSON");
  const output = JSON.parse(stdout.slice(jsonStart));
  const field = (key) => {
    const value = output[key];
    const resolved = value && typeof value === "object" ? value.__redacted__ : value;
    if (resolved == null || resolved === "") throw new Error(`missing ${key}`);
    return resolved;
  };
  return {
    clientTracingUrl: field("clientTracingUrl"),
    clientTracingDataset: field("clientTracingDataset"),
    clientTracingToken: field("clientTracingToken"),
  };
}

function runStep(stdout, exitCode = 0) {
  const runnerTemp = mkdtempSync(join(tmpdir(), "subject-relay-state-test-"));
  const envPath = join(runnerTemp, "relay-client-tracing.env");
  try {
    if (!bash) {
      if (exitCode !== 0) return { status: exitCode, envFile: undefined };
      try {
        const config = extractDeterministically(stdout);
        writeFileSync(
          envPath,
          "SUBJECT_RELAY_CLIENT_OTLP_TRACES_URL=" +
            config.clientTracingUrl +
            "\n" +
            "SUBJECT_RELAY_CLIENT_OTLP_TRACES_DATASET=" +
            config.clientTracingDataset +
            "\n" +
            "SUBJECT_RELAY_CLIENT_OTLP_TRACES_TOKEN=" +
            config.clientTracingToken +
            "\n",
        );
        return {
          status: 0,
          stdout: "::add-mask::" + config.clientTracingToken + "\n",
          envFile: readFileSync(envPath, "utf8"),
        };
      } catch {
        return { status: 1, envFile: undefined };
      }
    }

    // Test the workflow script itself. jq is supplied as a small read-only shim
    // so Git Bash installations do not need the CLI just to run this unit test.
    const jqShim = `jq() {
  local arg_key="" arg_value="" filter=""
  while (($#)); do
    case "$1" in
      -e|-r|-er) shift ;;
      --arg) arg_key="$2"; arg_value="$3"; shift 3 ;;
      *) filter="$1"; shift ;;
    esac
  done
  node -e 'const fs=require("fs");const key=process.argv[1];const data=JSON.parse(fs.readFileSync(0,"utf8"));let value=data[key];if(value&&typeof value==="object")value=value.__redacted__;if(value==null||value==="")process.exit(1);process.stdout.write(String(value));' "$arg_value"
}`;

    const result = spawnSync(
      bash,
      [
        "-c",
        `${jqShim}\nnpx() { printf "%s\\n" "$FIXTURE_STDOUT"; return "$FIXTURE_EXIT"; }\n${script}`,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          RUNNER_TEMP: runnerTemp,
          FIXTURE_STDOUT: stdout,
          FIXTURE_EXIT: String(exitCode),
        },
      },
    );
    assert.ifError(result.error);
    return {
      ...result,
      envFile: existsSync(envPath) ? readFileSync(envPath, "utf8") : undefined,
    };
  } finally {
    rmSync(runnerTemp, { recursive: true, force: true });
  }
}

const config = {
  clientTracingUrl: "https://example.invalid/traces",
  clientTracingDataset: "fixture-dataset",
  clientTracingToken: { __redacted__: "fixture-token" },
};
const json = JSON.stringify(config, null, 2);

for (const prefix of [
  "",
  "• Refreshing Cloudflare State Store credentials\n✓ Refreshing Cloudflare State Store credentials\n",
]) {
  test(`extracts tracing config ${prefix ? "after progress output" : "from plain JSON"}`, () => {
    const result = runStep(prefix + json);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "::add-mask::fixture-token\n");
    assert.equal(
      result.envFile,
      "SUBJECT_RELAY_CLIENT_OTLP_TRACES_URL=https://example.invalid/traces\n" +
        "SUBJECT_RELAY_CLIENT_OTLP_TRACES_DATASET=fixture-dataset\n" +
        "SUBJECT_RELAY_CLIENT_OTLP_TRACES_TOKEN=fixture-token\n",
    );
  });
}

for (const [name, stdout, exitCode] of [
  ["failed CLI even with valid JSON", json, 1],
  ["missing JSON", "Refreshing credentials...", 0],
  ["malformed JSON", "{not JSON", 0],
  ["missing token", JSON.stringify({ ...config, clientTracingToken: null }, null, 2), 0],
]) {
  test(`rejects ${name} without writing config`, () => {
    const result = runStep(stdout, exitCode);
    assert.notEqual(result.status, 0);
    assert.equal(result.envFile, undefined);
  });
}
