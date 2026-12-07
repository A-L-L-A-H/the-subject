import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { subjectAgentClient } from "./client.ts";
import { SubjectAgentSettings } from "./settings.ts";

const decodeSubjectAgentSettings = Schema.decodeSync(SubjectAgentSettings);

describe("SubjectAgentSettings & subjectAgentClient", () => {
  it("decodes default SubjectAgentSettings values", () => {
    const decoded = decodeSubjectAgentSettings({});
    expect(decoded.enabled).toBe(true);
    expect(decoded.defaultModel).toBe("auto/coding");
    expect(decoded.escalationModel).toBe("auto/reasoning");
    expect(decoded.auxiliaryModel).toBe("auto/fast");
    expect(decoded.maxStepsPerTurn).toBe(50);
    expect(decoded.shellTimeoutMs).toBe(120_000);
    expect(decoded.autoCompactThresholdRatio).toBe(0.85);
    expect(decoded.enableMcpTools).toBe(true);
    expect(decoded.enableSubagents).toBe(true);
    expect(decoded.enableGreenAnchorLatch).toBe(true);
  });

  it("exposes client registration metadata cleanly", () => {
    expect(subjectAgentClient.driverKind).toBe("subjectAgent");
    expect(subjectAgentClient.label).toBe("The Subject Agent");
    expect(subjectAgentClient.featured).toBe(true);
    expect(subjectAgentClient.hasDefaultInstance).toBe(true);
    expect(subjectAgentClient.settingsSchema).toBe(SubjectAgentSettings);
  });

  it.effect("keeps ./client and ./settings free of server/Node imports and forbidden strings", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const packageRoot = path.resolve(import.meta.dirname, "..");
      for (const relPath of ["src/client.ts", "src/settings.ts"]) {
        const source = yield* fs.readFileString(path.join(packageRoot, relPath));
        assert.isFalse(
          /node:|apps\/server|@thesubject\/provider-core\/server|effect\/FileSystem|ChildProcess/.test(
            source,
          ),
        );
        assert.isFalse(/THESUBJECT_|@clerk\/|\bT3\b/.test(source));
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
