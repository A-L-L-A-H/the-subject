import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { WORKTREE_PORT_MIN } from "@thesubject/contracts";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as WorktreeRuntimeService from "./WorktreeRuntimeService.ts";

const makeTestLayer = (tempDir: string, blockedBases: ReadonlySet<number> = new Set()) => {
  const platformLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
  const baseLayer = Layer.mergeAll(
    ServerConfig.layerTest(tempDir, tempDir),
    SqlitePersistence.layerMemory,
    Layer.succeed(WorktreeRuntimeService.WorktreePortProber, {
      isBlockFree: (portBase) => Effect.succeed(!blockedBases.has(portBase)),
    }),
  ).pipe(Layer.provideMerge(platformLayer));
  return WorktreeRuntimeService.layer.pipe(Layer.provideMerge(baseLayer));
};

describe("WorktreeRuntimeService", () => {
  it.effect(
    "allocates non-overlapping port blocks, enforces .gitignore guard, and supports idempotency & release",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-wt-test-" });
        const wt1 = path.join(tempDir, "wt1");
        const wt2 = path.join(tempDir, "wt2");
        const wtUnsafe = path.join(tempDir, "wt-unsafe");
        yield* fs.makeDirectory(wt1, { recursive: true });
        yield* fs.makeDirectory(wt2, { recursive: true });
        yield* fs.makeDirectory(wtUnsafe, { recursive: true });

        const envTemplate = path.join(tempDir, ".env.example");
        yield* fs.writeFileString(envTemplate, "APP_NAME=thesubject\n");
        yield* fs.writeFileString(path.join(wt1, ".gitignore"), "node_modules\n.env.local\n");

        // Block WORKTREE_PORT_MIN so provisioner skips OS-occupied port block cleanly.
        const layer = makeTestLayer(tempDir, new Set([WORKTREE_PORT_MIN]));

        yield* Effect.gen(function* () {
          const svc = yield* WorktreeRuntimeService.WorktreeRuntimeService;

          // Concurrent provision of wt1 and wt2 never assigns overlapping blocks.
          const [lease1, lease2] = yield* Effect.all([
            svc.provision({
              worktreeId: "wt-1",
              threadId: "t-1",
              worktreePath: wt1,
              envTemplatePath: envTemplate,
              pidManifest: [1111],
            }),
            svc.provision({
              worktreeId: "wt-2",
              threadId: "t-2",
              worktreePath: wt2,
            }),
          ]);

          assert.strictEqual(lease1.portBase, WORKTREE_PORT_MIN + 4);
          assert.strictEqual(lease2.portBase, WORKTREE_PORT_MIN + 8);
          assert.isTrue(yield* fs.exists(path.join(wt1, ".env.local")));
          const envWritten = yield* fs.readFileString(path.join(wt1, ".env.local"));
          assert.include(envWritten, `THESUBJECT_PORT_BASE=${WORKTREE_PORT_MIN + 4}`);

          // Idempotent retry returns same active lease.
          const replay1 = yield* svc.provision({
            worktreeId: "wt-1",
            threadId: "t-1",
            worktreePath: wt1,
          });
          assert.strictEqual(replay1.portBase, lease1.portBase);

          // Missing .gitignore fails safely and does not leak .env.local.
          const unsafeExit = yield* Effect.exit(
            svc.provision({
              worktreeId: "wt-unsafe",
              threadId: "t-unsafe",
              worktreePath: wtUnsafe,
              envTemplatePath: envTemplate,
            }),
          );
          assert.isTrue(Exit.isFailure(unsafeExit));
          assert.isFalse(yield* fs.exists(path.join(wtUnsafe, ".env.local")));

          // Protected path rejection.
          const protectedExit = yield* Effect.exit(
            svc.provision({
              worktreeId: "wt-bad",
              threadId: "t-bad",
              worktreePath: "/home/user/.t3/userdata",
            }),
          );
          assert.isTrue(Exit.isFailure(protectedExit));

          // Release frees the port block for reuse.
          const released = yield* svc.release("wt-1");
          assert.strictEqual(released.status, "released");
          const lease3 = yield* svc.provision({
            worktreeId: "wt-3",
            threadId: "t-3",
            worktreePath: wt2,
          });
          assert.strictEqual(lease3.portBase, WORKTREE_PORT_MIN + 4);
        }).pipe(Effect.provide(layer));
      }).pipe(Effect.provide(NodeServices.layer)),
  );
});
