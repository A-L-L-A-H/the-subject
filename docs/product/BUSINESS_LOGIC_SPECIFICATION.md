# BUSINESS LOGIC SPECIFICATION — The Subject (Prompt 04)

> **Scope:** Rigorous operational contracts for 6 mission-critical systems combining verified runtime modules (`apps/server/src/*`, `packages/contracts`, `packages/intelligence`) and Prompt 04 proposals (`F1`–`F8`).  
> **Standard:** Every system specifies all **12 sections** including formal Mermaid state/flow diagrams.

---

## System 1 — Event-Sourced Thread, Turn & Worktree Provisioning (`orchestration-v2` + `git` + `F1`)

### 1.1 Preconditions

- Authenticated environment session with `thread:write` and `workspace:write` scopes.
- Target repository is registered in `KnownWorkspaces.ts` with valid `.git` metadata.
- Disk headroom > minimum safety threshold (`500 MB` default).

### 1.2 Inputs

- `threadCreateCommand`: `{ projectId, title, workspaceMode: "shared" | "isolated_worktree", baseBranch?, providerId, routingPolicyId?, envTemplatePath? }`
- `turnDispatchCommand`: `{ threadId, prompt, attachments?, policyProfileId }`

### 1.3 Processing Rules

1. Validate repository root is NOT `~/.subject/userdata` or host system root.
2. If `workspaceMode === "isolated_worktree"`, allocate deterministic branch name (`subject/<shortId>`) + contiguous port block (`port_base`, `port_count = 4`) via `F1 WorktreeRuntimeService` verifying `socket.listen()` availability on loopback.
3. Hydrate `.env.local` from template into worktree directory **only** after verifying `.gitignore` ignores it; inject `THESUBJECT_PORT_BASE` and `THESUBJECT_WORKTREE_ID`.
4. Emit immutable `ThreadCreated` & `WorktreeProvisioned` events to `orchestration-v2` journal before starting turn fiber.
5. Before dispatching `turnDispatchCommand`, resolve `F2` runtime routing + check `F6` circuit breaker is not `TRIPPED_PAUSED`.
6. Stream bounded diff/output deltas via `boundedSnapshotTransport.ts`; on turn end, write git checkpoint via `CheckpointStore.ts` + attach `F3 ProvenanceRef`.

### 1.4 Constraints

- One active mutating turn per `worktreeId` at a time (serialized turn lock).
- Maximum concurrent managed worktree slots configurable (default `12` per host to protect memory/FD limits).
- Port block leases expire automatically if `(pid, worktreePath)` verification fails twice in `diagnostics`.

### 1.5 Outputs

- Persisted event log entries + updated read projection in `statev2.sqlite`.
- Bound `preview` URL (mapped to `THESUBJECT_PORT_BASE`) + PTY session environment.
- Checkpoint commit/ref + `ProvenanceRef` record.

### 1.6 State Transitions

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> ProvisioningWorktree: threadCreateCommand
    ProvisioningWorktree --> Ready: leases_acquired
    ProvisioningWorktree --> ProvisionFailed: port_or_git_error
    Ready --> TurnRunning: turnDispatchCommand
    TurnRunning --> WaitingApproval: policy_escalate
    WaitingApproval --> TurnRunning: human_allow
    WaitingApproval --> Aborted: human_deny_or_timeout
    TurnRunning --> PausedBreaker: F6_circuit_tripped
    PausedBreaker --> TurnRunning: breaker_reset_by_user
    TurnRunning --> Checkpointing: agent_turn_complete
    Checkpointing --> Ready: checkpoint_and_provenance_saved
    Ready --> TearingDown: archive_or_delete
    TearingDown --> Archived: pids_stopped_and_ports_released
