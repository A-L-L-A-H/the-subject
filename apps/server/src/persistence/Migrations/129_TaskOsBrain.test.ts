import * as NodeAssert from "node:assert/strict";
import { it } from "@effect/vitest";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import Migration129 from "./129_TaskOsBrain.ts";

it.effect(
  "129_TaskOsBrain creates the schema, constraints, indexes, and maintenance triggers",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      // Apply the migration directly: it is not yet included in the shared migration manifest.
      yield* Migration129;
      yield* Migration129;

      const tables = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name LIKE 'taskos_%'
      `;
      NodeAssert.deepStrictEqual(
        tables
          .map(({ name }) => name)
          .filter((name) => !name.startsWith("taskos_recall_fts_"))
          .sort(),
        [
          "taskos_episodes",
          "taskos_kg_edges",
          "taskos_kg_nodes",
          "taskos_leases",
          "taskos_proofs",
          "taskos_recall_fts",
          "taskos_tasks",
          "taskos_waves",
        ].sort(),
      );

      const taskColumns = yield* sql<{ readonly name: string }>`PRAGMA table_info(taskos_tasks)`;
      NodeAssert.deepStrictEqual(
        taskColumns.map(({ name }) => name),
        [
          "task_id",
          "wave_id",
          "ordinal",
          "title",
          "description",
          "spec_ref",
          "status",
          "assignee",
          "dependencies_json",
          "estimated_duration_sec",
          "actual_duration_sec",
          "created_at",
          "started_at",
          "completed_at",
          "metadata_json",
        ],
      );

      const indexes = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_taskos_%'
      `;
      const indexNames = new Set(indexes.map(({ name }) => name));
      for (const name of [
        "idx_taskos_waves_status",
        "idx_taskos_tasks_wave_status",
        "idx_taskos_tasks_assignee",
        "idx_taskos_tasks_ordinal",
        "idx_taskos_leases_task_active",
        "idx_taskos_episodes_wave_timestamp",
        "idx_taskos_kg_edges_unique",
      ]) {
        NodeAssert.ok(indexNames.has(name), `missing index ${name}`);
      }

      const triggers = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'taskos_%'
      `;
      NodeAssert.deepStrictEqual(
        triggers.map(({ name }) => name).sort(),
        [
          "taskos_episodes_ad",
          "taskos_episodes_ai",
          "taskos_episodes_au",
          "taskos_kg_nodes_au",
        ].sort(),
      );

      yield* sql`
        INSERT INTO taskos_waves (wave_id, name, spec_hash, started_at, status)
        VALUES ('W1', 'Wave One', 'spec-hash', '2026-01-01T00:00:00.000Z', 'active')
      `;
      yield* sql`
        INSERT INTO taskos_tasks (task_id, wave_id, ordinal, title, spec_ref, status, created_at)
        VALUES ('task-1', 'W1', 1, 'Task One', 'spec.md', 'pending', '2026-01-01T00:00:00.000Z')
      `;
      yield* sql`
        INSERT INTO taskos_leases (
          lease_id, task_id, agent_id, agent_runtime, session_id, status, acquired_at, expires_at
        ) VALUES (
          'lease-1', 'task-1', 'agent-1', 'runtime', 'session-1', 'active',
          '2026-01-01T00:00:00.000Z', '2026-01-01T00:15:00.000Z'
        )
      `;

      const duplicateActiveLease = sql`
        INSERT INTO taskos_leases (
          lease_id, task_id, agent_id, agent_runtime, session_id, status, acquired_at, expires_at
        ) VALUES (
          'lease-2', 'task-1', 'agent-2', 'runtime', 'session-2', 'active',
          '2026-01-01T00:01:00.000Z', '2026-01-01T00:16:00.000Z'
        )
      `;
      yield* Effect.flip(duplicateActiveLease);

      const invalidStatus = sql`
        INSERT INTO taskos_tasks (task_id, wave_id, ordinal, title, spec_ref, status, created_at)
        VALUES ('task-invalid', 'W1', 2, 'Invalid', 'spec.md', 'unknown', '2026-01-01T00:00:00.000Z')
      `;
      yield* Effect.flip(invalidStatus);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);
