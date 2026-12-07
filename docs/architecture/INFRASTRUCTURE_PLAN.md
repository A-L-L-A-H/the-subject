# INFRASTRUCTURE PLAN — The Subject (Prompt 05)

> **Operational Philosophy:** Zero mandatory hosted cloud backend. Compute, SQLite persistence, Git worktrees, and provider execution run directly on the operator's workstation, homelab container, or remote SSH/Tailscale node.

---

## 1. Supported Deployment Topologies

| Topology                                         | Packaging & Runtime                                                                                                                                    | State & Port Isolation                                                                                                                                  | Intended Operator                                            |
| :----------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------- |
| **Desktop Workstation (Primary)**                | Electron shell (`apps/desktop`) bundling UI + Node/Bun server runner; Windows NSIS (`The-Subject-*-x64.exe`), macOS, Linux                             | `%APPDATA%\thesubject`, `~/.thesubject`, `THESUBJECT_HOME`, `thesubject://`, `\\.\pipe\thesubject-app-*`; coexists safely with `The Subject (Beta).exe` | Daily local coding-agent supervision + optional host sharing |
| **Headless Self-Hosted Container**               | Multi-stage `Dockerfile` (`oven/bun:1-debian`), non-root user `thesubject` (`uid=1001`), `docker-compose.yml` (`ghcr.io/a-l-l-a-h/the-subject:latest`) | Mounted `VOLUME ["/data"]` (`THESUBJECT_HOME=/data`), port `${THESUBJECT_PORT:-3773}`, healthcheck `/health` (`30s` interval, `15s` start period)       | Always-on workstation / home-lab / cloud VPS host            |
| **Bare-Metal Server / CLI (`thesubject serve`)** | Bun `1.4.5` LTS (`apps/server/dist/bin.mjs`) or Vite+ workspace                                                                                        | Explicit `--base-dir` / `THESUBJECT_HOME`, loopback or LAN/Tailscale `--share` with 1-time `pairingUrl`                                                 | SSH remote dev boxes, CI/dev sandboxes                       |
| **Mobile Remote Controller**                     | React Native iOS/Android (`apps/mobile`)                                                                                                               | Zero local workspace truth; pairs via QR (`thesubject pair`) + Tailscale/LAN/Connect Relay                                                              | Remote monitoring, approvals, guest handoff sharing          |

---

## 2. Environment Separation, Storage & Networking

- **Single-Origin Dev & Prod Parity (`AGENTS.md`):** Vite dev proxies `/api`, `/ws`, `/oauth`, and `/.well-known` on a single origin (`VITE_HTTP_URL` / `VITE_WS_URL` MUST NOT be baked into builds so LAN/Tailscale browsers work everywhere).
- **Strict State Isolation:**
  - Development & testing environments ALWAYS copy test data into isolated temporary `THESUBJECT_HOME` folders (`never symlink` and `never touch ~/.subject/userdata`).
  - Optional derived corpus index `knowledge.sqlite` (`F9`) sits beside `statev2.sqlite`, while `F4` externalized `audit/YYYY-MM.jsonl` sits under `THESUBJECT_HOME/audit/` blocked from agent writes.
- **Networking & Port Allocation:**
  - Control plane HTTP/WS port: `3773` (overridable via `--port`).
  - `F1` Managed Worktree Dev Port Pool: `31000..49000` (4 contiguous ports per active isolated worktree, verified unused via socket probe prior to spawn).

---

## 3. CI/CD & Multi-OS Release Pipelines (`.github/workflows/`)

| Workflow              | Trigger                              | Verified Jobs & Scope                                                                                                                                                                           |
| :-------------------- | :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check.yml`           | Push / PR to `main`                  | Lint (`oxlint`), format (`vp fmt --check`), typecheck, scoped tests                                                                                                                             |
| `security.yml`        | Push / PR / Schedule                 | Dependency/secret/security scanning                                                                                                                                                             |
| `release.yml`         | Release / Manual `workflow_dispatch` | `ubuntu-latest` Bun server tarball (`SHA256SUMS.txt`) & GHCR Docker + parallel `release-desktop-win` (`windows-latest` NSIS `.exe` with `$PWD\node_modules\.bin` in `GITHUB_PATH`) -> `publish` |
| `desktop-release.yml` | Desktop tags / releases              | Multi-platform Electron packaging & auto-update metadata                                                                                                                                        |
| `mobile-build.yml`    | Mobile triggers                      | Native Android/iOS build pipelines                                                                                                                                                              |

---

## 4. Backup, Disaster Recovery & Cost Visibility

| Concern                           | Concrete Strategy                                                                                                                                                                     | Target / Constraint                                                                                                                                                    |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Database & Audit Backup**       | Pre-migration & pre-heal consistent snapshots via `VACUUM INTO`; standard host filesystem backup of `/data` (`THESUBJECT_HOME`) covers `statev2.sqlite` + `audit/*.jsonl` + `secrets` | **RPO:** Immediate on local commit (`WAL`); `<= 24h` for external volume snapshot backups. **RTO:** `< 60s` container restart / `4.28s` verified Bun server cold boot. |
| **Compute & Infrastructure Cost** | Self-hosted single-container / workstation compute (`\$0` mandatory vendor SaaS fees).                                                                                                | User pays only host hardware + chosen BYOS model subscriptions (`usage`).                                                                                              |
| **Token & API Cost Visibility**   | `usage/usageAggregation.ts` + `_chat.usage.tsx` + `F2` local AI offloading + `F6` per-thread/workflow Cost & Loop Circuit Breakers                                                    | Alerts at `80%` threshold; pauses cleanly at `100%` or 3x identical loop failures.                                                                                     |
