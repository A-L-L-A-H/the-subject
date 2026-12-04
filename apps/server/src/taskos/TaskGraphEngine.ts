import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { deterministicKey } from "./TaskBrainStore.ts";

export const dagNodeKey = (taskId: string): string => deterministicKey("dag", "node", taskId);
export const dagEdgeKey = (from: string, to: string): string =>
  deterministicKey("dag", "edge", from, to);

export interface WorkTask {
  readonly taskId: string;
  readonly waveId?: string | undefined;
  readonly title?: string | undefined;
  readonly ownerFiles: ReadonlyArray<string>;
  readonly dependsOn?: ReadonlyArray<string> | undefined;
  readonly blockedBy?: ReadonlyArray<string> | undefined;
  readonly status?: string | undefined;
  readonly priority?: number | undefined;
}

export interface DagNode {
  readonly key: string;
  readonly taskId: string;
  readonly waveId?: string | undefined;
  readonly ownerFiles: ReadonlyArray<string>;
  readonly parents: ReadonlyArray<string>;
  readonly children: ReadonlyArray<string>;
}

export interface WorkGraphDag {
  readonly nodes: Readonly<Record<string, DagNode>>;
  readonly roots: ReadonlyArray<string>;
  readonly leaves: ReadonlyArray<string>;
  /** Deterministic topological order (Kahn, ties broken by key). */
  readonly topologicalOrder: ReadonlyArray<string>;
  readonly cycleTaskIds: ReadonlyArray<string>;
}

/** Normalize a path for disjointness comparison (forward slashes, no leading ./). */
export const normalizeOwnerPath = (path: string): string =>
  path
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/{2,}/g, "/")
    .replace(/\/$/, "");

/**
 * A path is covered by a directory owner `d` when `p === d` or `p.startsWith(d + "/")`.
 * Owner-file disjointness holds iff no pair of owners overlaps in either direction.
 */
export const pathsOverlap = (a: string, b: string): boolean => {
  const left = normalizeOwnerPath(a);
  const right = normalizeOwnerPath(b);
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
};

export const tasksConflict = (a: WorkTask, b: WorkTask): boolean => {
  if (a.taskId === b.taskId) return true;
  return a.ownerFiles.some((left) => b.ownerFiles.some((right) => pathsOverlap(left, right)));
};

/**
 * Deterministic DAG construction. Edges are `dependsOn`/`blockedBy`-derived;
 * duplicate and self dependencies are ignored. All arrays are sorted.
 */
export const buildWorkGraphDag = (tasks: ReadonlyArray<WorkTask>): WorkGraphDag => {
  const mutableNodes = new Map<
    string,
    {
      key: string;
      taskId: string;
      waveId: string | undefined;
      ownerFiles: Array<string>;
      parents: Array<string>;
      children: Array<string>;
    }
  >();
  const byTaskId = new Map<string, string>();
  for (const task of tasks) {
    const key = dagNodeKey(task.taskId);
    byTaskId.set(task.taskId, key);
    mutableNodes.set(key, {
      key,
      taskId: task.taskId,
      waveId: task.waveId,
      ownerFiles: [...new Set(task.ownerFiles.map(normalizeOwnerPath))].sort(),
      parents: [],
      children: [],
    });
  }
  for (const task of tasks) {
    const key = byTaskId.get(task.taskId)!;
    const node = mutableNodes.get(key)!;
    const deps = [...new Set([...(task.dependsOn ?? []), ...(task.blockedBy ?? [])])];
    for (const dep of deps) {
      const parentKey = byTaskId.get(dep);
      if (parentKey === undefined || parentKey === key) continue;
      const parent = mutableNodes.get(parentKey)!;
      if (!node.parents.includes(parentKey)) node.parents.push(parentKey);
      if (!parent.children.includes(key)) parent.children.push(key);
    }
    node.parents.sort();
    node.children.sort();
  }
  const indegree = new Map<string, number>();
  for (const [key, node] of mutableNodes) indegree.set(key, node.parents.length);
  const ready = [...mutableNodes.keys()].filter((key) => indegree.get(key) === 0).sort();
  const topologicalOrder: Array<string> = [];
  while (ready.length > 0) {
    const key = ready.shift()!;
    topologicalOrder.push(key);
    for (const child of mutableNodes.get(key)!.children) {
      const remaining = (indegree.get(child) ?? 0) - 1;
      indegree.set(child, remaining);
      if (remaining === 0) {
        ready.push(child);
        ready.sort();
      }
    }
  }
  const nodes: Record<string, DagNode> = {};
  for (const [key, node] of mutableNodes) nodes[key] = node;
  const cycleTaskIds = Object.keys(nodes)
    .filter((key) => !topologicalOrder.includes(key))
    .map((key) => nodes[key]!.taskId)
    .sort();
  return {
    nodes,
    roots: Object.keys(nodes)
      .filter((key) => nodes[key]!.parents.length === 0)
      .sort(),
    leaves: Object.keys(nodes)
      .filter((key) => nodes[key]!.children.length === 0)
      .sort(),
    topologicalOrder,
    cycleTaskIds,
  };
};

