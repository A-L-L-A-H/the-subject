import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // taskos_waves - top-level work containers (W1, W2, W3)
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_waves (
      wave_id TEXT NOT NULL CHECK (wave_id IN ('W1', 'W2', 'W3')),
      name TEXT NOT NULL,
      description TEXT,
      spec_hash TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('planned', 'active', 'completed', 'archived')),
      metadata_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (wave_id)
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_waves_status
    ON taskos_waves(status)
  `;

  // taskos_tasks - atomic work units within a wave
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_tasks (
      task_id TEXT NOT NULL,
      wave_id TEXT NOT NULL CHECK (wave_id IN ('W1', 'W2', 'W3')),
      ordinal INTEGER NOT NULL CHECK (ordinal > 0),
      title TEXT NOT NULL,
      description TEXT,
      spec_ref TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'claimed', 'in_progress', 'verifying', 'completed', 'failed', 'cancelled')),
      assignee TEXT,
      dependencies_json TEXT NOT NULL DEFAULT '[]',
      estimated_duration_sec INTEGER CHECK (estimated_duration_sec >= 0),
      actual_duration_sec INTEGER CHECK (actual_duration_sec >= 0),
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (task_id),
      FOREIGN KEY (wave_id) REFERENCES taskos_waves(wave_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_tasks_wave_status
    ON taskos_tasks(wave_id, status)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_tasks_assignee
    ON taskos_tasks(assignee)
    WHERE assignee IS NOT NULL
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_tasks_ordinal
    ON taskos_tasks(wave_id, ordinal)
  `;

  // taskos_leases - atomic leases for task execution (ttlSec default 900)
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_leases (
      lease_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      agent_runtime TEXT NOT NULL,
      session_id TEXT NOT NULL,
      ttl_sec INTEGER NOT NULL DEFAULT 900 CHECK (ttl_sec BETWEEN 60 AND 3600),
      status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'released', 'renewed')),
      acquired_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      renewed_at TEXT,
      released_at TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (lease_id),
      FOREIGN KEY (task_id) REFERENCES taskos_tasks(task_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_taskos_leases_task_active
    ON taskos_leases(task_id)
    WHERE status = 'active'
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_leases_agent_expires
    ON taskos_leases(agent_id, expires_at)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_leases_status_expires
    ON taskos_leases(status, expires_at)
  `;

  // taskos_proofs - 14-step proof verification envelopes
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_proofs (
      proof_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      wave_id TEXT NOT NULL CHECK (wave_id IN ('W1', 'W2', 'W3')),
      steps_json TEXT NOT NULL,
      overall_result TEXT NOT NULL CHECK (overall_result IN ('pass', 'fail', 'in_progress')),
      started_at TEXT NOT NULL,
      completed_at TEXT,
      verifier_agent_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (proof_id),
      FOREIGN KEY (task_id) REFERENCES taskos_tasks(task_id) ON DELETE CASCADE,
      FOREIGN KEY (wave_id) REFERENCES taskos_waves(wave_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_proofs_task
    ON taskos_proofs(task_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_proofs_wave_result
    ON taskos_proofs(wave_id, overall_result)
  `;

  // taskos_episodes - episodic memory for agent activity recall
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_episodes (
      episode_id TEXT NOT NULL,
      wave_id TEXT NOT NULL CHECK (wave_id IN ('W1', 'W2', 'W3')),
      task_id TEXT,
      agent_id TEXT NOT NULL,
      agent_runtime TEXT NOT NULL,
      session_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN (
        'task_claim', 'task_start', 'task_complete', 'task_fail',
        'lease_acquire', 'lease_renew', 'lease_release',
        'proof_step', 'proof_complete',
        'observation', 'decision', 'error'
      )),
      payload_json TEXT NOT NULL,
      vector_json TEXT,
      timestamp TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (episode_id),
      FOREIGN KEY (wave_id) REFERENCES taskos_waves(wave_id) ON DELETE CASCADE,
      FOREIGN KEY (task_id) REFERENCES taskos_tasks(task_id) ON DELETE SET NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_episodes_wave_timestamp
    ON taskos_episodes(wave_id, timestamp DESC)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_episodes_task_kind
    ON taskos_episodes(task_id, kind)
    WHERE task_id IS NOT NULL
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_episodes_agent_timestamp
    ON taskos_episodes(agent_id, timestamp DESC)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_episodes_kind_timestamp
    ON taskos_episodes(kind, timestamp DESC)
  `;

  // taskos_kg_nodes - knowledge graph nodes
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_kg_nodes (
      node_id TEXT NOT NULL,
      wave_id TEXT NOT NULL CHECK (wave_id IN ('W1', 'W2', 'W3')),
      type TEXT NOT NULL CHECK (type IN (
        'task', 'wave', 'agent', 'spec', 'proof', 'episode',
        'concept', 'artifact', 'decision', 'error'
      )),
      label TEXT NOT NULL,
      properties_json TEXT NOT NULL DEFAULT '{}',
      embedding_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (node_id),
      FOREIGN KEY (wave_id) REFERENCES taskos_waves(wave_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_kg_nodes_wave_type
    ON taskos_kg_nodes(wave_id, type)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_kg_nodes_label
    ON taskos_kg_nodes(label)
  `;

  // taskos_kg_edges - knowledge graph edges
  yield* sql`
    CREATE TABLE IF NOT EXISTS taskos_kg_edges (
      edge_id TEXT NOT NULL,
      wave_id TEXT NOT NULL CHECK (wave_id IN ('W1', 'W2', 'W3')),
      source_node_id TEXT NOT NULL,
      target_node_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN (
        'depends_on', 'contains', 'produced_by', 'verifies',
        'references', 'causes', 'related_to', 'part_of',
        'derived_from', 'blocks'
      )),
      properties_json TEXT NOT NULL DEFAULT '{}',
      weight REAL NOT NULL CHECK (weight >= 0 AND weight <= 1),
      created_at TEXT NOT NULL,
      PRIMARY KEY (edge_id),
      FOREIGN KEY (wave_id) REFERENCES taskos_waves(wave_id) ON DELETE CASCADE,
      FOREIGN KEY (source_node_id) REFERENCES taskos_kg_nodes(node_id) ON DELETE CASCADE,
      FOREIGN KEY (target_node_id) REFERENCES taskos_kg_nodes(node_id) ON DELETE CASCADE
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_kg_edges_wave_type
    ON taskos_kg_edges(wave_id, type)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_kg_edges_source
    ON taskos_kg_edges(source_node_id)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_taskos_kg_edges_target
    ON taskos_kg_edges(target_node_id)
  `;

  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_taskos_kg_edges_unique
    ON taskos_kg_edges(source_node_id, target_node_id, type)
  `;

  // FTS5 virtual table for hybrid recall text search
  yield* sql`
    CREATE VIRTUAL TABLE IF NOT EXISTS taskos_recall_fts USING fts5(
      episode_id UNINDEXED,
      wave_id UNINDEXED,
      task_id UNINDEXED,
      agent_id UNINDEXED,
      kind UNINDEXED,
      payload_text,
      tags,
      content='taskos_episodes',
      content_rowid='rowid'
    )
  `;

  // Triggers to keep FTS5 in sync with taskos_episodes
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS taskos_episodes_ai AFTER INSERT ON taskos_episodes BEGIN
      INSERT INTO taskos_recall_fts(episode_id, wave_id, task_id, agent_id, kind, payload_text, tags)
      VALUES (
        new.episode_id,
        new.wave_id,
        COALESCE(new.task_id, ''),
        new.agent_id,
        new.kind,
        json_extract(new.payload_json, '$'),
        json_extract(new.tags_json, '$')
      );
    END
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS taskos_episodes_ad AFTER DELETE ON taskos_episodes BEGIN
      DELETE FROM taskos_recall_fts WHERE episode_id = old.episode_id;
    END
  `;

  yield* sql`
    CREATE TRIGGER IF NOT EXISTS taskos_episodes_au AFTER UPDATE ON taskos_episodes BEGIN
      DELETE FROM taskos_recall_fts WHERE episode_id = old.episode_id;
      INSERT INTO taskos_recall_fts(episode_id, wave_id, task_id, agent_id, kind, payload_text, tags)
      VALUES (
        new.episode_id,
        new.wave_id,
        COALESCE(new.task_id, ''),
        new.agent_id,
        new.kind,
        json_extract(new.payload_json, '$'),
        json_extract(new.tags_json, '$')
      );
    END
  `;

  // Trigger to maintain updated_at on kg_nodes
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS taskos_kg_nodes_au AFTER UPDATE ON taskos_kg_nodes BEGIN
      UPDATE taskos_kg_nodes SET updated_at = datetime('now') WHERE node_id = new.node_id;
    END
  `;
});