```

### 1.7 Validation Rules

- `port_base` MUST reside in unprivileged ephemeral pool (`31000..49000`) and collide with zero active leases in `worktree_runtime_leases`.
- `attachments` claimed via `AttachmentClaims.ts` MUST pass path canonicalization inside authorized staging dir.

### 1.8 Error Handling

- Worktree setup hook failure rolls back branch creation and immediately releases port leases (`compensating action`) so no half-provisioned slot lingers.

### 1.9 Permissions

- Enforced server-side via `CLIENT_GUARDED_RPC_SCOPES`; guests (`F8`) are unconditionally denied.

### 1.10 Audit Requirements

- Provisioning, setup hook command, teardown, and human overrides append signed entries to `F4` Audit Sink.

### 1.11 Edge Cases

- Host crash mid-turn: startup reconciler marks lingering `TurnRunning` fibers as `Interrupted`, verifies checkpoint integrity, and checks PID liveness before accepting new turns.

### 1.12 Contract / Module Mapping

- `apps/server/src/orchestration-v2/`, `apps/server/src/git/GitManager.ts`, `apps/server/src/checkpointing/CheckpointStore.ts`, `apps/server/src/workspace/KnownWorkspaces.ts`.

---

## System 2 — Policy-as-Code Permission Gate & Externalized Audit Sink (`policy` + `F4`)

### 2.1 Preconditions

- Host `THESUBJECT_HOME/audit/` directory initialized outside every project workspace with owner-only permissions (`0700` POSIX / ACL-restricted on Windows).
- Active `ManagedPolicy` loaded from server startup config.

### 2.2 Inputs

- `toolInvocation`: `{ threadId, actorType: "agent" | "user" | "workflow", toolKind: "shell" | "fs_write" | "fs_read" | "mcp" | "git_push", commandOrTarget, args, workingDir }`

### 2.3 Processing Rules

1. Canonicalize target paths (`fs.realpath` / normalized Windows casing).
2. **Hard Boundary Guard:** Reject unconditionally if `fs_write` or `shell` targets `THESUBJECT_HOME/audit/`, `~/.subject/userdata`, or credential keychains.
3. Evaluate rule stack in strict precedence order:
   - Tier 1: Server `ManagedPolicy` hard denies (`managedLimits.ts`, `managedSettings.ts`) — cannot be lowered.
   - Tier 2: Repository `.thesubject/policy.json` declarative rules.
   - Tier 3: Session ephemeral user grants.
   - Tier 4: Risk classifier (`low`, `medium`, `high`, `critical`).
4. Write `PRE_EXEC` record to `THESUBJECT_HOME/audit/YYYY-MM.jsonl` containing `prev_sha256` + `entry_sha256`.
5. If classification is `ALLOW`, dispatch tool and write `POST_EXEC` exit code/duration. If `ESCALATE`, suspend turn fiber and push prompt card (`KeycapHint` Y/N/D) across connected surfaces. If `DENY`, return structured refusal to agent and log `DENIED`.

### 2.4 Constraints

- Audit writes MUST fsync before allowing `critical` actions (`git_push`, `fs_delete_outside_worktree`, `network_egress_unlisted`).
- Secret values matching `SecretCheck.ts` patterns MUST be masked (`[REDACTED]`) prior to hashing/serialization.

### 2.5 Outputs

- Decision token (`ALLOW` | `DENY` | `ESCALATE`), immutable chained JSONL audit entry, and indexed `audit_index` mirror row.

### 2.6 State Transitions

```mermaid
flowchart TD
    A["Tool Invocation Received"] --> B{"Touches Audit Dir or Live Userdata?"}
    B -- Yes --> Z["HARD DENY & Security Alert"]
    B -- No --> C{"Server ManagedPolicy Deny?"}
    C -- Yes --> Z
    C -- No --> D{"Evaluate Repo .thesubject/policy.json & Risk Tier"}
    D -- "Low Risk / Explicit Allow" --> E["Append PRE_EXEC Hash-Chained Audit"]
    D -- "High / Critical or Unlisted" --> F["System-2 Escalate to User Surface"]
    F -- "Approved (Y)" --> E
    F -- "Denied (N) / Timeout" --> Z
    E --> G["Execute Tool in Workspace Scope"]
    G --> H["Append POST_EXEC Status & Sync Index"]
