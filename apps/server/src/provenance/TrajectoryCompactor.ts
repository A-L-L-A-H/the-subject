import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/** MIT hermes-agent-inspired trajectory compaction with WAL provenance replay. */

const DateTimeSchema = Schema.DateTimeUtc;

export const TrajectoryKind = Schema.Literals([
  "thought",
  "tool_call",
  "observation",
  "result",
  "checkpoint",
]);
export type TrajectoryKind = Schema.Schema.Type<typeof TrajectoryKind>;

export const TrajectoryEntry = Schema.Struct({
  id: Schema.String,
  kind: TrajectoryKind,
  content: Schema.String,
  tokens: Schema.Number,
  occurredAt: DateTimeSchema,
  checkpoint: Schema.optional(Schema.Boolean),
});
export type TrajectoryEntry = Schema.Schema.Type<typeof TrajectoryEntry>;

export const WalRecord = Schema.Struct({
  sequence: Schema.Number,
  entry: TrajectoryEntry,
});
export type WalRecord = Schema.Schema.Type<typeof WalRecord>;

export class TrajectoryError extends Schema.TaggedError<
  TrajectoryError,
  { readonly brand: unique symbol }
>()("TrajectoryError", {
  reason: Schema.String,
  detail: Schema.optional(Schema.String),
}) {
  override get message(): string {
    return this.detail ? `${this.reason}: ${this.detail}` : this.reason;
  }
}

export interface CompactedTrajectory {
  readonly entries: ReadonlyArray<TrajectoryEntry>;
  readonly compactedCount: number;
  readonly retainedTokens: number;
  readonly reducedTokens: number;
}

const importance = (entry: TrajectoryEntry): number => {
  if (entry.checkpoint || entry.kind === "checkpoint") return 3;
  if (entry.kind === "result") return 2;
  if (entry.kind === "tool_call") return 1;
  return 0;
};

/** Keeps checkpoints, results and recent steps; summarizes the pruned middle into one checkpoint. */
export const compactTrajectory = Effect.fn("TrajectoryCompactor.compact")(function* (
  entries: ReadonlyArray<TrajectoryEntry>,
  options: {
    readonly maxEntries?: number;
    readonly maxTokens?: number;
    readonly now?: DateTime.Utc;
  } = {},
) {
  const maxEntries = options.maxEntries ?? 8;
  const maxTokens = options.maxTokens ?? 4096;
  if (entries.length === 0) {
    return yield* Effect.succeed({
      entries: [],
      compactedCount: 0,
      retainedTokens: 0,
      reducedTokens: 0,
    } satisfies CompactedTrajectory);
  }
  const sorted = [...entries].sort(
    (a, b) => DateTime.Order(a.occurredAt, b.occurredAt) || a.id.localeCompare(b.id),
  );
  const kept: TrajectoryEntry[] = [];
  const overflow: TrajectoryEntry[] = [];
  let tokens = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    const entry = sorted[index]!;
    const isRecent = index >= sorted.length - Math.min(2, Math.ceil(maxEntries / 3));
    if (
      entry.checkpoint ||
      entry.kind === "checkpoint" ||
      isRecent ||
      tokens + entry.tokens <= maxTokens
    ) {
      kept.push(entry);
      tokens += entry.tokens;
      if (kept.length > maxEntries && !entry.checkpoint && entry.kind !== "checkpoint") {
        const removed = kept.shift()!;
        tokens -= removed.tokens;
        overflow.push(removed);
      }
    } else {
      overflow.push(entry);
    }
  }
  if (overflow.length > 0) {
    const now = options.now ?? (yield* DateTime.now);
    const summary = overflow
      .toSorted((a, b) => importance(b) - importance(a))
      .slice(0, 3)
      .map((entry) => `${entry.kind}:${entry.content}`)
      .join(" | ");
    const summaryEntry: TrajectoryEntry = {
      id: `compact-${DateTime.toEpochMillis(now)}-${overflow.length}`,
      kind: "checkpoint",
      content: `Compacted ${overflow.length} entries: ${summary}`,
      tokens: Math.min(
        256,
        overflow.reduce((sum, entry) => sum + entry.tokens, 0),
      ),
      occurredAt: now,
      checkpoint: true,
    };
    kept.unshift(summaryEntry);
    tokens += summaryEntry.tokens;
  }
  return yield* Effect.succeed({
    entries: kept,
    compactedCount: overflow.length,
    retainedTokens: tokens,
    reducedTokens: sorted.reduce((sum, entry) => sum + entry.tokens, 0) - tokens,
  } satisfies CompactedTrajectory);
});

/** WAL reducer: out-of-order records replay by sequence; later writes supersede earlier ones. */
export const reduceWalSnapshot = Effect.fn("TrajectoryCompactor.reduceWal")(function* (
  records: ReadonlyArray<WalRecord>,
) {
  const sorted = [...records].toSorted((a, b) => a.sequence - b.sequence);
  const byId = new Map<string, TrajectoryEntry>();
  for (let index = 0; index < sorted.length; index += 1) {
    const record = sorted[index]!;
    if (record.sequence !== index + 1) {
      return yield* new TrajectoryError({
        reason: "WalSequenceGap",
        detail: `expected ${index + 1}`,
      });
    }
    byId.set(record.entry.id, record.entry);
  }
  return yield* Effect.succeed([...byId.values()]);
});
