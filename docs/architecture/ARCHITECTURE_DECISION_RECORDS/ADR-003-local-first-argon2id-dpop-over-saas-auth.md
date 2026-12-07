# ADR-003: Self-Hosted Argon2id + DPoP + Scoped Sessions over SaaS Identity

- **Status:** Accepted (Completed via Auth Cutover)
- **Date:** 2026-12-02

## Context

Legacy upstream origins carried Clerk SaaS dependencies (`THESUBJECT_CLERK_*`), creating external account coupling, offline login blockers, and leaked corporate identity assumptions for local/self-hosted users.

## Options Considered

1. **Hosted SaaS Auth (Clerk / Auth0):** Fast setup for multi-tenant SaaS, breaks air-gapped/offline self-hosting and requires central vendor keys.
2. **Static Shared Bearer Token:** Weak revocation, no sender-confinement if leaked over LAN HTTP.
3. **Self-Hosted Argon2id + DPoP Proof-of-Possession + Narrow-Only Scoped Sessions:** Local `auth_sessions`, `auth_pairing_links`, `auth_connect_devices`, WebSocket upgrade tickets, and per-RPC authorization (`RpcAuthorization.ts`).

## Decision

Enforce **100% self-hosted `Argon2id` local credentials, DPoP proof binding, single-use QR pairing links, and narrow-only scoped sessions** across all surfaces.

## Rationale

- Enables air-gapped, LAN, Tailscale, and Docker deployments with zero third-party auth dependency.
- DPoP binds session tokens to device keys without breaking live sockets when migrating LAN <-> Tailscale; invalid proofs fail closed rather than falling back to bearer auth (`04_environment-auth.md`).
- Guest links (`guest.tsx` / `F8`) use share-scoped HMAC capability tokens instead of `SessionStore` sessions, making RPC/WebSocket escalation structurally impossible.

## Trade-offs

- Device onboarding relies on QR/one-time pairing links (`thesubject pair`) rather than email password resets.
- Operators must guard host `THESUBJECT_HOME` permissions carefully.

## Consequences

- Remaining legacy `apps/server/src/cloud/` SaaS auth stubs are slated for clean deprecation/removal (`FEATURE_AUDIT.md`).
- Every new RPC in Prompt 06 MUST register explicit scope requirements in `RpcAuthorization.ts` and `CLIENT_GUARDED_RPC_SCOPES`.

## Revisit Conditions

- Revisit enterprise SSO (OIDC/SAML) only as an optional self-hosted plugin module for team-shared servers without removing local Argon2id fallback.
