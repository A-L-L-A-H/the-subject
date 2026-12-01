# THIRD-PARTY INTEGRATION SPECIFICATION — The Subject (Prompt 06)

> **Honesty Rule:** Every external service below maps strictly to verified adapters in `packages/*` and `apps/server/src/`. Any integration requiring user-supplied API keys or external CLI binaries is marked **`BLOCKED / REQUIRES USER CREDENTIALS`** until configured by the operator—zero fake active connections.

---

## 1. Integration Summary Matrix

| Integration                                                                                          | Domain Owner                                                               | Verification Status on Local Build                                                              | Auth / Secret Config Placeholder                                     |
| :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| **Provider CLIs (`claude`, `codex`, `cursor`, `grok`, `kiro`, `muse`, `opencode`, `pi`, `fx`, ACP)** | `packages/provider-*`, `apps/server/src/provider/`                         | **Optional BYOS** (`Replay (dev)` active in tests; external CLIs require user login/keys)       | User OS login session / `${PROVIDER_API_KEY}` / `SecretResolver` ref |
| **GitHub / GitLab / Forgejo (`gh` CLI & Source Control Drivers)**                                    | `packages/source-control-*`, `apps/server/src/{sourceControl,pullRequest}` | **Requires User Forge Token / CLI Auth** (`source-control-testing` mocks used in CI)            | `${GIT_FORGE_TOKEN}` or local `gh` auth                              |
| **Cloud Speech & OpenRouter Voice**                                                                  | `apps/server/src/speech/` (`CloudSpeech.ts`)                               | **Requires User API Key** (local audio models remain offline alternative)                       | `${SPEECH_API_KEY}` / `${OPENROUTER_API_KEY}`                        |
| **OTLP Observability Exporter**                                                                      | `apps/server/src/http.ts` (`layerOtlpTracesProxyRoute`)                    | **Optional** (`204` no-op when unconfigured; active HTTP forward when `${OTLP_TRACES_URL}` set) | `${OTLP_TRACES_URL}`, `${OTLP_EXPORTER_HEADERS}`                     |
| **Tailscale / SSH Peer Transport**                                                                   | `packages/tailscale`, `packages/ssh`, `apps/server/src/peer/`              | **Requires Host Binary & User Tailnet/SSH Keys**                                                | Host `tailscale` CLI / `${SSH_KEY_PATH}`                             |
| **The Subject Connect Relay**                                                                        | `apps/server/src/cloud/`, `relay/`                                         | **External Service — Infrastructure Outside Repo** (protocol implemented locally)               | `${CONNECT_RELAY_URL}`, device approval proof                        |

---

## 2. Detailed Provider Contracts (13-Dimension Spec)

### 2.1 BYOS Coding-Agent Provider Adapters (`packages/provider-*` & `effect-acp`)

- **Purpose & Owner:** Execute coding-agent turns behind unified Effect stream interfaces (`packages/provider-core`, `apps/server/src/provider/`).
- **API Contract:** Local process stdio / JSON-RPC (`effect-acp`, `effect-codex-app-server`); outputs streamed via `orchestration-v2/assistantStreaming.ts` and `CommandOutputHub.ts`.
- **Authentication & Secret Placeholder:** User-owned BYOS CLI logins or secret references resolved strictly via `SecretResolver` (`providers:manage` scope required; `${PROVIDER_API_KEY}`).
- **Timeout, Retry & Backoff:** Turn supervision governed by `CircuitBreakerService` (`F6`, default `maxTurns=40`, `maxIdenticalFailures=3`); health/maintenance probes bounded per provider adapter.
- **Rate Limit & Failure Behavior:** Provider rate-limit or nonzero exit surfaces structured failure event -> `CircuitBreakerService` records streak -> human reset or `DEGRADED_LOCAL` fallback when permitted.
- **Webhook Signature / Deduplication:** N/A (pull/stdio streaming; command receipts deduplicated by `command_id`).
- **Monitoring & Sandbox Mode:** Monitored via `ProviderEventLoggers`, `usage/usageAggregation.ts`; automated tests run against scripted `Replay (dev)` / `provider-testing` harnesses with zero live paid API spend.
- **Data Sharing & Privacy Impact:** Only prompt context sent to the user's explicitly selected provider CLI; air-gapped workspace sensitivity (`F2` design) blocks remote provider selection.

### 2.2 Source Control Forges (`packages/source-control-{core,github,gitlab,forgejo}`)

- **Purpose & Owner:** Resolve repository identity, create/inspect PRs, cache diffs, check CI workflows (`apps/server/src/pullRequest/`).
- **API Contract:** Typed forge drivers + local `git` CLI (`GitVcsDriver`); read results cached in `PullRequestReadCache` & SQLite.
- **Authentication & Secret Placeholder:** Local forge CLI (`gh`, `glab`) or stored credential ref (`${GIT_FORGE_TOKEN}`).
- **Timeout, Retry, Rate Limit & Failure:** `SourceControlRateLimit.ts` tracks upstream quota headers; transient read errors return stale cached PR state or degrade without blocking local Git edits (`pullRequestsInvalidate` refreshes on demand).
- **Webhook Signature / Idempotency:** Git push operations isolate and re-verify repository hook digests before spawning (`04_environment-auth.md`).
- **Monitoring, Sandbox & Privacy:** Tested via `packages/source-control-testing`; PR summaries scrubbed via `SecretCheck.ts`.

### 2.3 Cloud Speech / OpenRouter (`apps/server/src/speech/CloudSpeech.ts`)

- **Purpose & Owner:** Optional cloud transcription/post-processing alongside local downloaded Whisper/speech models.
- **API Contract:** HTTP REST via `EnvironmentVoiceHttpApi` (`/api/voice/cloud/*`).
- **Authentication & Secret Placeholder:** User-supplied key (`${SPEECH_API_KEY}`, `${OPENROUTER_API_KEY}`) stored encrypted in local secret store; returns **unavailable/unconfigured** cleanly when absent.
- **Timeout, Retry, Failure & Privacy:** Bounded HTTP request timeout; falls back to user's local `/api/voice/transcribe` runtime if disabled; audio leaves workstation ONLY when cloud speech provider is explicitly selected by user.

### 2.4 OTLP Telemetry Proxy (`apps/server/src/http.ts:447-499`)

- **Purpose & Owner:** Collect browser OpenTelemetry spans into `BrowserTraceCollector` and forward asynchronously if configured.
- **API Contract:** `POST /api/observability/v1/traces` (`AuthOrchestrationOperateScope`).
- **Authentication & Secret Placeholder:** `${OTLP_TRACES_URL}`, `${OTLP_EXPORTER_HEADERS}`.
- **Timeout, Failure & Monitoring:** If `${OTLP_TRACES_URL}` is undefined, stores local browser records and returns `204` (`0` external egress); upstream failure returns `502` + warning log without affecting app stability; wrapped with `Effect.withTracerEnabled(false)` to stop feedback trace loops.

### 2.5 External Issue Trackers (`apps/server/src/issue/` — Deprecation Track)

- **Status:** Retained from upstream (`issue_tracker_accounts`, `issue_tracker_bindings`); flagged in [FEATURE_AUDIT.md](../product/FEATURE_AUDIT.md) for clean deprecation in Wave 4 because bidirectional PM tracker glue creates secret/API maintenance drag outside local-first coding orchestration.
