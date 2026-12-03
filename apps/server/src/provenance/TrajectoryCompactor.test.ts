import { expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  TrajectoryError,
  compactTrajectory,
  reduceWalSnapshot,
  type TrajectoryEntry,
  type WalRecord,
} from "./TrajectoryCompactor.js";

const at = (seconds: number) =>
  DateTime.makeUnsafe(`2024-01-01T00:00:${String(seconds).padStart(2, "0")}Z`);

const entry = (index: number, kind: TrajectoryEntry["kind"] = "thought"): TrajectoryEntry => ({
  id: `e${index}`,
  kind,
  content: `step ${index}`,
  tokens: 10,
  occurredAt: at(index),
});

it.effect("compacts stale steps and preserves checkpoints", () =>
  Effect.gen(function* () {
    const entries = [entry(1), entry(2), entry(3, "checkpoint"), entry(4), entry(5, "result")];
    const compacted = yield* compactTrajectory(entries, { maxEntries: 4, maxTokens: 200, now: at(30) });
    expect(compacted.entries.some((candidate) => candidate.kind === "checkpoint")).toBe(true);
    expect(compacted.entries.map((candidate) => candidate.id)).toContain("e3");
    expect(compacted.entries.map((candidate) => candidate.id)).toContain("e5");
    expect(compacted.compactedCount).toBeGreaterThan(0);
    expect(compacted.reducedTokens).toBeGreaterThanOrEqual(0);
  }),
);

it.effect("returns an empty snapshot for an empty trajectory", () =>
  Effect.gen(function* () {
    expect(yield* compactTrajectory([])).toEqual({
      entries: [],
      compactedCount: 0,
      retainedTokens: 0,
      reducedTokens: 0,
    });
  }),
);

it.effect("replays WAL records by sequence and rejects gaps", () =>
  Effect.gen(function* () {
    const a = entry(1);
    const b = { ...entry(2), content: "updated" };
    const records: ReadonlyArray<WalRecord> = [
      { sequence: 2, entry: b },
      { sequence: 1, entry: a },
    ];
    const snapshot = yield* reduceWalSnapshot(records);
    expect(snapshot.map((candidate) => candidate.content)).toEqual(["step 1", "updated"]);
    const invalid = yield* reduceWalSnapshot([{ sequence: 3, entry: a }]).pipe(Effect.flip);
    expect(invalid).toBeInstanceOf(TrajectoryError);
    expect(invalid.reason).toBe("WalSequenceGap");
  }),
);
