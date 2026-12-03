import { IsoDateTime, TrimmedNonEmptyString } from "@thesubject/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as GitHygieneGuard from "../git/GitHygieneGuard.ts";
import { runMigrations } from "../persistence/Migrations.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SwarmViolationStore from "./SwarmViolationStore.ts";

const makeViolation = (
  overrides?: Partial<Parameters<SwarmViolationStore.SwarmViolationStore["Service"]["upsert"]>[0]>,
) => ({
  workerId: TrimmedNonEmptyString.make("worker-router-core"),
  filePath: TrimmedNonEmptyString.make("apps/web/src/App.tsx"),
  ownerFiles: ["apps/server/src/swarm/SwarmViolationStore.ts"],
  violationType: "outside_owner_files" as const,
  detectedAt: IsoDateTime.make("2026-12-03T11:00:00.000Z"),
  guardRunId: TrimmedNonEmptyString.make("guard-run-1"),
  ...overrides,
});

const makeDiskStoreLayer = (dbPath: string) =>
  Layer.provideMerge(
    SwarmViolationStore.layer,
    Layer.provideMerge(
      Layer.effectDiscard(runMigrations()),
      NodeSqliteClient.layer({ filename: dbPath }),
    ),
  );

const guardWithMemoryStoreLayer = Layer.mergeAll(
  GitHygieneGuard.layer,
  Layer.provideMerge(SwarmViolationStore.layer, SqlitePersistence.layerMemory),
);

describe("SwarmViolationStore & GitHygieneGuard integration", () => {
  it.effect("returns empty results when no violations exist", () =>
    Effect.gen(function* () {
      const store = yield* SwarmViolationStore.SwarmViolationStore;

      expect(Option.isNone(yield* store.get("worker-none", "src/a.ts", "run-1"))).toBe(true);
      expect(yield* store.getByWorker("worker-none")).toEqual([]);
      expect(yield* store.getAll()).toEqual([]);
    }).pipe(
      Effect.provide(Layer.provideMerge(SwarmViolationStore.layer, SqlitePersistence.layerMemory)),
    ),
  );

  it.effect("persists violations keyed by (workerId, filePath, guardRunId) idempotently", () =>
    Effect.gen(function* () {
      const store = yield* SwarmViolationStore.SwarmViolationStore;

      const v1 = makeViolation({
        swarmSessionId: TrimmedNonEmptyString.make("sess-1"),
        wave: "W4",
      });
      const inserted = yield* store.upsert(v1);
      expect(inserted).toEqual(v1);

      // Duplicate write for the same composite key returns existing record without duplicating.
      const retried = yield* store.upsert(
        makeViolation({
          ownerFiles: ["different/scope.ts"],
          swarmSessionId: TrimmedNonEmptyString.make("sess-other"),
        }),
      );
      expect(retried).toEqual(v1);

      const v2 = makeViolation({
        filePath: TrimmedNonEmptyString.make("apps/mobile/src/App.tsx"),
        guardRunId: TrimmedNonEmptyString.make("guard-run-2"),
        swarmSessionId: TrimmedNonEmptyString.make("sess-2"),
      });
      yield* store.upsert(v2);

      expect(yield* store.getByWorker("worker-router-core")).toHaveLength(2);
      const session1 = yield* store.getAll("sess-1");
      expect(session1).toEqual([v1]);
      expect(yield* store.getAll(undefined, 1)).toHaveLength(1);
    }).pipe(
      Effect.provide(Layer.provideMerge(SwarmViolationStore.layer, SqlitePersistence.layerMemory)),
    ),
  );

  it.effect("records outside_owner_files violations emitted by GitHygieneGuard", () =>
    Effect.gen(function* () {
      const guard = yield* GitHygieneGuard.GitHygieneGuard;
      const store = yield* SwarmViolationStore.SwarmViolationStore;

      const clean = yield* guard.audit({
        paths: ["apps/server/src/swarm/SwarmViolationStore.ts"],
        ownerFiles: ["apps/server/src/swarm/**"],
        workerId: "worker-t08",
        guardRunId: "guard-clean",
        swarmSessionId: "sess-live",
        wave: "W4",
      });
      expect(clean.ok).toBe(true);
      expect(yield* store.getByWorker("worker-t08")).toEqual([]);

      const auditViolation = yield* guard.audit({
        paths: [
          "apps/server/src/swarm/SwarmViolationStore.ts",
          "apps\\web\\src\\pages\\SwarmDashboard.tsx",
        ],
        ownerFiles: ["apps/server/src/swarm/**"],
        workerId: "worker-t08",
        guardRunId: "guard-audit-1",
        swarmSessionId: "sess-live",
        wave: "W4",
        detectedAt: "2026-12-03T11:10:00.000Z",
      });
      expect(auditViolation.ok).toBe(false);

      const assertExit = yield* Effect.exit(
        guard.assertClean({
          paths: ["packages/contracts/src/swarm.ts"],
          ownerFiles: ["apps/server/src/swarm/**"],
          workerId: "worker-t08",
          guardRunId: "guard-assert-2",
          swarmSessionId: "sess-live",
          wave: "W4",
          detectedAt: "2026-12-03T11:11:00.000Z",
        }),
      );
      expect(Exit.isFailure(assertExit)).toBe(true);

      const persisted = yield* store.getByWorker("worker-t08");
      expect(persisted).toHaveLength(2);
      expect(persisted.map((row) => [row.filePath, row.guardRunId, row.violationType])).toEqual([
        ["packages/contracts/src/swarm.ts", "guard-assert-2", "outside_owner_files"],
        ["apps/web/src/pages/SwarmDashboard.tsx", "guard-audit-1", "outside_owner_files"],
      ]);
    }).pipe(Effect.provide(guardWithMemoryStoreLayer)),
  );

  it.effect("survives a cold database reopen", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "swarm-violation-store-" });
        const dbPath = path.join(tempDir, "state.sqlite");

        const violation = makeViolation({
          workerId: TrimmedNonEmptyString.make("w-cold"),
          guardRunId: TrimmedNonEmptyString.make("guard-cold-1"),
        });

        yield* Effect.gen(function* () {
          const store = yield* SwarmViolationStore.SwarmViolationStore;
          yield* store.upsert(violation);
        }).pipe(Effect.provide(makeDiskStoreLayer(dbPath)));

        const reloaded = yield* Effect.gen(function* () {
          const store = yield* SwarmViolationStore.SwarmViolationStore;
          return yield* store.getByWorker("w-cold");
        }).pipe(Effect.provide(makeDiskStoreLayer(dbPath)));

        expect(reloaded).toEqual([violation]);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );
});
