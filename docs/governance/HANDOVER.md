# NIMIKH FOS — HANDOVER

**If you are a new developer or a new AI agent picking this project up: read this file first,
in full, before touching any code.**

---

## Read Order

```
1.  HANDOVER.md            (this file — orientation)
2.  PROJECT-STATUS.md       (exact current state, blockers, next task)
3.  PHASE-1A-RELEASE.md     (frozen Phase 1A milestone snapshot — read before starting 1B)
4.  PROJECT-ROADMAP.md      (where this fits in the 6-phase plan)
5.  NIMIKH-FOS-ARCHITECTURE.md          (repo root — LOCKED, the "what" and "why")
6.  NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md  (repo root — the "how", evolves per phase)
7.  docs/DESIGN-SYSTEM.md   (if touching any UI)
8.  docs/FINANCIAL-VERIFICATION.md  (if touching the ledger/triggers)
9.  DECISIONS.md            (whenever something looks like an odd choice — check here before
                             "fixing" it)
10. KNOWN-ISSUES.md          (what's already known-broken or deliberately deferred)
11. CHANGELOG.md            (recent history, for context on why files look the way they do)
→ Continue development from PROJECT-STATUS.md's "Next Task"
```

Do not skip to step 10. Every step before it exists specifically because this project has grown
too large for any single session (human or AI) to hold in working memory.

---

## Project Overview

**Nimikh Founder Financial Operating System (N-FOS)** — a private, founders-only financial
system. Exactly two user accounts, ever: Abul Bashar Maruf and Mohiuddin R (Nimikh, a tech
agency). No employees, no clients, no public users will ever touch this system.

