import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import Migration128 from "../persistence/Migrations/128_SwarmRuntime.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SwarmAssignmentStore from "../persistence/SwarmAssignmentStore.ts";
import * as SwarmService from "./SwarmService.ts";
import * as SwarmVerdictStore from "./SwarmVerdictStore.ts";
import * as SwarmViolationStore from "./SwarmViolationStore.ts";

const makeMemoryLayer = () => {
  const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });
  const migrated = Layer.effectDiscard(Migration128).pipe(Layer.provideMerge(sqlite));
  const storeLayer = SwarmAssignmentStore.layer.pipe(Layer.provideMerge(migrated));
  return SwarmService.layer.pipe(Layer.provideMerge(storeLayer));
};

describe("SwarmService", () => {
  it.effect("returns truthful empty swimlanes and zero synthetic workers when store is empty", () =>
    Effect.gen(function* () {
      const swarm = yield* SwarmService.SwarmService;
      const state = yield* swarm.getState();

      expect(state.swimlanes).toHaveLength(3);
      expect(state.swimlanes.map((lane) => lane.wave)).toEqual(["W1", "W2", "W3"]);
      expect(state.swimlanes.every((lane) => lane.workers.length === 0)).toBe(true);
      expect(state.assignments).toEqual([]);
      expect(state.scopeRadar).toEqual({ nodes: [], violations: [] });
      expect(state.telegraphicEntries).toEqual([]);
      expect(state.telemetry.routerHealth).toBe("down");
    }).pipe(Effect.provide(makeMemoryLayer())),
  );

  it.effect(
    "preserves partial metadata without fabricating missing wave, modelTier, or verdicts",
    () =>
      Effect.gen(function* () {
        const swarm = yield* SwarmService.SwarmService;

        yield* swarm.addWorker({
          swarmSessionId: "swarm-1",
          workerId: "worker-partial",
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });

        yield* swarm.addWorker({
          swarmSessionId: "swarm-1",
          workerId: "worker-complete",
          commandId: "cmd-complete",
          name: "orchestrator-ops",
          role: "implementation",
          wave: "W2",
          modelTier: "tier-2",
          brief: "Wire SwarmService",
          ownerFiles: ["apps/server/src/swarm/SwarmService.ts"],
          state: "running",
          assignedAt: "2026-12-03T10:01:00.000Z",
          updatedAt: "2026-12-03T10:02:00.000Z",
        });

        const state = yield* swarm.getState();

        expect(state.assignments).toHaveLength(2);
        const partial = state.assignments?.find((item) => item.workerId === "worker-partial");
        expect(partial?.wave).toBeUndefined();
        expect(partial?.modelTier).toBeUndefined();
        expect(partial?.brief).toBeUndefined();

        expect(state.swimlanes.find((lane) => lane.wave === "W1")?.workers).toEqual([]);
        const w2Workers = state.swimlanes.find((lane) => lane.wave === "W2")?.workers ?? [];
        expect(w2Workers).toHaveLength(1);
        expect(w2Workers[0]?.id).toBe("worker-complete");
        expect(w2Workers[0]?.reviewStatus).toBeNull();
        expect(w2Workers[0]?.reviewRounds).toBe(0);
      }).pipe(Effect.provide(makeMemoryLayer())),
  );

  it.effect("persists assignments across cold SwarmService layer restarts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "subject-swarm-service-" });
      const dbPath = path.join(tempDir, "state.sqlite");
      const makeDiskLayer = () => {
        const sqlite = SqlitePersistence.layerFromPath(dbPath);
        const storeLayer = Layer.mergeAll(
          SwarmAssignmentStore.layer,
          SwarmVerdictStore.layer,
          SwarmViolationStore.layer,
        ).pipe(Layer.provideMerge(sqlite), Layer.provide(NodeServices.layer));
        return SwarmService.layer.pipe(Layer.provideMerge(storeLayer));
      };

      yield* Effect.gen(function* () {
        const swarm = yield* SwarmService.SwarmService;
        const verdictStore = yield* SwarmVerdictStore.SwarmVerdictStore;
        const violationStore = yield* SwarmViolationStore.SwarmViolationStore;
        yield* swarm.addWorker({
          swarmSessionId: "swarm-cold",
          workerId: "worker-cold-1",
          commandId: "cmd-cold-1",
          name: "router-core",
          role: "implementation",
          wave: "W1",
          modelTier: "tier-1",
          brief: "Cold restart assignment",
          ownerFiles: ["apps/server/src/swarm/SwarmService.ts"],
          state: "running",
          remoteEnvironmentId: "env-remote-1",
          remoteThreadId: "thread-remote-1",
          assignedAt: "2026-12-03T10:00:00.000Z",
          updatedAt: "2026-12-03T10:00:00.000Z",
        });
        yield* verdictStore.upsert({
          workerId: "worker-cold-1",
          round: 1,
          verdict: "approve",
          reviewerId: "reviewer-1",
          timestamp: "2026-12-03T10:05:00.000Z",
          reasoning: "Verified",
        });
        yield* violationStore.upsert({
          workerId: "worker-cold-1",
          filePath: "apps/server/src/forbidden.ts",
          ownerFiles: ["apps/server/src/swarm/SwarmService.ts"],
          violationType: "outside_owner_files",
          detectedAt: "2026-12-03T10:06:00.000Z",
          guardRunId: "guard-cold-1",
        });
      }).pipe(Effect.provide(makeDiskLayer()));

      yield* Effect.gen(function* () {
        const swarm = yield* SwarmService.SwarmService;
        const restored = yield* swarm.getState();

        expect(restored.assignments).toHaveLength(1);
        expect(restored.assignments?.[0]?.workerId).toBe("worker-cold-1");
        expect(restored.assignments?.[0]?.remoteEnvironmentId).toBe("env-remote-1");
        expect(restored.swimlanes[0]?.workers[0]?.id).toBe("worker-cold-1");
        expect(restored.verdicts).toHaveLength(1);
        expect(restored.verdicts?.[0]?.verdict).toBe("approve");
        expect(restored.violations).toHaveLength(1);
        expect(restored.violations?.[0]?.guardRunId).toBe("guard-cold-1");

        const reordered = yield* swarm.reorderWorker({
          workerId: "worker-cold-1",
          targetWave: "W3",
          targetIndex: 0,
        });
        expect(reordered.swimlanes[0]?.workers).toHaveLength(0);
        expect(reordered.swimlanes[2]?.workers[0]?.wave).toBe("W3");
      }).pipe(Effect.provide(makeDiskLayer()));
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