export interface FrontierSelection {
  readonly frontier: ReadonlyArray<string>;
  readonly skipped: ReadonlyArray<string>;
  readonly conflicts: Readonly<Record<string, ReadonlyArray<string>>>;
}

/**
 * Select a maximal deterministic frontier: tasks with no unselected parents,
 * greedily accepted (priority-desc then key-asc) when their owner files are
 * disjoint from every already selected task.
 */
export const selectDisjointFrontier = (
  dag: WorkGraphDag,
  tasks: ReadonlyArray<WorkTask>,
  options?: { readonly excludeTaskIds?: ReadonlyArray<string> | undefined },
): FrontierSelection => {
  const taskById = new Map(tasks.map((task) => [task.taskId, task]));
  const excluded = new Set(options?.excludeTaskIds ?? []);
  const selected: Array<string> = [];
  const skipped: Array<string> = [];
  const conflicts: Record<string, ReadonlyArray<string>> = {};
  // remaining = nodes not excluded
  const remaining = new Set(
    Object.keys(dag.nodes).filter((key) => !excluded.has(dag.nodes[key]!.taskId)),
  );
  // A task is ready if ALL its parents are NOT in remaining (i.e., already completed/excluded).
  // Compute readiness ONCE based on initial state, not dynamically during selection.
  const readyKeys = new Set<string>();
  for (const key of remaining) {
    const node = dag.nodes[key]!;
    if (node.parents.every((parent) => !remaining.has(parent))) {
      readyKeys.add(key);
    }
  }
  // Sort ready tasks by deterministic key first, then priority-desc as tiebreaker
  const ordered = [...readyKeys].sort((a, b) => {
    const keyCompare = a.localeCompare(b);
    if (keyCompare !== 0) return keyCompare;
    const ta = taskById.get(dag.nodes[a]!.taskId);
    const tb = taskById.get(dag.nodes[b]!.taskId);
    return (tb?.priority ?? 0) - (ta?.priority ?? 0);
  });
  for (const key of ordered) {
    if (!remaining.has(key)) continue;
    const node = dag.nodes[key]!;
    const task = taskById.get(node.taskId);
    if (task === undefined) {
      skipped.push(node.taskId);
      continue;
    }
    const blockers = selected
      .map((selectedKey) => dag.nodes[selectedKey]!)
      .filter((other) => {
        const otherTask = taskById.get(other.taskId);
        return otherTask !== undefined && tasksConflict(task, otherTask);
      })
      .map((other) => other.taskId);
    if (blockers.length > 0) {
      conflicts[node.taskId] = blockers;
      skipped.push(node.taskId);
      continue;
    }
    selected.push(key);
    remaining.delete(key);
  }
  // Add non-ready tasks to skipped
  for (const key of remaining) {
    if (!readyKeys.has(key)) {
      skipped.push(dag.nodes[key]!.taskId);
    }
  }
  return {
    frontier: selected.map((key) => dag.nodes[key]!.taskId).sort(),
    skipped,
    conflicts,
  };
};

/** Deterministic commitment id for a work-graph revision. */
export const graphCommitmentKey = (
  dag: WorkGraphDag,
  now: DateTime.DateTime,
): Effect.Effect<string> =>
  Effect.succeed(
    deterministicKey(
      "dag",
      "commitment",
      DateTime.formatIso(now).slice(0, 19),
      String(dag.topologicalOrder.length),
      String(dag.cycleTaskIds.length),
    ),
  );