```

### 2.7 Validation Rules

- Repository `.thesubject/policy.json` must validate against strict Effect Schema; malformed JSON falls back immediately to safe default (`escalate` all writes/shells) with `StatusBanner` warning.

### 2.8 Error Handling

- If audit disk write fails (`ENOSPC` / I/O error): **fail-closed** on `medium`/`high`/`critical` executions; emit immediate diagnostic defect event.

### 2.9 Permissions

- Only authenticated `admin` local operator can approve `critical` escalations or export raw audit bundles; `guest` (`F8`) cannot approve or view full system audit trails.

### 2.10 Audit Requirements

- Every chain segment records `{ seq, timestampIso, actorId, threadId, toolKind, redactedCommand, decision, riskTier, prevSha256, entrySha256 }`.

### 2.11 Edge Cases

- Unattended scheduled workflow (`F5`) hits `ESCALATE`: instead of blocking forever, pause workflow run into `WaitingApproval` state, send push/UI notification, and enforce 24h expiry -> `TimedOutAborted`.

### 2.12 Contract / Module Mapping

- `apps/server/src/policy/ManagedPolicy.ts`, `apps/server/src/workspace/LayoutCommandApprovals.ts`, `apps/server/src/secrets/SecretCheck.ts`.

---

## System 3 — Local-First Argon2id Auth, Device Pairing & Ephemeral Guest Scoping (`auth` + `device` + `guest` + `F8`)

### 3.1 Preconditions

- Server booted with local Argon2id credential store in `THESUBJECT_HOME` (never Clerk/cloud SaaS).
- Server clock monotonic and TLS/Tailscale/localhost transport active.

### 3.2 Inputs

- Pairing exchange (`pair.tsx` / `thesubject pair`), DPoP-bound session refresh (`dpop.ts`), or Guest Pack creation (`F8`: `{ threadId, commitSha, scopes, ttlSeconds }`).

### 3.3 Processing Rules

1. **Operator Login:** Verify passphrase/credential via `Argon2id`; mint DPoP-bound access/refresh session stored hashed in `AuthSessions.ts`.
2. **Device QR Pairing:** Mint single-use time-limited pairing code in `AuthPairingLinks.ts`; first successful exchange binds device key in `AuthConnectDevices.ts` and burns pairing token atomically.
3. **Guest Handoff Pack (`F8`):** Run `SecretCheck.ts` over attached diff snapshot -> freeze immutable `bundle_digest` -> issue signed scoped token capped by `min(requestedTtl, policyMaxGuestTtl)`.
4. Every `/guest` request verifies signature, expiry, `revoked_at IS NULL`, and restricts RPC surface strictly to `FetchGuestPack` / `PostGuestComment` (if allowed).

### 3.4 Constraints

- Single-use pairing tokens expire in <= 10 minutes (`600s`).
- Guest packs CANNOT mutate git refs, invoke LLMs, open PTY terminals, or query sibling threads.

### 3.5 Outputs

- Verified device session (`AuthConnectDevices`), or read-only/comment-only signed Guest Handoff URL.

### 3.6 State Transitions

```mermaid
stateDiagram-v2
    [*] --> PairingTokenIssued: operator_runs_pair
    PairingTokenIssued --> DevicePaired: valid_dpop_exchange
    PairingTokenIssued --> Expired: ttl_elapsed
    DevicePaired --> Revoked: operator_revokes_device
    [*] --> GuestPackDraft: create_handoff_pack
    GuestPackDraft --> PackActive: secret_check_clean
    GuestPackDraft --> PackBlocked: unmasked_secret_detected
    PackActive --> PackRevoked: manual_revoke_or_ttl_expired
