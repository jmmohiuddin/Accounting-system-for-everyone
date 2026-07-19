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

## Update (2026-07-19) — read this before the section below

Everything below this point describes state as of 2026-07-18, when Phase 1E had just delivered the
frontend **platform** (SDK, auth, routing, query layer) with deliberately no business screens yet.
**Since then, all seven of those business screens have been built**: Dashboard, Journal Workspace,
Money Accounts, Chart of Accounts, Timeline, Financial Reports, Founder Settings — tracked in
`PROJECT-STATUS.md`/`CHANGELOG.md` as "Phase 2 Module 1-7" (`5769cf3` through `b705bc3`,
2026-07-18/19). 504/504 tests passing, 0 regressions. This completes this roadmap's Phase 1E and,
along the way, two of the Dev Spec's actual Phase 2 components (Money In/Out, Timeline) — but not
Phase 2's other two (Asset Register, Client/Vendor Due), which remain unbuilt. See
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) for the full reconciliation
(produced 2026-07-19, before RC1) of what V1 actually contains versus what the locked Architecture
originally specified — including a previously-undocumented gap (MFA/SEC-02 was never implemented).
Always check `PROJECT-STATUS.md` for the live current state; this file is orientation, not status.

## Current Status (summary — full detail in PROJECT-STATUS.md)

**Phases 1A through 1E are COMPLETE.** Phase 1A froze as `v1.0.0-phase-1a` (2026-07-17) — migration
applied live, full Service Layer verified, 205 tests. Phase 1B extracted the Repository Layer
(every Service constructor-injects repository interfaces; zero direct Prisma dependence; 215
tests). Phase 1C built the full API platform: request/correlation ids, metrics, audit logging,
OpenAPI-from-zod; Founder Login (Argon2id, CLI-only password setting, refresh-token rotation with
replay defense); `requireFounder` authorization; 8 controller domains / 25+ endpoints. One
additive auth migration (`a9be1a2`) applied — touches no ledger table. Phase 1D built a
transport-agnostic Event Platform: `Service -> Domain Event -> Event Dispatcher -> Event Bus ->
Subscribers -> Transport`, `InMemoryEventBus`, a typed 10-event catalog, post-commit-only
publishing, WebSocket rewired as one subscriber among future ones. 263/263 tests passing. **Phase
1E (2026-07-18) built the frontend PLATFORM** — not business pages, per explicit founder scope:
`React -> Router -> Auth Context -> API SDK -> TanStack Query -> Event Listener -> REST -> API`.
API SDK (`request()` is the only `fetch()` call site in the app, DTOs sourced from `@nfos/shared`
— zero duplication), Auth Context (in-memory access token, sessionStorage refresh token,
single-flight refresh dedup — see DECISIONS.md), TanStack Query (shared key factory, one worked
optimistic-update example), Realtime (WebSocket as pure cache-invalidation signal — payload never
trusted), global UI infrastructure (Toast/Theme/Notification/Confirm providers, QueryBoundary),
and routing with a platform-verification stub page per domain. 305/305 tests passing total (263
backend, 42 frontend, 0 regressions to either). See CHANGELOG.md (`699f962`, `350ba24`, `975959d`,
`e7e2300`, `bd5d148`, `aef6e3b`). Before the first real login, each founder must run
`npm run auth:set-password -- "<name>"` once (never performed by an agent, by policy).

## Completed Work

Architecture, Audit, Development Specification, Branding, Design System + component library,
infrastructure scaffolding, all governance/process rules (11-step pipeline, Migration Review
Rule, Rollback Test Requirement, Seed Verification Requirement, Per-Trigger Test Suite Rule),
Phase 1A (DB schema + 6 triggers, migration applied and live-verified, the Financial Verification
Framework, the 12-service Service Layer, 3 Business Layer wrappers, the full API contracts layer —
all live-verified, frozen as `v1.0.0-phase-1a`), Phase 1B (Repository Layer — 9 repository
interfaces, one Prisma implementation each, all 12 services rewired via constructor injection, a
JournalUnitOfWork abstraction preserving JournalPostingService's exact atomicity guarantee), Phase
1C (full API platform incl. Founder Login), Phase 1D (transport-agnostic Event Platform), Phase 1E
(frontend foundation: SDK, auth, query, realtime, routing, UI infrastructure — no business screens
yet). Full detail and exact status: PROJECT-STATUS.md.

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
5. **Phase 1E — Frontend Foundation — DONE (`bd5d148`, `aef6e3b`).** Reframed by the founder from
   "build UI pages" to "build the frontend platform every future page stands on" — API SDK, Auth
   Context, TanStack Query, Realtime (invalidation-only), global UI infrastructure, and routing
   with a platform-verification stub page per domain (Dashboard, Journal, Timeline, Founders,
   Money Accounts, Reports). Real business screens for each of these are the next task — built
   from the existing Design System and the query hooks already wired here, no financial
   calculations in React.

6. **Phase 2 Module 1-7 — Business Screens — DONE (`5769cf3`...`b705bc3`).** Dashboard, Journal
   Workspace, Money Accounts, Chart of Accounts, Timeline, Financial Reports, Founder Settings —
   the seven screens Phase 1E deferred, built in that order. Zero financial calculations in React
   throughout; every figure is backend-verbatim. 504/504 tests, 0 regressions. See
   VERSION-1-FEATURE-COVERAGE.md for what this does and does not complete against the locked
   Architecture's full V1 scope.

See PROJECT-ROADMAP.md for how this maps onto the original 6-phase plan, and
VERSION-1-FEATURE-COVERAGE.md for the full feature-by-feature reconciliation.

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

**Last Updated:** 2026-07-19
