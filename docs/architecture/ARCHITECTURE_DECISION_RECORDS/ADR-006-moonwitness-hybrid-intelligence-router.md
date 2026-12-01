# ADR-006: Moonwitness Hybrid Intelligence Router & Airgapped Fail-Closed Boundary (`F2`)

- **Status:** Proposed (P1 Priority — Prompt 04 / 05)
- **Date:** 2026-12-02

## Context

`packages/intelligence/src/index.ts` defines `LocalAiRuntimeContract`, `AiRoutingPolicy`, `AiRoutingDecision`, `ProvenanceRef`, `KnowledgeRecord`, and `CorpusDocumentRef`, backed only by a volatile in-memory stub (`createIntelligenceRegistry`). Static model selection wastes frontier subscription tokens on boilerplate tasks and blocks privacy-sensitive local inference.

## Options Considered

1. **Static Provider Dropdown Only:** Zero routing intelligence; manual switching friction.
2. **External Python LiteLLM Proxy Sidecar:** Extra runtime dependency (Python virtualenv) incompatible with streamlined single-binary Bun/Desktop packaging.
3. **In-Server Persisted Effect Intelligence Router (`F2`):** Persist `packages/intelligence` entities in SQLite, probe local runtimes (Ollama/llama.cpp/vLLM) with `1500ms` connect budget, dispatch by `AiRoutingPolicy`, and enforce fail-closed `airgapped` workspace boundaries.

## Decision

Build **`IntelligenceRouterService` natively inside `apps/server`** implementing `packages/intelligence` schemas with SQLite persistence and strict locality enforcement.

## Rationale

- Reuses verified TypeScript contracts in `packages/intelligence` without introducing Python sidecars.
- Enables auxiliary offloading (titles, commit/diff summaries, triage) locally (`>= 80%` target) while reserving frontier CLIs for deep architectural turns.
- Protects confidential/air-gapped repos with fail-closed zero-egress policy.

## Trade-offs

- Local endpoint health probing must use short timeouts (`1500ms`) and SSRF host allowlists (`loopback` / explicit Tailscale peers) so unreachable local daemons never stall turns.

## Consequences

- Creates `intelligence_runtimes`, `intelligence_routing_policies`, and `intelligence_routing_decisions` tables.
- Becomes foundational dependency for `F6` optional `DEGRADED_LOCAL` circuit-breaker fallback and `F9` local research queries.

## Revisit Conditions

- Revisit dedicated model-serving sidecars only if The Subject begins bundling quantized weights inside Desktop installers (currently out of scope; bring-your-own local daemon stays lean).
