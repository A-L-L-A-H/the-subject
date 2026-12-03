import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import Migration128 from "./Migrations/128_SwarmRuntime.ts";
import * as SqlitePersistence from "./Sqlite.ts";
import * as SwarmAssignmentStore from "./SwarmAssignmentStore.ts";

const makeMemoryStoreLayer = () => {
  const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });
  const migrated = Layer.effectDiscard(Migration128).pipe(Layer.provideMerge(sqlite));
  return SwarmAssignmentStore.layer.pipe(Layer.provideMerge(migrated));
};

describe("SwarmAssignmentStore", () => {
  it.effect(
    "returns empty results on a clean database and preserves absent optional metadata",
    () =>
      Effect.gen(function* () {
        const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;

        expect(yield* store.getAll("swarm-empty")).toEqual([]);
        expect(yield* store.listAll()).toEqual([]);
        expect(Option.isNone(yield* store.get("swarm-empty", "worker-missing"))).toBe(true);

        const stored = yield* store.upsert({
          swarmSessionId: "swarm-1",
          workerId: "worker-partial",
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });

        expect(stored.wave).toBeUndefined();
        expect(stored.modelTier).toBeUndefined();
        expect(stored.brief).toBeUndefined();
        expect(stored.ownerFiles).toBeUndefined();
        expect(stored.commandId).toBeUndefined();

        const fetched = yield* store.get("swarm-1", "worker-partial");
        expect(Option.isSome(fetched)).toBe(true);
        if (Option.isSome(fetched)) {
          expect(fetched.value.wave).toBeUndefined();
          expect(fetched.value.modelTier).toBeUndefined();
          expect(fetched.value.brief).toBeUndefined();
          expect(fetched.value.ownerFiles).toBeUndefined();
        }
      }).pipe(Effect.provide(makeMemoryStoreLayer())),
  );

  it.effect(
    "enforces accepted-retry idempotency for duplicate commandId and workerId without overwriting",
    () =>
      Effect.gen(function* () {
        const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;

        const first = yield* store.upsert({
          swarmSessionId: "swarm-1",
          workerId: "worker-1",
          commandId: "cmd-retry-1",
          name: "orchestrator-ops",
          role: "implementation",
          wave: "W2",
          modelTier: "deep",
          brief: "Original assignment",
          ownerFiles: ["apps/server/src/persistence/SwarmAssignmentStore.ts"],
          state: "running",
          remoteEnvironmentId: "env-peer-1",
          remoteThreadId: "thread-peer-1",
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });

        const retrySameCommand = yield* store.upsert({
          swarmSessionId: "swarm-1",
          workerId: "worker-1-replayed",
          commandId: "cmd-retry-1",
          name: "mutated-name",
          wave: "W3",
          modelTier: "fast",
          brief: "Should not overwrite",
          assignedAt: "2026-12-03T10:05:00.000Z",
          updatedAt: "2026-12-03T10:05:00.000Z",
        });

        expect(retrySameCommand).toEqual(first);

        const retrySameWorker = yield* store.upsert({
          swarmSessionId: "swarm-1",
          workerId: "worker-1",
          commandId: "cmd-new-2",
          wave: "W3",
          brief: "Should also keep original",
          assignedAt: "2026-12-03T10:06:00.000Z",
          updatedAt: "2026-12-03T10:06:00.000Z",
        });

        expect(retrySameWorker).toEqual(first);
        expect(yield* store.getAll("swarm-1")).toEqual([first]);
      }).pipe(Effect.provide(makeMemoryStoreLayer())),
  );

  it.effect("persists assignments across store re-instantiation and supports delete cleanup", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "subject-swarm-store-" });
      const dbPath = path.join(tempDir, "state.sqlite");
      const makeDiskStoreLayer = () =>
        SwarmAssignmentStore.layer.pipe(
          Layer.provideMerge(SqlitePersistence.layerFromPath(dbPath)),
          Layer.provide(NodeServices.layer),
        );

      yield* Effect.gen(function* () {
        const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;
        yield* store.upsert({
          swarmSessionId: "swarm-persist",
          workerId: "worker-a",
          commandId: "cmd-a",
          wave: "W1",
          modelTier: "standard",
          brief: "Contracts",
          ownerFiles: ["packages/contracts/src/swarm.ts"],
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });
        yield* store.upsert({
          swarmSessionId: "swarm-other",
          workerId: "worker-b",
          assignedAt: "2026-12-03T10:01:00.000Z",
          updatedAt: "2026-12-03T10:01:00.000Z",
        });
      }).pipe(Effect.provide(makeDiskStoreLayer()));

      yield* Effect.gen(function* () {
        const store = yield* SwarmAssignmentStore.SwarmAssignmentStore;
        const restored = yield* store.getAll("swarm-persist");
        expect(restored).toHaveLength(1);
        expect(restored[0]?.workerId).toBe("worker-a");
        expect(restored[0]?.wave).toBe("W1");
        expect(restored[0]?.modelTier).toBe("standard");
        expect(restored[0]?.brief).toBe("Contracts");

        yield* store.delete("swarm-persist", "worker-a");
        expect(yield* store.getAll("swarm-persist")).toEqual([]);
        expect(yield* store.getAll("swarm-other")).toHaveLength(1);

        yield* store.deleteAll("swarm-other");
        expect(yield* store.listAll()).toEqual([]);
      }).pipe(Effect.provide(makeDiskStoreLayer()));
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
