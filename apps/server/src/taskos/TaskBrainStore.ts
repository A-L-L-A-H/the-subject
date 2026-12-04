/**
 * Task T02 - TaskBrainStore: Effect-native port of the MIT mw-taskos brain.
 * Hybrid FTS5 recall, 2-hop KG, blast radius, episodic memory, Merkle commitments.
 * Keys are deterministic under `thesubject/taskos/...`; timestamps use DateTime.
 * Persistence uses SqlClient tagged templates; digests use Effect's Digest service.
 */
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Statement from "effect/sql/Statement";

export const KEY_PREFIX = "thesubject/taskos" as const;

export const deterministicKey = (...parts: ReadonlyArray<string>): string =>
  `${KEY_PREFIX}/${parts.map((part) => encodeURIComponent(part)).join("/")}`;

export const episodeKey = (sessionId: string, seed: string): string =>
  deterministicKey("episode", sessionId, seed);

export const kgNodeKey = (wave: string, type: string, label: string): string =>
  deterministicKey("kg", "node", wave, type, label);

export const kgEdgeKey = (source: string, type: string, target: string): string =>
  deterministicKey("kg", "edge", source, type, target);

export const commitmentKey = (wave: string, kind: string, salt: string): string =>
  deterministicKey("commitment", wave, kind, salt);

export type EpisodeKind =
  | "task_claim"
  | "task_start"
  | "task_complete"
  | "task_fail"
  | "lease_acquire"
  | "lease_renew"
  | "lease_release"
  | "proof_step"
  | "proof_complete"
  | "observation"
  | "decision"
  | "error";

