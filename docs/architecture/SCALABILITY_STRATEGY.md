# SCALABILITY STRATEGY — The Subject (Prompt 05)

> **Evidence Discipline:** Only benchmarks verified in repo runs (`4.28s` cold Bun `/health` boot after `HeapAttribution.ts` fix, `transferBudgetV2` wire contract gates) are stated as proven. **Worktree concurrency limits and `F1`–`F9` load envelopes below are explicit engineering hypotheses until measured with the repo's benchmark harnesses.**

---

## 1. Workload Profile & Capacity Assumptions _(Assumptions Pending Load Test)_

| Workload Profile               | Connected Clients (Hypothesis)         | Parallel Worktrees (Hypothesis) | Active / Historical Threads  | Expected Memory / I/O Shape                                                            |
| :----------------------------- | :------------------------------------- | :------------------------------ | :--------------------------- | :------------------------------------------------------------------------------------- |
| **Solo Workstation (Typical)** | 1–3 (`Desktop` + `Mobile` + `Browser`) | 1–4 active worktrees            | 10–30 active / 200 archived  | Low SQLite write rate; bursty git diffs & terminal streams                             |
| **Power Operator / CI Box**    | 3–5 clients + 1–2 Peer Links           | 5–12 active worktrees (capped)  | 50+ active / 1,000+ archived | High concurrent child PIDs (Vite, Vitest, provider CLIs); heavy WAL churn if unguarded |

---

## 2. Bottleneck Hypotheses & Architectural Countermeasures

| Potential Bottleneck                               | Hypothesis Explanation                                                                                               | Implemented / Target Countermeasure                                                                                                                                                      |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Main Event-Loop Freeze on Slow Disk Writes**     | Synchronous SQLite checkpoint/migration flushes block WebSocket pings                                                | Verified `@thesubject/shared/nodeSqliteClient` (`readerWorker: true`, `writerWorker: true`) offloads disk I/O off Bun/Node main loop (`Sqlite.ts:113-115`).                              |
| **SQLite Write Amplification from Verbose Stdout** | Writing thousands of CLI/build stdout lines per second into `orchestration_v2_events` saturates single SQLite writer | Verified `CommandOutputHub.ts` streams live command output in-memory to expanded subscribers only, completely bypassing event persistence (`16_performance-regressions.md`).             |
| **Cold Boot & Memory Introspection Stalls**        | V8 heap walk emulation in Bun JSC (`getHeapStatistics`) caused `> 120s` boot stall                                   | Fixed in `877f49c7` using O(1) `process.memoryUsage().heapUsed` under Bun (`4.28s` verified `/health`).                                                                                  |
| **WebSocket Snapshot & React/Mobile Frame Bloat**  | Sending archived threads, finished subagents, or unpaged turn blobs breaks UI FPS / Hermes heap                      | Enforced `boundedSnapshotTransport.ts`, incremental shell sync, `transferBudgetV2.integration.test.ts`, and React Compiler discipline (`10_web-ui.md`, `16_performance-regressions.md`). |
| **Parallel Worktree RAM / CPU Exhaustion (`F1`)**  | 12+ simultaneous `vite dev` / test suites exhaust workstation RAM or ephemeral ports                                 | Enforce configurable concurrent worktree cap (default `12`), bounded `31000..49000` port pool (`F1`), `resourceTelemetry` CPU sampling, and `F6` runaway loop termination.               |
| **Large Monorepo Corpus Indexing (`F9`)**          | FTS5 + embedding indexing inside `statev2.sqlite` blocks core orchestration commits                                  | Isolate `F9` into sibling `knowledge.sqlite`, use incremental `contentHash` diffs, ignore `.git`/`node_modules`, throttle pass to keep `EventLoopMonitor` lag `< 20ms`.                  |

---

## 3. Vertical vs. Horizontal Scaling Model

- **Vertical Scaling (Single Workstation Host):** Because SQLite WAL is single-writer per host (`statev2.sqlite`), scaling concurrency within one machine relies on off-thread SQLite workers, child OS processes for builds/CLIs, bounded wire payloads, and optional `F9` `knowledge.sqlite` separation.
- **Horizontal Scaling (Multi-Host Mesh, Not Clustered SQLite):** Instead of complex distributed SQLite consensus (LiteFS/dqlite) that adds operational fragility, operators scale horizontally across machines (laptop + powerful Linux workstation + cloud VM) by pairing **independent Subject environments** via `peer_environment_links`, SSH (`packages/ssh`), or Tailscale (`packages/tailscale`).

---

## 4. Load-Testing & Empirical Verification Plan

Before promoting `F1`–`F9` capacity hypotheses to guaranteed SLAs, execute the repository's native telemetry benchmarks (`docs/internals/16_performance-regressions.md`):

1. **Server Scaling & Soak:** `vp run report:server -- scaling` and `--soak <minutes>` driving simultaneous worktree edits (`working`) to verify flat CPU slope and zero RSS/heap leaks.
2. **Thread Wire Budget Gate:** `transferBudgetV2.integration.test.ts` on every projection schema change (`F1`, `F3`, `F4`, `F6`).
3. **Web Client & Mobile Render Budgets:** `vp run report:client -- --renders` and `vp run mobile:metrics -- --build release --soak` validating zero JS frame drops or Hermes heap leaks across A/B checkouts.
4. **Cold Boot Profiler:** `vp run profile:startup` ensuring startup stays `<= 5.0s`.
