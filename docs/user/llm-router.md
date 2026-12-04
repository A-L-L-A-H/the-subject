# LLM Router

The Subject includes a built-in LLM Router and OpenAI/Anthropic-compatible API gateway. It unifies your API keys, local runtimes (Ollama, LM Studio), and OAuth provider subscriptions behind one endpoint with automatic failover, KV-cache-aware routing, secret redaction, and per-key budgets.

## What the LLM Router does

- **Unified `/v1` gateway**: Exposes OpenAI Chat Completions (`POST /v1/chat/completions`), OpenAI Responses (`POST /v1/responses`), OpenAI Embeddings (`POST /v1/embeddings`), Anthropic Messages (`POST /v1/messages`), and model listing (`GET /v1/models`) on your Subject server.
- **Automatic `auto/*` routing**: Routes `auto/coding`, `auto/best`, `auto/fast`, `auto/cheap`, `auto/local`, and `auto/reasoning` across configured providers using latency, effective cost, KV-cache affinity, and verification outcomes.
- **Built-in `subject/*` models**: The Subject Agent's built-in aliases (`subject/coding`, `subject/fast`, `subject/reasoning`, `subject/local`) resolve to a detected Magpie local router's `group/*` and `auto/*` targets. When Magpie is running, auto-registration adds it as a local provider on startup. Set `THESUBJECT_DISABLE_LOCAL_ROUTER_AUTO_REGISTER=1` to opt out.
- **Multi-account failover and circuit breakers**: Balances across multiple credentials per provider, honors `Retry-After` and rate-limit reset headers, and automatically isolates failing accounts (`open` → `half-open` → `closed`).
- **Gateway intelligence**: Protects outbound prompts with reversible secret masking, screens untrusted tool output for prompt injection, deduplicates repeated file reads, and caches deterministic (`temperature: 0` or `seed`) non-streaming requests.

## Quick start

1. Open **Settings → LLM Router** (Desktop, Web, or Mobile).
2. Add at least one upstream provider or account (OpenAI-compatible, Anthropic, Gemini, Ollama, LM Studio, or an OAuth bridge) on Desktop or Web, then use **Test Connection** to verify model discovery.
3. Select **The Subject Agent** in a thread (which uses `subject/coding` by default) or point an external CLI tool at your gateway `/v1` URL with a Virtual API Key.

### Connecting external tools

Create a **Virtual API Key** (`sk-subj-...`) in **Settings → LLM Router** with optional model allowlists, RPM/TPM limits, and daily or monthly USD spend caps.

- **Server-mounted `/v1` endpoint**: Available on your Subject server URL (for example, `http://127.0.0.1:3773/v1` locally).
- **Dedicated loopback listener (optional)**: Off by default. Enable **Dedicated loopback listener** in **Settings → LLM Router** (default `127.0.0.1:20128`) or set `THESUBJECT_ROUTER_PORT` on the host if local tools require a dedicated loopback port.

Example environment variables for external clients:

```bash
# OpenAI-compatible clients
export OPENAI_BASE_URL="http://127.0.0.1:20128/v1"
export OPENAI_API_KEY="sk-subj-your-virtual-key"

# Anthropic-compatible clients
export ANTHROPIC_BASE_URL="http://127.0.0.1:20128"
export ANTHROPIC_API_KEY="sk-subj-your-virtual-key"
```

## Routing profiles, combos, and locality

- **`auto/*` aliases**:
  - `auto/coding` — balances verification pass history, KV-cache affinity, and reliability for coding turns.
  - `auto/best` — favors highest quality and reliability.
  - `auto/fast` — favors lowest latency.
  - `auto/cheap` — minimizes effective token cost while accounting for uncached prompt prefix penalties.
  - `auto/local` — selects only from local loopback providers.
  - `auto/reasoning` — favors reasoning-capable models.
- **`subject/*` built-in aliases** (resolved by the LLM Router at request time):
  - `subject/coding` → `group/never-stuck` — default model for The Subject Agent.
  - `subject/fast` → `auto/fast` — auxiliary/background model.
  - `subject/reasoning` → `auto/reasoning` — escalation model.
  - `subject/local` → `auto/local` — local-only routing.
- **Routing modes**: Set **Routing mode** to `local-first`, `local-only`, `hybrid`, `remote-first`, `remote-only`, or `airgapped` (which blocks any non-local upstream endpoint).
- **Combos**: Build named fallback chains (`priority-fallback`, `weighted`, `round-robin`, or `least-latency`) triggered on rate limits, daily quotas, billing errors, context overflow, auth failures, server errors, or timeouts.
- **Execution-truth bandit**: When The Subject Agent or external clients report verification pass/fail outcomes, the router updates per-repository, per-language scores so `auto/*` favors models that pass real checks on your codebase.

## Guardrails, compression, and caching

- **Secret Vault-Masking** (`off`, `audit`, `redact`, `block`): Default `redact`. Detects API keys, JWTs, cloud credentials, PEM private keys, and custom patterns before sending prompts upstream. When **Reversible secret redaction** is enabled, placeholders are restored inside downstream tool arguments so local commands continue to work without exposing secrets to logs or model providers.
- **Prompt-Injection Screener** (`off`, `warn`, `block`): Default `warn`. Inspects untrusted tool outputs for prompt-injection patterns.
- **Context Compression** (`off`, `lite`, `balanced`, `aggressive`): Default `balanced`. Prunes only the volatile tail of long histories and deduplicates superseded file reads while keeping frozen system/tool prefixes intact so upstream prompt caching stays effective.
- **Deterministic Response Cache**: Enabled by default for non-streaming requests with `temperature === 0` (or an explicit `seed`), plus `Idempotency-Key` deduplication.

## Behaviors that are easy to miss

- **Virtual keys are revealed once**: Raw `sk-subj-...` secrets are shown only immediately after creation; the host stores only a SHA-256 hash. Copy the key before dismissing the notice, or revoke and create a new one if lost.
- **Secrets bypass the response cache**: Any request where secret masking triggers skips the deterministic response cache so masked/placeholder values are never replayed across contexts.
- **Streaming and non-zero temperature bypass caching**: Streaming requests and completions with `temperature > 0` (without deterministic conditions) always hit an upstream provider.
- **Permission scopes on remote clients**: Viewing router status, metrics, and testing connections requires `orchestration:read`; toggling loopback, guardrails, cache, compression, or resetting circuit breakers requires `settings:write`; creating or revoking virtual keys and managing upstream credentials requires `providers:manage`.
- **Logs store metadata only**: Request logs record model, latency, token counts, cost estimates, cache hit status, and redaction flags—never raw prompt or response bodies.
