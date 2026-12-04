import { describe, it } from "vitest";
import { assert } from "@effect/vitest";
import {
  parseSubjectAgentCliArgs,
  runSubjectAgentCli,
} from "@thesubject/provider-subject-agent/cli";

describe("binMain subject-agent fast path", () => {
  it("parses and executes agent --help without booting full server", async () => {
    const parsed = parseSubjectAgentCliArgs(["agent", "--help"]);
    assert.strictEqual(parsed.subcommand, "help");
    const code = await runSubjectAgentCli(["agent", "--help"]);
    assert.strictEqual(code, 0);
  });
});