export interface Episode {
  readonly episodeId: string;
  readonly waveId: string;
  readonly taskId?: string | undefined;
  readonly agentId: string;
  readonly agentRuntime: string;
  readonly sessionId: string;
  readonly kind: EpisodeKind;
  readonly payload: unknown;
  readonly vector?: ReadonlyArray<number> | undefined;
  readonly timestamp: string;
  readonly tags: ReadonlyArray<string>;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface RecallHit {
  readonly episode: Episode;
  readonly score: number;
}

export interface KgNodeRecord {
  readonly nodeId: string;
  readonly waveId: string;
  readonly type: string;
  readonly label: string;
  readonly properties: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface KgEdgeRecord {
  readonly edgeId: string;
  readonly waveId: string;
  readonly sourceNodeId: string;
  readonly targetNodeId: string;
  readonly type: string;
  readonly weight: number;
}

export interface TwoHopResult {
  readonly origin: KgNodeRecord;
  readonly oneHop: ReadonlyArray<KgNodeRecord>;
  readonly twoHop: ReadonlyArray<{ readonly node: KgNodeRecord; readonly via: string }>;
}

export interface BlastRadiusResult {
  readonly rootIds: ReadonlyArray<string>;
  readonly affectedIds: ReadonlyArray<string>;
  readonly depths: Readonly<Record<string, number>>;
  readonly edgeIds: ReadonlyArray<string>;
}

export interface MerkleCommitment {
  readonly commitmentId: string;
  readonly waveId: string;
  readonly kind: string;
  readonly root: string;
  readonly leafCount: number;
  readonly committedAt: string;
}

export class TaskBrainStoreError extends Schema.TaggedError<
  TaskBrainStoreError,
  { readonly brand: unique symbol }
>()("TaskBrainStoreError", {
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

export interface TaskBrainStoreService {
  /** Hybrid FTS5 lexical recall fused with recency and importance. */
  readonly recall: (
    query: string,
    options?: {
      readonly waveId?: string | undefined;
      readonly limit?: number | undefined;
      readonly importance?: number | undefined;
    },
  ) => Effect.Effect<ReadonlyArray<RecallHit>, TaskBrainStoreError>;

  /** Record an episodic memory (FTS5 index maintained by migration triggers). */
  readonly recordEpisode: (
    input: Omit<Episode, "episodeId" | "timestamp"> & {
      readonly episodeId?: string | undefined;
      readonly timestamp?: string | undefined;
    },
  ) => Effect.Effect<Episode, TaskBrainStoreError>;

  /** Two-hop KG traversal from a node id, following edges in both directions. */
  readonly kgTwoHop: (
    nodeId: string,
    options?: {
      readonly edgeTypes?: ReadonlyArray<string> | undefined;
      readonly maxHops?: 1 | 2 | undefined;
    },
  ) => Effect.Effect<TwoHopResult, TaskBrainStoreError>;

  /** Blast radius over KG edges up to `maxDepth` hops. */
  readonly kgBlastRadius: (
    rootIds: ReadonlyArray<string>,
    options?: {
      readonly maxDepth?: number | undefined;
      readonly edgeTypes?: ReadonlyArray<string> | undefined;
    },
  ) => Effect.Effect<BlastRadiusResult, TaskBrainStoreError>;

  /** Consolidate episodes older than `cutoff` into a deterministic Merkle commitment. */
  readonly consolidate: (
    waveId: string,
    options?: { readonly cutoff?: string | undefined; readonly salt?: string | undefined },
  ) => Effect.Effect<MerkleCommitment, TaskBrainStoreError>;

  /** Compute a Merkle commitment over all rows of a 129_TaskOsBrain table. */
  readonly commitTable: (
    waveId: string,
    table: "taskos_episodes" | "taskos_kg_nodes" | "taskos_kg_edges" | "taskos_proofs",
    options?: { readonly salt?: string | undefined },
  ) => Effect.Effect<MerkleCommitment, TaskBrainStoreError>;
}

export class TaskBrainStore extends Context.Service<TaskBrainStore, TaskBrainStoreService>()(
  "thesubject/taskos/TaskBrainStore",
) {}

/** Pure helpers (exported for unit tests) */

/** Escape FTS5 query input so paths/punctuation can never produce syntax errors. */
export const sanitizeFtsQuery = (query: string): string => {
  // Parse preserving quoted phrases as single tokens
  const tokens: string[] = [];
  let current = "";
  let inQuote = false;
  let quoteChar = "";

  for (let i = 0; i < query.length; i++) {
    const char = query.charAt(i);
    if ((char === '"' || char === "'") && (i === 0 || query[i - 1] !== "\\")) {
      if (!inQuote) {
        inQuote = true;
        quoteChar = char;
      } else if (char === quoteChar) {
        inQuote = false;
        quoteChar = "";
      } else {
        current += char;
      }
    } else if (/\s/.test(char) && !inQuote) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += char;
    }
  }
  if (current.length > 0) tokens.push(current);

  // Remove FTS5 special chars from each token, then quote
  const sanitized = tokens
    .map((token) => token.replace(/["'*(){}[\]^~:+\-\\]/g, " "))
    .filter((token) => token.trim().length > 0);
  return sanitized.map((token) => `"${token}"`).join(" AND ");
};

/** Recency half-life decay combined with an explicit importance signal. */
export const recallScore = (
  timestamp: string,
  now: DateTime.DateTime,
  importance: number,
  lexicalScore: number,
  halfLifeDays = 14,
): number => {
  const ageMs = Math.max(0, DateTime.toDate(now).getTime() - Date.parse(timestamp));
  const recency = Math.pow(0.5, ageMs / (halfLifeDays * 86_400_000));
  return lexicalScore + recency * Math.max(0, Math.min(1, importance));
};

const safeJson = (value: string | null | undefined, fallback: unknown): unknown => {
  if (value === null || value === undefined) return fallback;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return fallback;
  }
};

const jsonText = (value: unknown): string => JSON.stringify(value ?? null);

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : String(value ?? ""));
const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));

const readNode = (row: Row): KgNodeRecord => ({
  nodeId: str(row.node_id),
  waveId: str(row.wave_id),
  type: str(row.type),
  label: str(row.label),
  properties: safeJson(str(row.properties_json), {}) as Record<string, unknown>,
  createdAt: str(row.created_at),
  updatedAt: str(row.updated_at),
});

const readEpisode = (row: Row): Episode => {
  const vector = safeJson(
    row.vector_json === null || row.vector_json === undefined ? null : str(row.vector_json),
    [],
  );
  return {
    episodeId: str(row.episode_id),
    waveId: str(row.wave_id),
    taskId: typeof row.task_id === "string" && row.task_id.length > 0 ? row.task_id : undefined,
    agentId: str(row.agent_id),
    agentRuntime: str(row.agent_runtime),
    sessionId: str(row.session_id),
    kind: str(row.kind) as EpisodeKind,
    payload: safeJson(str(row.payload_json), {}),
    vector: Array.isArray(vector) ? (vector as ReadonlyArray<number>) : undefined,
    timestamp: str(row.timestamp),
    tags: (safeJson(str(row.tags_json), []) as unknown[]).filter(
      (tag): tag is string => typeof tag === "string",
    ),
    metadata: (safeJson(str(row.metadata_json), {}) ?? {}) as Record<string, unknown>,
  };
};

/** Merkle commitment helpers */

const hashHex = (
  digest: Digest.Digest["Service"],
  parts: ReadonlyArray<string>,
): Effect.Effect<string> =>
  digest.digestHex(Digest.sha256, new TextEncoder().encode(parts.join("\u0000")));

/** Deterministic Merkle root over lexicographically-sorted leaf strings. */
export const merkleRoot = (
  digest: Digest.Digest["Service"],
  leaves: ReadonlyArray<string>,
): Effect.Effect<string> => {
  if (leaves.length === 0) return hashHex(digest, [KEY_PREFIX, "merkle", "empty"]);
  const sorted: Array<string> = [...leaves].sort();
  const next = (level: ReadonlyArray<string>): Effect.Effect<string> => {
    if (level.length === 1) return Effect.succeed(level[0]!);
    const pairs: Array<ReadonlyArray<string>> = [];
    for (let index = 0; index < level.length; index += 2) {
      pairs.push(
        index + 1 < level.length
          ? [level[index]!, level[index + 1]!]
          : [level[index]!, level[index]!],
      );
    }
    return Effect.flatMap(
      Effect.forEach(pairs, (pair) => hashHex(digest, [...pair])),
      next,
    );
  };
  return Effect.flatMap(
    Effect.forEach(sorted, (leaf) => hashHex(digest, [leaf])),
    next,
  );
};

const toStoreError = (operation: string, cause: unknown): TaskBrainStoreError =>
  new TaskBrainStoreError({
    reason: `${operation}: ${cause instanceof Error ? cause.message : String(cause)}`,
    cause,
  });

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;