```

### 3.7 Validation Rules

- All tokens compared in constant time; pairing codes rejected on second redemption attempt.

### 3.8 Error Handling

- Expired/revoked guest links render deterministic Zine Riot `EmptyZineState` ("Link Expired or Revoked") without disclosing thread existence details.

### 3.9 Permissions

- Only paired `owner` device sessions can issue or revoke guest packs and manage devices.

### 3.10 Audit Requirements

- Log device pair attempts (success & failure), device revocations, guest pack mints, and any unauthorized guest RPC probes (`403`) into `F4` Audit Sink.

### 3.11 Edge Cases

- Mobile app switching from LAN IP to Tailscale MagicDNS mid-session re-authenticates seamlessly using same DPoP keypair in `AuthConnectDevices`.

### 3.12 Contract / Module Mapping

- `apps/server/src/auth/EnvironmentAuth.ts`, `dpop.ts`, `apps/server/src/persistence/Auth*.ts`, `apps/server/src/guest/GuestShareService.ts`, `apps/web/src/routes/{pair,connect,guest}.tsx`.

---

## System 4 — Moonwitness Hybrid AI Routing & Fallback State Machine (`packages/intelligence` + `F2`)

### 4.1 Preconditions

- One or more provider CLIs or `LocalAiRuntimeContract` endpoints registered in SQLite-backed `IntelligenceRegistry`.
- Workspace `sensitivity` tag resolved (`"standard" | "confidential" | "airgapped"`).

### 4.2 Inputs

- `routingRequest`: `{ taskKind: "primary_turn" | "title_gen" | "diff_summary" | "triage" | "research", requiredContextTokens, policy: AiRoutingPolicy, workspaceSensitivity }`

### 4.3 Processing Rules

1. Filter candidate runtimes by `contextWindow >= requiredContextTokens`.
2. If `workspaceSensitivity === "airgapped"` OR `policy.locality === "local"`, strip all remote cloud runtimes from candidate set immediately.
3. Rank remaining healthy runtimes: for auxiliary tasks (`title_gen`, `diff_summary`, `triage`) with `policy.preferLocal === true`, prioritize healthy local runtime meeting `maxLatencyMs`; otherwise evaluate `policy.fallbackOrder`.
4. Emit `AiRoutingDecision { runtimeId, locality, reason }` before dispatch.
5. On runtime probe failure, `429` quota exhaustion, or stream timeout before first token, advance atomically to next eligible candidate in `fallbackOrder` unless blocked by `airgapped`.

### 4.4 Constraints

- Loopback/Tailscale SSRF allowlist enforced on custom local `endpointUrl` values.
- Never silently downgrade an explicit user-locked frontier coding turn without emitting visible `StatusBanner` notice + telemetry.

### 4.5 Outputs

- Selected `LocalAiRuntimeContract` / provider target + persisted `AiRoutingDecision` trace.

### 4.6 State Transitions

```mermaid
flowchart TD
    R["Routing Request"] --> A{"Airgapped or Locality = Local?"}
    A -- Yes --> B["Filter Local Healthy Runtimes Only"]
    A -- No --> C["Evaluate fallbackOrder + ContextWindow"]
    B --> D{"Candidate Available?"}
    C --> D
    D -- No --> E["Fail Closed With Actionable Diagnostic"]
    D -- Yes --> F["Emit AiRoutingDecision & Dispatch"]
    F --> G{"Pre-Stream Timeout or Rate Limit?"}
    G -- No --> H["Stream Turn Output"]
    G -- Yes --> I{"Next Fallback Allowed?"}
    I -- Yes --> F
    I -- No --> E
