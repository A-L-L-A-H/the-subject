# ENTITY RELATIONSHIP DIAGRAMS — The Subject (Prompt 05)

> **Notation:** `[CURRENT]` = verified existing SQLite tables in `apps/server/src/persistence/Migrations/`; `[TARGET F1..F9]` = Prompt 04/05 proposed additions; `[F9 SEPARATE DB]` = stored in sibling `knowledge.sqlite`.

---

## ERD 1 — Core Orchestration, Checkpointing, Worktree Runtime & Provenance

```mermaid
erDiagram
    projection_projects {
        TEXT project_id PK
        TEXT name
        TEXT root_path
    }
    orchestration_v2_projection_threads {
        TEXT thread_id PK
        TEXT project_id FK
        TEXT provider_instance_id
        TEXT worktree_path_key
        TEXT status
    }
    orchestration_v2_events {
        INTEGER sequence PK
        TEXT event_id UK
        TEXT thread_id FK
        TEXT command_id
        TEXT driver
        TEXT provider_instance_id
        TEXT payload_json
    }
    orchestration_v2_command_receipts {
        TEXT command_id PK
        TEXT thread_id
        TEXT status
        TEXT created_at
    }
    orchestration_v2_effect_outbox {
        TEXT effect_id PK
        TEXT command_id FK
        TEXT thread_id FK
        TEXT effect_type
        TEXT status
        INTEGER attempt_count
    }
    orchestration_v2_projection_runs {
        TEXT run_id PK
        TEXT thread_id FK
        INTEGER ordinal
        TEXT provider_instance_id
        TEXT status
    }
    orchestration_v2_projection_turn_items {
        TEXT turn_item_id PK
        TEXT thread_id FK
        TEXT run_id FK
        INTEGER ordinal
        TEXT payload_json
    }
    orchestration_v2_projection_checkpoints {
        TEXT checkpoint_id PK
        TEXT thread_id FK
        TEXT run_id FK
        TEXT git_ref
    }
    checkpoint_diff_blobs {
        TEXT diff_id PK
        TEXT checkpoint_id FK
        BLOB diff_payload
    }
    worktree_runtime_leases {
        TEXT worktree_id PK
        TEXT thread_id FK
        INTEGER port_base
        INTEGER port_count
        TEXT env_hash
        TEXT pid_manifest_json
        TEXT status
    }
    provenance_ledger {
        TEXT provenance_id PK
        TEXT thread_id FK
        TEXT checkpoint_id FK
        TEXT commit_sha
        TEXT runtime_id
        TEXT prompt_sha256
        TEXT mcp_refs_json
    }

    projection_projects ||--o{ orchestration_v2_projection_threads : owns
    orchestration_v2_projection_threads ||--o{ orchestration_v2_events : records
    orchestration_v2_projection_threads ||--o{ orchestration_v2_projection_runs : executes
    orchestration_v2_projection_threads ||--o{ orchestration_v2_effect_outbox : schedules
    orchestration_v2_command_receipts ||--o{ orchestration_v2_effect_outbox : triggers
    orchestration_v2_projection_runs ||--o{ orchestration_v2_projection_turn_items : emits
    orchestration_v2_projection_runs ||--o{ orchestration_v2_projection_checkpoints : snapshots
    orchestration_v2_projection_checkpoints ||--o{ checkpoint_diff_blobs : stores_diff
    orchestration_v2_projection_threads ||--o| worktree_runtime_leases : leases_runtime_F1
    orchestration_v2_projection_checkpoints ||--o{ provenance_ledger : anchors_F3
```

---

## ERD 2 — Identity, Device Pairing, Peer Mesh, Policy & Externalized Audit