  const queryRows = (
    operation: string,
    sqlText: string,
    params: ReadonlyArray<unknown>,
  ): Effect.Effect<ReadonlyArray<Row>, TaskBrainStoreError> =>
    sql
      .unsafe<Row>(sqlText, [...params])
      .pipe(Effect.mapError((cause) => toStoreError(operation, cause)));

  const commitFor = Effect.fn("TaskBrainStore.commitFor")(function* (
    waveId: string,
    kind: string,
    leaves: ReadonlyArray<string>,
    salt: string,
  ) {
    const committedAt = DateTime.formatIso(yield* DateTime.now);
    const root = yield* merkleRoot(
      digest,
      leaves.map((leaf) => `${salt}\u0000${leaf}`),
    );
    return {
      commitmentId: commitmentKey(waveId, kind, root.slice(0, 16)),
      waveId,
      kind,
      root,
      leafCount: leaves.length,
      committedAt,
    };
  });

  const recall: TaskBrainStoreService["recall"] = Effect.fn("TaskBrainStore.recall")(function* (
    query,
    options = {},
  ) {
    const limit = Math.max(1, Math.min(100, options.limit ?? 10));
    const importance = options.importance ?? 0.5;
    const fts = sanitizeFtsQuery(query);
    if (fts.length === 0) return [] as ReadonlyArray<RecallHit>;
    const now = yield* DateTime.now;
    const rows = yield* queryRows(
      "recall query failed",
      `SELECT e.*, bm25(taskos_recall_fts) AS lexical
       FROM taskos_recall_fts
       JOIN taskos_episodes e ON e.rowid = taskos_recall_fts.rowid
       WHERE taskos_recall_fts MATCH ? AND (? IS NULL OR e.wave_id = ?)
       ORDER BY lexical ASC LIMIT ?`,
      [fts, options.waveId ?? null, options.waveId ?? null, limit * 2],
    );
    return rows
      .map((row) => ({
        episode: readEpisode(row),
        score: recallScore(str(row.timestamp), now, importance, Math.max(0, -num(row.lexical))),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  });

  const recordEpisode: TaskBrainStoreService["recordEpisode"] = Effect.fn(
    "TaskBrainStore.recordEpisode",
  )(function* (input) {
    const timestamp = input.timestamp ?? DateTime.formatIso(yield* DateTime.now);
    const episodeId = input.episodeId ?? episodeKey(input.sessionId, `${timestamp}:${input.kind}`);
    const episode: Episode = { ...input, episodeId, timestamp };
    yield* sql`INSERT INTO taskos_episodes
        (episode_id, wave_id, task_id, agent_id, agent_runtime, session_id, kind,
         payload_json, vector_json, timestamp, tags_json, metadata_json)
        VALUES (${episode.episodeId}, ${episode.waveId}, ${episode.taskId ?? null},
          ${episode.agentId}, ${episode.agentRuntime}, ${episode.sessionId}, ${episode.kind},
          ${jsonText(episode.payload)}, ${episode.vector ? jsonText(episode.vector) : null},
          ${episode.timestamp}, ${jsonText(episode.tags)}, ${jsonText(episode.metadata)})
        ON CONFLICT(episode_id) DO UPDATE SET
          payload_json = excluded.payload_json, tags_json = excluded.tags_json,
          metadata_json = excluded.metadata_json`.pipe(
      Effect.mapError((cause) => toStoreError("recordEpisode failed", cause)),
    );
    return episode;
  });

  const neighborQuery = (types: ReadonlyArray<string>) =>
    `SELECT DISTINCT n.*, e.edge_id AS _via FROM taskos_kg_edges e
     JOIN taskos_kg_nodes n ON n.node_id = CASE WHEN e.source_node_id = ? THEN e.target_node_id ELSE e.source_node_id END
     WHERE (e.source_node_id = ? OR e.target_node_id = ?)
       AND (${types.length === 0 ? "1=1" : `e.type IN (${types.map(() => "?").join(",")})`})
       AND n.node_id <> ?
     ORDER BY n.node_id`;

  const kgTwoHop: TaskBrainStoreService["kgTwoHop"] = Effect.fn("TaskBrainStore.kgTwoHop")(
    function* (nodeId, options = {}) {
      const maxHops = options.maxHops ?? 2;
      const types = options.edgeTypes ?? [];
      const originRows = yield* queryRows(
        "kgTwoHop origin query failed",
        `SELECT * FROM taskos_kg_nodes WHERE node_id = ?`,
        [nodeId],
      );
      if (originRows.length === 0) {
        return yield* new TaskBrainStoreError({ reason: `KG node not found: ${nodeId}` });
      }
      const origin = readNode(originRows[0]!);
      const oneHopRows = yield* queryRows("kgTwoHop 1-hop query failed", neighborQuery(types), [
        nodeId,
        nodeId,
        nodeId,
        ...types,
        nodeId,
      ]);
      const oneHop = oneHopRows.map(readNode);
      if (maxHops < 2) return { origin, oneHop, twoHop: [] } as TwoHopResult;
      const seen = new Set<string>([nodeId, ...oneHop.map((node) => node.nodeId)]);
      const twoHop: Array<{ node: KgNodeRecord; via: string }> = [];
      for (const hop of oneHopRows) {
        const hopId = str(hop.node_id);
        const rows = yield* queryRows("kgTwoHop 2-hop query failed", neighborQuery(types), [
          hopId,
          hopId,
          hopId,
          ...types,
          hopId,
        ]);
        for (const row of rows) {
          const id = str(row.node_id);
          if (seen.has(id)) continue;
          seen.add(id);
          twoHop.push({ node: readNode(row), via: str(hop._via ?? hop.edge_id) });
        }
      }
      return { origin, oneHop, twoHop } as TwoHopResult;
    },
  );

  const kgBlastRadius: TaskBrainStoreService["kgBlastRadius"] = Effect.fn(
    "TaskBrainStore.kgBlastRadius",
  )(function* (rootIds, options = {}) {
    const maxDepth = Math.max(0, Math.min(10, options.maxDepth ?? 3));
    const types = options.edgeTypes ?? [];
    const depths: Record<string, number> = {};
    const edgeIds = new Set<string>();
    let frontier = [...new Set(rootIds)];
    for (const id of frontier) depths[id] = 0;
    for (let depth = 1; depth <= maxDepth; depth += 1) {
      const next: string[] = [];
      for (const nodeId of frontier) {
        const rows = yield* queryRows(
          "kgBlastRadius query failed",
          `SELECT e.edge_id, e.source_node_id, e.target_node_id FROM taskos_kg_edges e
             WHERE (e.source_node_id = ? OR e.target_node_id = ?)
               AND (${types.length === 0 ? "1=1" : `e.type IN (${types.map(() => "?").join(",")})`})`,
          [nodeId, nodeId, ...types],
        );
        for (const row of rows) {
          edgeIds.add(str(row.edge_id));
          const neighbor =
            str(row.source_node_id) === nodeId ? str(row.target_node_id) : str(row.source_node_id);
          if (depths[neighbor] === undefined) {
            depths[neighbor] = depth;
            next.push(neighbor);
          }
        }
      }
      frontier = next;
      if (frontier.length === 0) break;
    }
    return {
      rootIds: [...new Set(rootIds)],
      affectedIds: Object.keys(depths)
        .filter((id) => depths[id]! > 0)
        .sort(),
      depths,
      edgeIds: [...edgeIds].sort(),
    };
  });

  const consolidate: TaskBrainStoreService["consolidate"] = Effect.fn("TaskBrainStore.consolidate")(
    function* (waveId, options = {}) {
      const cutoff = options.cutoff ?? DateTime.formatIso(yield* DateTime.now);
      const salt = options.salt ?? KEY_PREFIX;
      const rows =
        yield* sql`SELECT * FROM taskos_episodes WHERE wave_id = ${waveId} AND timestamp < ${cutoff} ORDER BY episode_id`.pipe(
          Effect.mapError((cause) => toStoreError("consolidate query failed", cause)),
        );
      return yield* commitFor(
        waveId,
        "consolidation",
        rows.map((row) => jsonText(readEpisode(row as Row))),
        salt,
      );
    },
  );

  const commitTable: TaskBrainStoreService["commitTable"] = Effect.fn("TaskBrainStore.commitTable")(
    function* (waveId, table, options = {}) {
      const allowed: ReadonlyArray<string> = [
        "taskos_episodes",
        "taskos_kg_nodes",
        "taskos_kg_edges",
        "taskos_proofs",
      ];
      if (!allowed.includes(table)) {
        return yield* new TaskBrainStoreError({ reason: `unsupported table: ${table}` });
      }
      const salt = options.salt ?? KEY_PREFIX;
      const rows =
        yield* sql`SELECT * FROM ${Statement.identifier(table)} WHERE wave_id = ${waveId} ORDER BY 1`.pipe(
          Effect.mapError((cause) => toStoreError("commitTable query failed", cause)),
        );
      return yield* commitFor(
        waveId,
        table,
        rows.map((row) => JSON.stringify(row)),
        salt,
      );
    },
  );

  return {
    recall,
    recordEpisode,
    kgTwoHop,
    kgBlastRadius,
    consolidate,
    commitTable,
  } satisfies TaskBrainStoreService;
});

export const layer: Layer.Layer<TaskBrainStore, never, SqlClient.SqlClient | Digest.Digest> =
  Layer.effect(TaskBrainStore, make);