```

### 4.7 Validation Rules

- Probe checks validate JSON schema / health endpoint with strict 1500ms connect timeout so slow endpoints never stall server boot.

### 4.8 Error Handling

- Zero eligible candidates returns typed `IntelligenceNoEligibleRuntimeError` triggering `StatusBanner` CTA (`Check Local Runtime` / `Review Routing Policy`).

### 4.9 Permissions

- Policy edits require authenticated `settings:write` device scope; per-thread model override adheres to `managedProviders.ts` ceiling.

### 4.10 Audit Requirements

- Record every `airgapped` rejection and automatic cloud/local fallback switch in `intelligence_routing_decisions` + `F4` Audit Sink for regulated tasks.

### 4.11 Edge Cases

- Local runtime crashes midway after yielding partial tokens -> do not blindly replay side-effecting tool calls; pause turn cleanly and offer retry from checkpoint.

### 4.12 Contract / Module Mapping

- `packages/intelligence/src/index.ts`, `apps/server/src/provider/`, `apps/server/src/textGeneration/`.

---

## System 5 — Cost, Quota & Infinite-Loop Circuit Breaker Engine (`usage` + `orchestration-v2` + `F6`)

### 4.1 Preconditions

- `CircuitBreakerPolicy` attached to thread or workflow run (`maxTurns`, `maxEstimatedCostUsd`, `maxConsecutiveIdenticalFailures`, `onTripAction: "pause" | "downgrade_local"`).

### 4.2 Inputs

- Turn telemetry stream: `{ threadId, toolCallSignatureHash, errorSignatureHash?, promptTokens, completionTokens, estimatedUsd }`.

### 4.3 Processing Rules

1. Increment cumulative turn/token/cost counters after every model step.
2. Compute `(toolName + normalizedArgs + failureCode)` fingerprint; increment `consecutive_identical_failures` on repeat failure, reset to `0` on novel progress or file checkpoint delta.
3. At `>= 80%` of any threshold, push soft `WARNING` milestone to active clients.
4. At `100%` of budget OR `consecutive_identical_failures >= maxConsecutiveIdenticalFailures` (default `3`):
   - **If `onTripAction === "downgrade_local"`** and `F2` offers healthy local runtime: transition `CLOSED -> DEGRADED_LOCAL`, notify UI, and grant bounded local recovery window (`max 2 turns`).
   - **Otherwise:** transition to `TRIPPED_PAUSED`, wait for active atomic file/git write to finish, save git checkpoint, halt further turn continuation.

### 4.4 Constraints

- Child subagents inherit parent thread's remaining budget slice (no unbounded fork amplification).

### 4.5 Outputs

- Updated breaker state (`CLOSED | DEGRADED_LOCAL | TRIPPED_PAUSED`), milestone notification, and saved recovery checkpoint.

### 4.6 State Transitions

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> WARNING_80PCT: usage_reaches_80_percent
    WARNING_80PCT --> DEGRADED_LOCAL: threshold_hit_and_local_fallback_ok
    WARNING_80PCT --> TRIPPED_PAUSED: threshold_or_loop_hit
    CLOSED --> TRIPPED_PAUSED: identical_failure_loop_3x
    DEGRADED_LOCAL --> TRIPPED_PAUSED: local_window_exhausted
    DEGRADED_LOCAL --> CLOSED: user_resets_breaker
    TRIPPED_PAUSED --> CLOSED: user_grants_extra_budget_or_resets
```

### 4.7 Validation Rules

- Threshold limits must be positive finite integers/floats (`maxConsecutiveIdenticalFailures >= 2`).

### 4.8 Error Handling

- When provider CLI hides exact token usage, apply deterministic fallback estimator (`ceil(bytes / 4)`) + strict `maxTurns` ceiling so breaker cannot be bypassed by missing metrics.

### 4.9 Permissions

- Only authenticated human operator (not the agent itself or an autonomous workflow) can reset a `TRIPPED_PAUSED` breaker.

### 4.10 Audit Requirements

- Log every trip event and human reset (`actorId`, `extraBudgetGranted`) to `F4` Audit Sink.

### 4.11 Edge Cases

- User manually fixes failing test inside integrated terminal while paused -> resetting breaker clears failure counter cleanly and resumes from latest checkpoint.

### 4.12 Contract / Module Mapping

- `apps/server/src/usage/usageAggregation.ts`, `apps/server/src/orchestration-v2/`, `apps/server/src/milestones/`, `apps/web/src/routes/_chat.usage.tsx`.

---

## System 6 — Unified Durable Automation & Audited Self-Healing Doctor (`workflows` + `scheduledTasks` + `diagnostics` + `F5` + `F7`)

### 6.1 Preconditions

- Consolidated automation definition persisted with trigger schema (`cron | manual | git_event`) + attached `CircuitBreakerPolicy` (`F6`).
- Host health probe (`thesubject doctor`) invoked via CLI or `_chat.settings` Diagnostics hub.

