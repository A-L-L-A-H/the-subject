# SECURITY & PRIVACY ARCHITECTURE — The Subject (Prompt 05)

> **Security Model Source:** Grounded in [SECURITY.md](../../SECURITY.md) & [docs/internals/04_environment-auth.md](../internals/04_environment-auth.md), extended with Prompt 04 guardrails (`F4` Externalized Audit Sink + Policy-as-Code, `F2` Airgapped Boundary, `F8` Scoped Guest Packs).  
> **Zero-Secrets Rule:** All environment keys below are symbolic configuration placeholders—no real credentials exist anywhere in this specification.

---

## 1. Trust Boundaries & Verified Principals

```mermaid
flowchart TD
    EXT["Untrusted Port Caller / Preview Content / Markdown"] -->|"Descriptor & OAuth Only (Sandbox/CSP)"| EDGE["HTTP + /ws + /mcp + /guest"]
    OP["Full-Scope Client (Desktop / Paired Phone / CLI)"] -->|"Argon2id + DPoP + WS Ticket"| EDGE
    NARROW["Narrow Scoped Client / MCP Client"] -->|"Narrowed Scopes / PKCE /mcp Only"| EDGE
    GUEST["Guest Handoff Viewer (F8)"] -->|"Signed HMAC Pack (No SessionStore)"| EDGE
    PEER["Linked Peer (thesubject-peer-link)"] -->|"linkOrigin + Mode Ceiling"| EDGE
    EDGE --> GATE["RpcAuthorization + ManagedPolicy > Repo Policy > Session (F4)"]
    GATE --> ENG["Pure Orchestrator + Execution Workers"]
    ENG -->|"Workspace Root Write Containment"| REPO["Authorized Project / Worktree Paths"]
    GATE -->|"Fail-Closed Pre-Exec SHA-256 Chain"| AUD["Isolated THESUBJECT_HOME/audit/*.jsonl (No Agent Write Access)"]
    ENG -.->|"HARD BLOCKED"| PROTECTED["~/.subject/userdata + THESUBJECT_HOME/audit + Keychains"]
```

An **environment** runs as its OS user intentionally (not a container sandbox for the primary developer account). Security enforces **who obtains a session, strict privilege narrowing, mode/policy ceilings, credential hygiene, and tamper-resistant accountability**.

---

## 2. STRIDE Threat Model & Mitigations

| Threat                     | Attack Scenario                                                                                                                             | Control / Mitigation in Architecture                                                                                                                                                                                 | Evidence / Proposal                                           |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| **Spoofing**               | Stolen bearer token replayed from another device; relay impersonation                                                                       | `DPoP` key-bound proofs (fail closed on bad proof—never fall back to bearer); device key approval on Connect relay; single-use pairing burn                                                                          | `auth/dpop.ts`, `auth/EnvironmentAuth.ts`                     |
| **Tampering**              | Prompt-injected agent alters local logs or repo `.git/hooks/pre-push` before PR push                                                        | `F4` externalized hash-chained JSONL under `THESUBJECT_HOME/audit/` blocked from agent writes; Git push hooks re-read & digest-verified inside isolated `push-hooks` dir outside checkout (`04_environment-auth.md`) | `F4 AuditSinkService`, `GitVcsDriver`                         |
| **Repudiation**            | Disputed origin of autonomous shell runs or AI commits                                                                                      | Every privileged call logs hashed `PRE_EXEC`/`POST_EXEC` entries; `F3` links checkpoints/commits to `ProvenanceRef`                                                                                                  | `F3`, `F4`, `thesubject audit verify`                         |
| **Info Disclosure**        | Secrets leaked in guest links (`F8`), Git trailers (`F3`), logs, or `/api` errors; SSRF probing localhost/LAN via local AI endpoints (`F2`) | `SecretCheck.ts` masks secrets before audit/guest/PR export; `/mcp` rejects non-`/mcp`; `Signed Asset URLs` verify device+inode; `F2` loopback/Tailscale allowlist + `airgapped` egress block                        | `secrets/SecretCheck.ts`, `assets/AssetAccess.ts`, `F2`, `F8` |
| **Denial of Service**      | Unbounded tool retry loops burn BYOS quotas or flood `statev2.sqlite` WAL                                                                   | `F6` Circuit Breaker trips at 3 identical failures or budget ceiling; `CommandOutputHub` keeps raw stdout out of SQLite                                                                                              | `F6 CircuitBreakerService`, `CommandOutputHub.ts`             |
| **Elevation of Privilege** | Narrow/Guest/`mcp-client`/Subagent widens scopes or approves own layout commands                                                            | Narrow-only token exchange; `McpToolAccess.ts`; lint rule `thesubject/no-layout-command-approval-writes` locks `TaskFolders` approvals to client RPC only; `ManagedPolicy` hard denials un-overridable               | `RpcAuthorization.ts`, `policy/ManagedPolicy.ts`, `F4`        |