```mermaid
erDiagram
    auth_sessions {
        TEXT session_id PK
        TEXT device_id FK
        TEXT token_hash UK
        TEXT scopes_json
        TEXT dpop_thumbprint
        TEXT expires_at
        TEXT revoked_at
    }
    auth_pairing_links {
        TEXT pairing_id PK
        TEXT token_hash UK
        TEXT granted_scopes_json
        TEXT expires_at
        TEXT consumed_at
    }
    auth_connect_devices {
        TEXT device_id PK
        TEXT label
        TEXT public_key_jwk
        TEXT approved_at
        TEXT revoked_at
    }
    peer_environment_links {
        TEXT link_id PK
        TEXT environment_id
        TEXT access_level
        TEXT last_error
    }
    layout_command_approvals {
        TEXT approval_id PK
        TEXT project_id
        TEXT command_sha256
        TEXT approved_by_session FK
    }
    guest_handoff_packs {
        TEXT pack_id PK
        TEXT thread_id FK
        TEXT token_hash UK
        TEXT scopes_json
        TEXT bundle_digest
        TEXT expires_at
        TEXT revoked_at
    }
    audit_index {
        INTEGER seq PK
        TEXT timestamp_iso
        TEXT actor_id
        TEXT thread_id
        TEXT tool_kind
        TEXT decision
        TEXT risk_tier
        TEXT entry_sha256 UK
    }

    auth_connect_devices ||--o{ auth_sessions : authenticates
    auth_sessions ||--o{ layout_command_approvals : authorizes
    auth_sessions ||--o{ audit_index : mirrors_external_jsonl_F4
    guest_handoff_packs }o--|| auth_sessions : issued_by_F8
```

---

## ERD 3 — Durable Automation (`F5`), Circuit Breakers (`F6`) & Moonwitness Intelligence (`F2`/`F9`)

```mermaid
erDiagram
    workflow_runs {
        TEXT run_id PK
        TEXT workflow
        TEXT idempotency_key
        TEXT status
        TEXT parent_run_id FK
        TEXT started_at
    }
    workflow_steps {
        TEXT run_id PK
        TEXT name PK
        TEXT kind
        TEXT status
        INTEGER attempts
        TEXT thread_id
        TEXT turn_id
    }
    workflow_waits {
        TEXT run_id PK
        TEXT name PK
        TEXT workflow
        TEXT key
        TEXT deadline
        TEXT signalled_at
    }
    workflow_triggers {
        TEXT trigger_id PK
        TEXT next_at
    }
    workflow_hooks {
        TEXT hook_id PK
        TEXT token
    }
    workflow_run_references {
        TEXT run_id PK
        TEXT kind PK
        TEXT key PK
        TEXT state
    }
    circuit_breaker_policies {
        TEXT policy_id PK
        TEXT scope_kind
        TEXT scope_id
        INTEGER max_turns
        REAL max_estimated_usd
        INTEGER max_identical_failures
        TEXT on_trip_action
    }
    circuit_breaker_events {
        TEXT event_id PK
        TEXT policy_id FK
        TEXT thread_id
        TEXT prev_state
        TEXT next_state
        TEXT reason
        TEXT created_at
    }
    intelligence_runtimes {
        TEXT runtime_id PK
        TEXT provider
        TEXT model_id
        TEXT endpoint_url
        INTEGER context_window
        TEXT health_status
    }
    intelligence_routing_policies {
        TEXT policy_id PK
        INTEGER prefer_local
        TEXT locality
        TEXT fallback_order_json
        INTEGER max_latency_ms
    }
    intelligence_routing_decisions {
        TEXT decision_id PK
        TEXT policy_id FK
        TEXT runtime_id FK
        TEXT locality
        TEXT reason
        TEXT created_at
    }
    corpus_documents {
        TEXT doc_id PK
        TEXT corpus_id
        TEXT path
        TEXT content_hash
        INTEGER byte_length
    }
    knowledge_records {
        TEXT record_id PK
        TEXT corpus_id
        TEXT title
        TEXT summary
        TEXT provenance_json
    }

    workflow_runs ||--o{ workflow_steps : executes
    workflow_runs ||--o{ workflow_waits : suspends_on
    workflow_runs ||--o{ workflow_run_references : touches
    workflow_runs }o--o| workflow_triggers : fired_by_F5
    circuit_breaker_policies ||--o{ circuit_breaker_events : trips_F6
    intelligence_routing_policies ||--o{ intelligence_routing_decisions : routes_F2
    intelligence_runtimes ||--o{ intelligence_routing_decisions : selected_by_F2
    corpus_documents ||--o{ knowledge_records : grounds_F9
```

---

## Structural Relationship Notes

- **Dual DB Topology for `F9`:** `corpus_documents`, `knowledge_records`, and FTS5 `corpus_fts` reside in optional sibling `knowledge.sqlite` (linked logically by `corpus_id` and `ProvenanceRef`) to keep `statev2.sqlite` fast and compact.
- **Consolidation Source:** Legacy `scheduled_tasks` and `scheduled_task_webhook_*` migrate forward into `workflow_triggers` / `workflow_hooks` / `workflow_runs` under `F5` before eventual archival (`MIGRATION_STRATEGY.md`).