### 6.2 Inputs

- Automation trigger slot `{ definitionId, slotTimestampIso, idempotencyKey }` OR Doctor command `{ mode: "diagnose" | "dry_run_heal" | "execute_safe_heal", targetCategories }`.

### 6.3 Processing Rules

1. **Automation Execution (`F5`):**
   - Check `idempotencyKey` in `automation_runs`; discard duplicate wakeups.
   - Acquire `background/KeepAwake` assertion, execute step graph with step checkpoints in SQLite, enforce headless `F4` Policy (escalating `critical` ops to `WaitingApproval` rather than auto-running), and release `KeepAwake` in `finally`.
2. **Guided Doctor (`F7`):**
   - Run read-only checks (runtime, DB integrity/WAL size, `F1` port leases vs live PIDs, git worktrees vs dirty diff count, CLI binaries).
   - Classify each finding into `AUTO_SAFE` (WAL checkpoint, release dead-PID port lease, prune verified-clean missing git worktree admin dir, purge expired pairing links) vs `MANUAL_ONLY` (dirty worktree with uncommitted changes, active process mismatch, missing auth secrets).
   - In `--heal` mode: take pre-heal `statev2.sqlite` snapshot -> execute ONLY `AUTO_SAFE` actions -> append exact before/after record to `F4` Audit Sink.

### 6.4 Constraints

- **Process Safety Invariant (`AGENTS.md`):** Doctor MUST NEVER match or kill PIDs by name/substring; only PIDs explicitly recorded by Subject spawn registries or verified by port-owner + CWD equality.
- Never run repo-wide destructive cleanups silently on dirty user branches.

### 6.5 Outputs

- Durable `automation_runs` completion report OR structured Doctor diagnostic/heal report (`OK | WARN | FIXED | MANUAL_REQUIRED`).

### 6.6 State Transitions

```mermaid
flowchart TD
    D1["Trigger Doctor or Cron Slot"] --> D2{"Mode = Automation Run?"}
    D2 -- Yes --> A1{"Idempotency Key Already Executed?"}
    A1 -- Yes --> A2["Skip Duplicate Slot"]
    A1 -- No --> A3["Acquire KeepAwake + Run Steps Under F4/F6"]
    A3 --> A4["Save Step Checkpoints & Release KeepAwake"]
    D2 -- No --> H1["Run Read-Only Host & SQLite Probes"]
    H1 --> H2["Classify Findings: AUTO_SAFE vs MANUAL_ONLY"]
    H2 --> H3{"Heal Requested?"}
    H3 -- No --> H4["Render Dry-Run Diff Plan Only"]
    H3 -- Yes --> H5["Snapshot statev2.sqlite Metadata"]
    H5 --> H6["Execute AUTO_SAFE Repairs & Log to F4 Audit"]
```

### 6.7 Validation Rules

- Cron expressions validated at save time (`Schedule.ts`); heal plan requires non-empty verified probe snapshot < 60s old.

### 6.8 Error Handling

- Interrupted workflow step retries with exponential backoff up to `maxRetries`, then transitions to `DeadLettered` with `StatusBanner` notification; failed heal step aborts remaining repairs and surfaces rollback snapshot path.

### 6.9 Permissions

- Automation edits & `execute_safe_heal` require `admin` operator scope; read-only diagnostics available to authenticated local/desktop/mobile operator.

### 6.10 Audit Requirements

- Automation run starts/stops, retry counts, and every Doctor before/after repair action recorded in `F4` externalized audit log.

### 6.11 Edge Cases

- Laptop wakes from 12-hour sleep with 12 missed cron slots -> coalesce policy executes at most `1` latest slot instead of thundering-herd burst.

### 6.12 Contract / Module Mapping

- `apps/server/src/workflows/`, `apps/server/src/scheduledTasks/`, `apps/server/src/scheduling/`, `apps/server/src/background/`, `apps/server/src/diagnostics/`, `apps/server/src/persistence/DatabaseMaintenance.ts`.