---

## 3. Authentication, RBAC / Scopes & Policy Precedence

1. **Non-Standard Principals Remain Non-Sessions:**
   - **Guest Links (`F8`):** HMAC tokens scoped strictly to one `(threadId, snapshotCommitSha, scopes, expiresAt <= 7d)`. Rejected unconditionally by `/ws`, `/mcp`, and terminal routes. Revoking the share invalidates all tokens immediately.
   - **MCP External Agents (`mcp-client`):** OAuth PKCE on `/mcp` only; zero access elsewhere.
   - **Webhooks (`F5`):** Per-task signed secret (`webhook_hooks.token`) authorizes firing that single task only with untrusted input validation.
2. **Policy Evaluation Stack (`F4`):**
   $$\text{Effective Verdict} = \text{ManagedPolicy Hard Deny} \succ \text{Protected Path Guard} \succ \text{Repo } \texttt{.thesubject/policy.json} \succ \text{Session Grant} \succ \text{Risk Classifier}$$
   Malformed repo `.thesubject/policy.json` falls back cleanly to safe `escalate` mode with a `StatusBanner` alert.

---

## 4. Secrets, Safe File Handling & Data Privacy

- **Configuration Placeholders Only:** Runtime configuration consumes placeholders via isolated local OS stores / env config (`${THESUBJECT_HOME}`, `${THESUBJECT_DEV_AUTH_TOKEN}` dev-only admin, `${PROVIDER_API_KEY}`, `${GIT_FORGE_TOKEN}`, `${WEBHOOK_SIGNING_SECRET}`)—never hardcoded in bundles or committed to `.thesubject/policy.json`.
- **Secret Ref Access (`providers:manage`):** Resolving named secret-provider references requires `providers:manage` on top of the RPC's base scope (`04_environment-auth.md`).
- **Workspace Write Containment (`WorkspaceFileSystem.ts`):** `filesystem:read` intentionally follows OS user read scope; all writes remain strictly contained inside canonical project/worktree roots (symlinks resolved) and block `~/.subject/userdata` and `THESUBJECT_HOME/audit/`.
- **Client XSS / IPC Sandbox:** Untrusted rendered markdown, HTML previews, and agent output render isolated from Electron preload/Node/IPC.
- **Data Minimization & Opt-Out Privacy:** Local telemetry stays local by default; optional product analytics (`AnalyticsService.ts`) strictly omit code, prompts, paths, and credentials and obey opt-out switches.

---

## 5. Externalized Audit Verification & Incident Response

- **Cryptographic Verification:** Operators run `thesubject audit verify` (or click Verify in Governance hub) to recompute SHA-256 links across `THESUBJECT_HOME/audit/*.jsonl`.
- **Immediate Containment Playbook:**
  1. **Revoke All / Device / Guest (`access:write`):** Revokes all `auth_sessions`, `auth_connect_devices`, or `guest_handoff_packs` instantaneously (Connect, CLI, and Desktop sessions do not self-renew past revocation).
  2. **Export Forensic Pack (`F4`):** `thesubject audit export --format json --since <ts>` produces redacted execution evidence for review.
  3. **Rotate Provider / Webhook Credentials:** Replace compromised BYOS keys or rotate `workflow_hooks` tokens cleanly without losing thread history.
