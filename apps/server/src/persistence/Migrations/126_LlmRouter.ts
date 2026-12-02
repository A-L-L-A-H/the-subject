import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      protocol TEXT NOT NULL CHECK (
        protocol IN (
          'openai-compatible',
          'anthropic',
          'gemini',
          'ollama',
          'lmstudio',
          'oauth-openai',
          'oauth-anthropic',
          'oauth-gemini',
          'oauth-copilot',
          'oauth-oidc'
        )
      ),
      base_url TEXT NOT NULL,
      locality TEXT NOT NULL CHECK (locality IN ('local', 'remote')),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      default_headers_json TEXT NOT NULL DEFAULT '{}',
      custom_models_json TEXT NOT NULL DEFAULT '[]',
      pricing_overrides_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_accounts (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      label TEXT NOT NULL,
      auth_type TEXT NOT NULL CHECK (auth_type IN ('api-key', 'oauth', 'none')),
      secret_key_ref TEXT,
      weight REAL NOT NULL DEFAULT 1 CHECK (weight >= 0),
      priority INTEGER NOT NULL DEFAULT 100 CHECK (priority >= 0),
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      circuit_state TEXT NOT NULL DEFAULT 'closed' CHECK (
        circuit_state IN ('closed', 'open', 'half-open')
      ),
      cooldown_until TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
      last_error_category TEXT CHECK (
        last_error_category IS NULL OR last_error_category IN (
          'transient_rpm',
          'daily_quota',
          'billing_exhausted',
          'context_overflow',
          'auth_error',
          'server_error'
        )
      ),
      quota_reset_at TEXT,
      ewma_latency_ms REAL NOT NULL DEFAULT 0 CHECK (ewma_latency_ms >= 0),
      ewma_success_rate REAL NOT NULL DEFAULT 1 CHECK (
        ewma_success_rate >= 0 AND ewma_success_rate <= 1
      ),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS llm_router_accounts_provider_idx
    ON llm_router_accounts(provider_id)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_combos (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      strategy TEXT NOT NULL CHECK (
        strategy IN ('priority-fallback', 'weighted', 'round-robin', 'least-latency')
      ),
      compression_preset TEXT NOT NULL CHECK (
        compression_preset IN ('off', 'lite', 'balanced', 'aggressive')
      ),
      fallback_on_json TEXT NOT NULL DEFAULT '[]',
      steps_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_virtual_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      allowed_models_json TEXT,
      rpm_limit INTEGER,
      tpm_limit INTEGER,
      daily_budget_usd REAL,
      monthly_budget_usd REAL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      expires_at TEXT,
      revoked_at TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_request_logs (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      request_model TEXT NOT NULL,
      resolved_model TEXT,
      provider_id TEXT,
      account_id TEXT,
      combo_id TEXT,
      virtual_key_id TEXT,
      protocol TEXT,
      status TEXT NOT NULL CHECK (status IN ('success', 'error', 'cached', 'blocked')),
      http_status INTEGER,
      error_category TEXT,
      latency_ms REAL NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cached_tokens INTEGER NOT NULL DEFAULT 0,
      tokens_saved_by_compression INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      cache_hit INTEGER NOT NULL DEFAULT 0 CHECK (cache_hit IN (0, 1)),
      fallback_attempts INTEGER NOT NULL DEFAULT 0,
      secrets_redacted_count INTEGER NOT NULL DEFAULT 0,
      prompt_injection_flagged INTEGER NOT NULL DEFAULT 0 CHECK (
        prompt_injection_flagged IN (0, 1)
      )
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS llm_router_request_logs_created_at_idx
    ON llm_router_request_logs(created_at DESC)
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS llm_router_request_logs_virtual_key_created_idx
    ON llm_router_request_logs(virtual_key_id, created_at DESC)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_response_cache (
      cache_key TEXT PRIMARY KEY,
      request_model TEXT NOT NULL,
      response_json TEXT NOT NULL,
      byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )
  `;

  yield* sql`
    CREATE INDEX IF NOT EXISTS llm_router_response_cache_expires_idx
    ON llm_router_response_cache(expires_at)
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS llm_router_truth_bandit (
      repo_key TEXT NOT NULL,
      language TEXT NOT NULL,
      task_kind TEXT NOT NULL,
      model_key TEXT NOT NULL,
      alpha REAL NOT NULL,
      beta REAL NOT NULL,
      ewma_score REAL NOT NULL,
      ewma_latency_ms REAL NOT NULL DEFAULT 0,
      ewma_retries REAL NOT NULL DEFAULT 0,
      observations INTEGER NOT NULL DEFAULT 0,
      passes INTEGER NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0,
      reverts INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (repo_key, language, task_kind, model_key)
    )
  `;
});
