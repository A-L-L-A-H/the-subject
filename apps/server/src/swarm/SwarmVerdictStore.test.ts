import { IsoDateTime, NonNegativeInt, TrimmedNonEmptyString } from "@thesubject/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../persistence/Migrations.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as SwarmVerdictStore from "./SwarmVerdictStore.ts";

const makeVerdict = (
  overrides?: Partial<Parameters<SwarmVerdictStore.SwarmVerdictStore["Service"]["upsert"]>[0]>,
) => ({
  workerId: TrimmedNonEmptyString.make("worker-router-core"),
  round: NonNegativeInt.make(1),
  verdict: "UNBROKEN" as const,
  reviewerId: TrimmedNonEmptyString.make("reviewer-cross-family"),
  timestamp: IsoDateTime.make("2026-12-03T10:00:00.000Z"),
  ...overrides,
});

const makeDiskStoreLayer = (dbPath: string) =>
  Layer.provideMerge(
    SwarmVerdictStore.layer,
    Layer.provideMerge(
      Layer.effectDiscard(runMigrations()),
      NodeSqliteClient.layer({ filename: dbPath }),
    ),
  );

describe("SwarmVerdictStore", () => {
  it.effect("returns empty results when no verdicts exist", () =>
    Effect.gen(function* () {
      const store = yield* SwarmVerdictStore.SwarmVerdictStore;

      expect(Option.isNone(yield* store.get("worker-missing", 1))).toBe(true);
      expect(yield* store.getByWorker("worker-missing")).toEqual([]);
      expect(yield* store.getAll()).toEqual([]);
    }).pipe(
      Effect.provide(Layer.provideMerge(SwarmVerdictStore.layer, SqlitePersistence.layerMemory)),
    ),
  );

  it.effect(
    "persists verdicts keyed by (workerId, round) and treats duplicate writes idempotently",
    () =>
      Effect.gen(function* () {
        const store = yield* SwarmVerdictStore.SwarmVerdictStore;

        const round1 = makeVerdict({
          round: NonNegativeInt.make(1),
          verdict: "REJECT",
          reasoning: "Missing edge case",
          wave: "W4",
          modelTier: "tier-3",
        });
        const firstWrite = yield* store.upsert(round1);
        expect(firstWrite).toEqual(round1);

        // Duplicate write for the same (workerId, round) does not overwrite or duplicate rows.
        const duplicateRetry = yield* store.upsert(
          makeVerdict({
            round: NonNegativeInt.make(1),
            verdict: "UNBROKEN",
            reasoning: "Stale retry",
          }),
        );
        expect(duplicateRetry).toEqual(round1);

        const round2 = makeVerdict({
          round: NonNegativeInt.make(2),
          verdict: "UNBROKEN",
          timestamp: IsoDateTime.make("2026-12-03T10:05:00.000Z"),
          reasoning: "All blockers resolved",
        });
        yield* store.upsert(round2);

        const fetched = yield* store.get("worker-router-core", 1);
        expect(Option.isSome(fetched)).toBe(true);
        if (Option.isSome(fetched)) {
          expect(fetched.value).toEqual(round1);
        }

        const byWorker = yield* store.getByWorker("worker-router-core");
        expect(byWorker.map((entry) => entry.round)).toEqual([1, 2]);
        expect(byWorker.map((entry) => entry.verdict)).toEqual(["REJECT", "UNBROKEN"]);
      }).pipe(
        Effect.provide(Layer.provideMerge(SwarmVerdictStore.layer, SqlitePersistence.layerMemory)),
      ),
  );

  it.effect("filters getAll by swarmSessionId via swarm_assignments and bounds results", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const store = yield* SwarmVerdictStore.SwarmVerdictStore;

      yield* sql`
        INSERT INTO swarm_assignments (
          swarm_session_id, worker_id, assigned_at, updated_at
        )
        VALUES
          ('sess-a', 'w-a1', '2026-12-03T09:00:00.000Z', '2026-12-03T09:00:00.000Z'),
          ('sess-b', 'w-b1', '2026-12-03T09:00:00.000Z', '2026-12-03T09:00:00.000Z')
      `;

      yield* store.upsert(
        makeVerdict({
          workerId: TrimmedNonEmptyString.make("w-a1"),
          round: NonNegativeInt.make(1),
          timestamp: IsoDateTime.make("2026-12-03T09:01:00.000Z"),
        }),
      );
      yield* store.upsert(
        makeVerdict({
          workerId: TrimmedNonEmptyString.make("w-b1"),
          round: NonNegativeInt.make(1),
          verdict: "BLOCKED",
          timestamp: IsoDateTime.make("2026-12-03T09:02:00.000Z"),
        }),
      );

      const sessionA = yield* store.getAll("sess-a");
      expect(sessionA).toHaveLength(1);
      expect(sessionA[0]?.workerId).toBe("w-a1");

      const allBounded = yield* store.getAll(undefined, 1);
      expect(allBounded).toHaveLength(1);
      expect(allBounded[0]?.workerId).toBe("w-b1");
    }).pipe(
      Effect.provide(Layer.provideMerge(SwarmVerdictStore.layer, SqlitePersistence.layerMemory)),
    ),
  );

  it.effect("survives a cold database reopen", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "swarm-verdict-store-" });
        const dbPath = path.join(tempDir, "state.sqlite");

        const verdict = makeVerdict({
          workerId: TrimmedNonEmptyString.make("w-restart"),
          round: NonNegativeInt.make(1),
          verdict: "approve",
          reasoning: "Verified after restart",
        });

        yield* Effect.gen(function* () {
          const store = yield* SwarmVerdictStore.SwarmVerdictStore;
          yield* store.upsert(verdict);
        }).pipe(Effect.provide(makeDiskStoreLayer(dbPath)));

        const reloaded = yield* Effect.gen(function* () {
          const store = yield* SwarmVerdictStore.SwarmVerdictStore;
          return yield* store.getByWorker("w-restart");
        }).pipe(Effect.provide(makeDiskStoreLayer(dbPath)));

        expect(reloaded).toEqual([verdict]);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );
});