Design philosophy: enterprise-grade correctness underneath (double-entry, immutable, trigger-
enforced), consumer-grade simplicity on top (a founder never sees "debit"/"credit," only "My
Capital," "My Profit," "What I Actually Own").

**V1 scope:** single-entity, single-currency (BDT), Bangladesh-only. Everything international
(multi-entity, FX, USD payroll, global compliance) is explicitly deferred to a Future Version —
see Architecture §30. Do not reintroduce that scope into current work without the founder
re-opening it.

## Architecture (summary only — read the real document)

`NIMIKH-FOS-ARCHITECTURE.md` is **LOCKED at v4.0**. It went through an independent audit (7
Critical + 6 High findings, all folded in) before locking, and is self-certified against 4
correctness checks. It will never be edited again for V1 — any future capability expansion is a
new major version (V2, V3), never an edit to this file.

The five things that matter most if you remember nothing else:

1. **The Equity Change Rule** — founder equity moves only via 5 specific triggers (Capital
   Contribution/Return, Profit/Loss Allocation, Formal Equity Adjustment). Never from a transfer
   or asset conversion. Enforced at the DB trigger level, not application convention.
2. **The Two-Check Rule** — every outflow needs both equity sufficiency AND actual cash
   sufficiency at the specific money location. Neither check alone is enough.
3. **Journal is immutable** — no UPDATE, no DELETE, ever. Corrections are reversal entries only.
4. **Single shared PostgreSQL instance** — both founders are remote clients of one server. Never
   build a sync/multi-copy architecture; it would silently break the concurrency guarantees.
5. **No stored balance columns** — every balance is computed live from the journal. One financial
   truth, no cache-drift risk.

## Current Status (summary — full detail in PROJECT-STATUS.md)

**Phases 1A, 1B, 1C, and 1D are COMPLETE.** Phase 1A froze as `v1.0.0-phase-1a` (2026-07-17) —
migration applied live, full Service Layer verified, 205 tests. Phase 1B extracted the Repository
Layer (every Service constructor-injects repository interfaces; zero direct Prisma dependence;
215 tests, 0 regressions). Phase 1C built the full API platform: request/correlation ids, metrics,
audit logging, OpenAPI-from-zod, health/liveness/readiness probes; Founder Login (Argon2id,
CLI-only password setting via `auth:set-password`, refresh-token rotation with replay defense);
`requireFounder` authorization; 8 controller domains / 25+ endpoints under `/api/v1`, all
delegating to services with the acting founder always taken from the token. One additive auth
migration (`a9be1a2`: `founders.password_hash` + `refresh_tokens`) is applied — it touches no
ledger table. Phase 1D (same day) built a transport-agnostic Event Platform: `Service -> Domain
Event -> Event Dispatcher -> Event Bus -> Subscribers -> Transport`, with WebSocket rewired as
just one subscriber (email/push/webhooks/audit-streams/a broker can each be added as one new
`subscribe()` call, never a service change). `InMemoryEventBus` (publish/subscribe/middleware/
FIFO/error-isolation/no-replay), a typed 10-event catalog, and post-commit-only publishing from
three services. 263/263 tests passing. See CHANGELOG.md (`699f962`, `350ba24`, `975959d`,
`e7e2300`). No UI wiring yet — see the Build Order below. Before the first real login, each
founder must run `npm run auth:set-password -- "<name>"` once.

## Completed Work

Architecture, Audit, Development Specification, Branding, Design System + component library,
infrastructure scaffolding, all governance/process rules (11-step pipeline, Migration Review
Rule, Rollback Test Requirement, Seed Verification Requirement, Per-Trigger Test Suite Rule),
Phase 1A (DB schema + 6 triggers, migration applied and live-verified, the Financial Verification
Framework, the 12-service Service Layer, 3 Business Layer wrappers, the full API contracts layer —
all live-verified, frozen as `v1.0.0-phase-1a`), Phase 1B (Repository Layer — 9 repository
interfaces, one Prisma implementation each, all 12 services rewired via constructor injection, a
JournalUnitOfWork abstraction preserving JournalPostingService's exact atomicity guarantee). Full
detail and exact status: PROJECT-STATUS.md.

## Founder's Full Build Order (given 2026-07-16; both 1A and 1B completed 2026-07-17)

1. **Live verification — DONE.** Migration Review (10/10 checks) → Migration Apply → Prisma
   Generate → Seed → verifySeed() → Trigger Tests → Invariant Tests → Scenario Tests → Stress
   Tests → audit:db → verify:ledger all passed against a live database (see CHANGELOG.md
   `b462d5a`, `699f962`). Rollback Verification (apply → rollback → reapply) remains an open item
   — see PHASE-1A-RELEASE.md's "Technical Debt" section.
2. **Phase 1B — Repository Layer — DONE (`350ba24`).** 9 repository interfaces (Founder, Account,
   MoneyAccount, Journal, JournalLine, FiscalPeriod, Policy, ReferenceNumber, Report), one Prisma
   implementation each; all 12 services rewired to constructor-inject repositories instead of
   depending on Prisma directly. Business logic did not change — pure extraction, verified by the
   full existing suite plus 10 new tests. (Note: an earlier session had considered and rejected a
   repository abstraction as speculative complexity, before the founder explicitly requested it
   here — this later, explicit instruction superseded that earlier reasoning; see DECISIONS.md.)
3. **Phase 1C — API — DONE (`975959d`, migration `a9be1a2`).** Authentication (login/refresh/
   logout + `auth:set-password` CLI), authorization, and 8 controller domains (founders,
   money-accounts, chart-of-accounts, journal reads + all 10 posting actions + reverse, timeline,
   reports, financial, dashboard) with validation, cursor pagination, filtering, OpenAPI
   generated from the same zod schemas, and the consistent `ErrorResponseDto` on every failure
   path. Business logic stayed in the Service Layer; routes are wiring only.
4. **Phase 1D — Event Platform — DONE (`e7e2300`).** Reframed by the founder from "implement
   WebSocket" to "build the internal event architecture WebSocket will use" — a
   transport-agnostic `InMemoryEventBus` (publish/subscribe/unsubscribe, middleware, FIFO
   delivery, per-subscriber error isolation, no replay/persistence/retries by explicit spec), a
   typed catalog of 10 events, and WebSocket rewired as one bus subscriber among future ones.
   Every publish happens strictly post-commit; a derived-events subscriber fans primary events
   into `dashboard.changed`/`timeline.changed`. Notification only — clients always refresh
   through the API; WebSocket is never the source of truth (Development Specification §2.4).
5. **Phase 1E — Web**: connect Dashboard, Journal, Timeline, Founder, Money Accounts, Reports
   using only the existing Design System. No financial calculations in React — presentation only.

See PROJECT-ROADMAP.md for how this maps onto the original 6-phase plan.

## Important Rules (do not violate these without founder approval)

- **The Architecture is locked.** Do not redesign it. If something looks wrong, it almost
  certainly follows a rule you haven't read yet — check DECISIONS.md before changing anything
  that looks like an odd choice.
- **The 11-step pipeline is mandatory and strictly ordered.** Never build UI before the database
  layer underneath it exists and is verified.
- **No migration is ever blind-applied.** Generated -> Reviewed -> Approved (by the founder) ->
  Applied.
- **Every trigger gets its own dedicated test file.** Never verify two triggers in one file.
- **No placeholder assets, ever.** Not a logo, not an icon, not a "TODO: replace this" image.
- **No screen is hand-built.** Every UI screen is assembled from the shared component library
  (`apps/web/src/components/ui/`), documented in `docs/DESIGN-SYSTEM.md`.
- **No new scope during an in-flight phase.** Anything that comes up mid-phase that isn't already
  specified goes into the V2 roadmap (Architecture §30), not the current build.
- **All business logic lives in `apps/api`.** The web app (and future Android app) are thin
  clients over one versioned API.
- **Update PROJECT-STATUS.md after every completed task.** This file (and the rest of
  `docs/governance/`) only stays useful if it's kept current — it is not a one-time artifact.

## Development Workflow

1. Check PROJECT-STATUS.md for the current blocker and next task before starting anything.
2. Follow the 11-step pipeline for any new feature, in order.
3. For any migration: Migration Review Rule (generated, reviewed, approved by founder, applied).
4. Run the full test suite (`npm test` from repo root) and typecheck (`npm run typecheck`) before
   considering any step done.
5. Update the relevant governance file(s) — PROJECT-STATUS.md always; CHANGELOG.md on every
   meaningful commit; DECISIONS.md on any non-obvious choice; KNOWN-ISSUES.md on anything found
   broken or deliberately deferred.
6. Commit with Conventional Commits format (enforced by commitlint).

## Current Blockers

None. Phase 1A is complete and frozen (`v1.0.0-phase-1a`). See PHASE-1A-RELEASE.md for the full
freeze report (verification status, outstanding known issues, technical debt, risks) and
PROJECT-STATUS.md for the current task.

---

**This file, and the rest of `docs/governance/`, summarize the primary documentation — they do
not replace it.** When in doubt, the Architecture and Development Specification are the actual
source of truth for _what to build_; this folder is the source of truth for _where things stand_.

**Last Updated:** 2026-07-17
