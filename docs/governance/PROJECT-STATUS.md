# NIMIKH FOS — PROJECT STATUS

**This is the single source of truth for "where the project actually is right now."**

## MANDATORY UPDATE POLICY (binding, added 2026-07-16 per founder instruction)

This file is a **living document**. It must be updated automatically after every completed
milestone and must never be allowed to go stale. Concretely:

- **If any implementation work changes project state — a step completes, a blocker appears or
  clears, a test result changes, a phase advances — this file is updated as part of that work,
  not as a follow-up.** A commit that changes project state is not considered complete until this
  file reflects the new state.
- The **ten fields** below must always be present and current. A status update that's missing any
  of them is incomplete:
  1. **Current Git Commit**
  2. **Current Branch**
  3. **Current Phase**
  4. **Current Step**
  5. **Last Completed Task**
  6. **Next Planned Task**
  7. **Current Blockers**
  8. **Test Status**
  9. **Documentation Status**
  10. **Last Updated Timestamp**
- If this file and reality disagree, this file is wrong — fix it, don't work around it.

---

## Dashboard

```
==================================================
NIMIKH FOS — STATUS
==================================================
Current Git Commit      bd88884 (HEAD) — working tree CLEAN
Current Branch          master
Current Phase           Phase 2 ("Build the actual N-FOS product") —
                        implementation order: Dashboard -> Journal
                        Workspace -> Money Accounts -> Chart of
                        Accounts -> Timeline -> Financial Reports ->
                        Founder Settings.
Current Step            Module 6 (Financial Reports) COMPLETE — two
                        read-only reports over the existing Report
                        Service, built to an explicit founder
                        constraint: React performs zero financial
                        calculations, frontend is render/filter/
                        export/print only. Trial Balance: every
                        account's live debit/credit balance, a
                        Balanced/Not Balanced badge and totals row
                        both taken verbatim from the backend, search/
                        type filtering that never touches the totals
                        row (proven live -- a filtered subset still
                        shows the full report's real totals). Founder
                        Equity Statement: Capital + Profit Share entry
                        tables with running balances and closing-
                        balance StatCards, one page per founder, no
                        entry-level filtering (a running-balance
                        ledger is inherently sequential -- narrowing
                        rows would fragment a number that depends on
                        every row before it). Export is a new
                        presentation-only CSV utility (Blob + anchor
                        download, zero arithmetic); Print uses
                        window.print() with Tailwind's print: variant
                        hiding nav/filters/buttons. No backend
                        changes -- both report endpoints already
                        existed and needed no new params. A real bug
                        was found and fixed during live verification:
                        the Trial Balance page originally showed "No
                        accounts match these filters" even when zero
                        filters were active and the backend
                        genuinely had zero lines to show (every
                        account at a zero balance) -- now
                        distinguishes "no activity yet" from "filters
                        hid everything" with two different empty
                        states.
Last Completed Task     Financial Reports module (`bd88884`, frontend
                        only). 21 new frontend tests (230/230
                        frontend total), backend untouched (267/267
                        backend total). Live-verified in a real
                        authenticated browser session against the
                        real backend: created one Money Account and
                        posted one Capital Investment to populate both
                        reports with real data, confirmed the Trial
                        Balance's type filter narrows visible rows
                        while the Total row keeps showing the
                        backend's real totals (not a recomputed sum),
                        confirmed both founders' Equity Statement pages
                        route correctly (one with real entries, one
                        genuinely empty), confirmed Export CSV
                        actually creates a blob: URL and downloads
                        with the correct filename (verified via a
                        temporary click-interceptor, not just that no
                        error occurred), confirmed Print calls
                        window.print() and that nav/filter/button
                        elements carry the print:hidden class.
                        Responsive verified clean at 375px on both
                        report pages. Keyboard verified: real Tab
                        order between action buttons, no traps. Reset
                        the dev DB afterward (founder-approved) since
                        the live-posted Capital Investment broke 10
                        pristine-ledger-assuming backend tests across
                        7 files (a larger amount than prior rounds, so
                        more assertions tripped) -- confirmed 267/267
                        backend green and the DB genuinely pristine
                        afterward. See CHANGELOG.md for full detail.
Next Planned Task       Module 7 — Founder Settings: the seventh and
                        final Phase 2 module in the founder's stated
                        implementation order. Not yet researched this
                        session -- next session should start by
                        confirming what backend surface already exists
                        for founder profile/settings management before
                        assuming scope.
Current Blockers        None. (One operational prerequisite, not a
                        blocker: founders must run auth:set-password
                        once each before first real login — this
                        agent does not perform that step, by policy.)
Test Status             497 passing live (267 backend + 230 frontend,
                        0 regressions to either suite) / 3 backend
                        stress tests under RUN_STRESS_TESTS=1 / 1
                        permanent-write API suite under
                        RUN_API_LEDGER_TESTS=1 / 0 failing. Typecheck
                        clean across apps/api + apps/web + packages/
                        shared, including test/. Lint clean.
                        audit:db: 6 passed, 1 expected benign warning
                        ("no Money Accounts configured" -- correct for
                        a freshly-reset dev DB, which seeds 0 Money
                        Accounts by design), 0 failed. DB confirmed
                        genuinely pristine after this round's reset: 0
                        journal entries, 33 accounts, 2 founders, 0
                        money accounts, 0 active refresh tokens.
Documentation Status    Current. Per founder directive, only
                        PROJECT-STATUS.md / CHANGELOG.md /
                        HANDOVER.md are the primary targets for
                        routine updates now; KNOWN-ISSUES.md and
                        DECISIONS.md still get entries when
                        something concrete happens (a bug found, a
                        decision made), not on a schedule.
                        DESIGN-SYSTEM.md not touched this round — the
                        csv-export.ts utility and report pages are
                        page-specific, not new reusable Design System
                        primitives; the print: variant usage follows
                        the Design System's existing §12 principles
                        rather than introducing a new one; no backend/
                        API change this round means no OpenAPI
                        surface changed either.
Last Updated Timestamp  2026-07-19
==================================================
```

**Progress is reported at the level it's actually meaningful at — a single aggregate percentage
across all 6 phases would imply false precision this early. See "Progress Detail" below.**

---

## Completed

- ✔ Architecture (v4.0, locked, self-certified against 4 checks)
- ✔ Independent Architecture Audit (7 Critical / 6 High / 10 Medium / 6 Low — all Critical/High
  folded into v4.0)
- ✔ Development Specification (v1.0, living)
- ✔ Technology stack decision (Node/TS/Fastify/Prisma/Postgres, React/Vite/Tailwind/shadcn,
  WebSocket)
- ✔ Branding (official logo wired app-wide, no placeholder ever)
- ✔ Design System (`docs/DESIGN-SYSTEM.md`) + first 14 reusable UI components
- ✔ Infrastructure scaffolding (monorepo, Docker Compose file, CI, git hooks, logging, error
  handling — all committed, none of it live-tested since Postgres has never actually run)
- ✔ 11-step feature implementation pipeline (mandatory, documented)
- ✔ Migration Review Rule, Rollback Test Requirement, Seed Verification Requirement, Per-Trigger
  Test Suite Rule (all documented, and the seed verification / test-suite structure actually
  built, not just described)
- ✔ Phase 1A Step 1 — Database Schema: 9 tables, 6 triggers (`schema.prisma`, `triggers.sql`),
  matches every rule traced from the Architecture (verified line-by-line 2026-07-16)
- ✔ Database ER Diagram (`docs/DATABASE-ER-DIAGRAM.md`)
- ✔ Financial Verification Framework — engine, 6 per-trigger test suites (47 tests), scenario
  library (10 worked-example scenarios), stress test, 2 CLI commands. **Built, internally
  verified, and committed** (`3775a2e`) — **not yet run against a live database.**
- ✔ Project governance system — `docs/governance/` (HANDOVER, PROJECT-STATUS, PROJECT-ROADMAP,
  CHANGELOG, KNOWN-ISSUES, DECISIONS), committed (`7381003`).
- ✔ Core Financial Engine (Phase 2 of the founder's implementation order) — all five services
  built with real logic, not stubs: **Journal Posting Service** (single gateway to
  journal_entries/journal_lines, input balance validation, serializable-transaction posting,
  atomic reversal composing both the original and its linked allocation reversal per BR-26),
  **Balance Engine** (single production source for every balance, always computed live),
  **Equity Engine** (Capital Contribution/Return, Profit Withdrawal, the 50/50 Profit/Loss
  Allocation sweep with AR-09 rounding — proven correct against the Architecture §7.1 worked
  example), **Transaction Engine** (Expense/Income/Transfer/Asset Conversion + delegates the
  three founder-equity actions to Equity Engine, per Architecture §28 UX-03's full action list),
  **Reference Number Service** (thin lookup only — assignment stays Trigger 6's job). Plus
  shared helpers (`LedgerErrors.ts` mapping all 7 trigger error codes, AR-09 rounding as a pure
  function, signed-amount-to-debit/credit-line helpers, money-account-type-to-GL-code lookup).
  **Fully typechecked, linted, and unit-tested (48 new DB-independent tests, all passing) —
  correctly NOT yet verified against a live database** (Docker still blocked); DB-gated
  integration test scaffolds exist for all five services and will run for real once Step 2-3
  unblock.
- ✔ Business Services layer (Phase 3 of the founder's implementation order) — 7 more services,
  all built on top of the Core Financial Engine, never a second balance/query implementation:
  **Founder Service**, **Money Account Service** (create/list/archive, DL-01 soft-delete only),
  **Chart of Accounts Service** (read-only), **Journal Query Service** (filtered, paginated),
  **Timeline Service** (TL-08 sweep suppression, correct Transfer headline-amount handling),
  **Financial Calculation Service** (Money Snapshot/BR-18, Runway/CF-02), **Report Service**
  (Trial Balance, Founder Equity Statement). 17 new DB-independent tests, all passing; DB-gated
  integration scaffolds for all 7 — **also correctly NOT yet verified live.**
- ✔ Service Layer hardening pass + 3 Business Layer payment wrappers + full API contracts layer
  (product-implementation-mode work, `c349988`/`cfadb25`) — self-reviewed, not a style refactor:
  extracted 2 real instances of duplicated logic (`resolveMoneyLocation` shared across Equity
  Engine + Transaction Engine, `sumDebitCredit` shared across Balance Engine's methods), found
  and fixed 2 real bugs (`recordExpense`/`recordIncome` silently discarded their `description`
  field instead of posting it as the entry's `reason`; an unknown `moneyAccountId` surfaced a raw
  Prisma error instead of a typed `NotFoundError`). Added **Subscription/Vendor/Client Payment**
  as thin Business Layer wrappers over `recordExpense`/`recordIncome` (two-layer module
  architecture, DECISIONS.md) — zero duplicated posting logic. Added `apps/api/src/api-contracts/`
  — DTOs + pure mappers for every domain type (journal entries, money accounts, founders, chart
  of accounts, timeline, reports, money snapshot), all monetary fields as fixed 2dp strings, so
  Phase 4 is mostly wiring these into Fastify routes. 63 new DB-independent tests, all passing.
- ✔ Second, systematic hardening pass (`215702e`) — grepped every `findUniqueOrThrow`/
  `findFirstOrThrow` across the Service Layer, classified caller-supplied vs. seed-fixed lookup
  keys, found and fixed 4 more instances of the NotFoundError-leak bug class (Transaction
  Engine's category/revenue account codes, Equity Engine's `founderId`, Report Service's
  `founderId`), extracted `resolveAccountByCode()` (removes duplicated "look up + verify type"
  logic between recordExpense/recordIncome), confirmed by exhaustive check that no further
  instances remained. Performance review: parallelized 3 sequential N+1 read loops via
  `Promise.all`; explicitly considered and **rejected** batching journal-line inserts via
  `createMany()` (order-ambiguity risk not worth the round-trip saved — documented in code).
  7 new tests.
- ✔ **Docker Desktop / WSL2 / PostgreSQL unblocked (2026-07-17)** — founder installed WSL2 and
  Docker Desktop; the Phase 1A Step 2-3 blocker that stood since 2026-07-16 is resolved.
- ✔ **Phase 1A Step 2 (Migration) — generated, reviewed, applied (`b462d5a`)** — 10-point automated
  Migration Review Package (schema-fidelity diff, trigger attachment, duplicate detection,
  destructive-SQL scan, live syntax dry-run inside a rolled-back transaction) passed before
  apply. 9 tables, 5 enums, 6 trigger functions, 7 trigger objects now live.
- ✔ **Phase 1A Step 3 (DB Tests, live) — the full verification sequence ran for real for the first
  time (`699f962`)**: Seed → verifySeed() → Trigger Tests → Invariant Tests → Scenario Tests →
  Stress Tests → `audit:db` → `verify:ledger`. All passed (205 tests, 0 failed). Surfaced and fixed
  2 real production bugs only a live database could catch: `getAccountBalance()`'s hard-coded
  credit-normal sign convention (wrong for ASSET/EXPENSE accounts, in both the production Balance
  Engine and the independent verification layer) and `JournalPostingService.reverse()`/`post()`
  re-mapping already-typed `AppError`s into a generic error. See CHANGELOG.md for full detail.
- ✔ **Phase 1A frozen as `v1.0.0-phase-1a` (`26f5687`)** — release snapshot
  (`docs/governance/PHASE-1A-RELEASE.md`) covering architecture/database/verification status, test
  summary, outstanding known issues, technical debt, risks, and the Phase 1B entry checklist.
- ✔ **Phase 1B — Repository Layer extracted (`350ba24`)** — pure architectural extraction, zero
  business-logic change: `Controllers -> Services -> Repository Interfaces -> Repository
Implementations -> Prisma -> PostgreSQL`. 9 repository interfaces (Founder, Account,
  MoneyAccount, Journal, JournalLine, FiscalPeriod, Policy, ReferenceNumber, Report), one Prisma
  implementation each; all 12 services rewired via constructor injection — no Service depends on
  `PrismaClient` directly anymore. `JournalPostingService`'s own transaction composition (BR-26)
  now runs through a `JournalUnitOfWork` abstraction, same `SERIALIZABLE` guarantee, proven by a
  real-transaction rollback test. Self-review caught and fixed one real layering violation (a
  repository importing a Service Layer type — moved the type's canonical home into the
  repository). 10 new tests; 215/215 total, 0 regressions.
- ✔ **Phase 1C — API platform, incl. Founder Login (`975959d`, migration `a9be1a2`)** — shared
  infra (correlation ids, metrics, audit log, OpenAPI-from-zod), Argon2id auth with refresh-token
  rotation and replay defense, `requireFounder` authorization, 8 controller domains / 25+
  endpoints. 245/245 total, 0 regressions.
- ✔ **Phase 1D — Event Platform, incl. WebSocket transport (`e7e2300`)** — transport-agnostic
  `InMemoryEventBus`, typed 10-event catalog, post-commit-only publishing, WebSocket rewired as
  one subscriber among future ones. 263/263 total, 0 regressions.
- ✔ **Phase 1E — Frontend Foundation (`bd5d148`, `aef6e3b`)** — the platform every future React
  page stands on: API SDK, Auth Context (in-memory access token, sessionStorage refresh token,
  single-flight refresh dedup), TanStack Query (shared key factory, one worked optimistic-update
  example), Realtime (WebSocket as pure cache-invalidation signal, payload never trusted), global
  UI infrastructure (Toast, Theme, Notification, Confirm providers, QueryBoundary), and routing
  (login, protected stub pages per domain, 404, unauthorized) — deliberately no real business
  screens yet, per explicit founder scope. 305/305 total (263 backend + 42 frontend), 0
  regressions to either suite.
- ✔ **Phase 2 Module 1 — Dashboard (`5769cf3`)** — the first real business screen: Money Snapshot,
  Founder Equity, Runway, Recent Activity widgets, all backend-computed, zero financial math in
  React. Found and fixed a real responsive bug in the shared AppShell nav (mobile horizontal
  overflow, pre-existing Phase 1E chrome never before exercised at mobile width). 27 new tests,
  332/332 total (263 backend + 69 frontend), 0 regressions.
- ✔ **Phase 2 Module 2 — Journal Workspace (`d371e90`)** — the system's primary accounting
  workflow: journal list (filters, reference-number search, cursor pagination), journal detail
  (resolved ledger lines, reversal linkage, status badge), and a New Entry flow covering all 10
  backend posting workflows plus Reverse with a BR-02/BR-26-aware confirm dialog. Every backend
  rejection renders verbatim; zero business logic duplicated in React. Two new Design System
  primitives (Select, Textarea — native elements). 100 new tests, 385/385 total (263 backend + 122
  frontend), 0 regressions.
- ✔ **Phase 2 Module 3 — Money Accounts (backend `f41f4cd`, frontend `366857d`)** — list/create/
  rename/archive plus a detail page with a Timeline-backed activity panel and bidirectional
  reference links (Dashboard <-> Money Account detail <-> Journal, pre-filtered). One founder-
  approved, metadata-only backend addition (PATCH /money-accounts/:id — id/type/balance/history
  never change). Found and fixed a real latent bug in Phase 1E's one optimistic-update example
  (`useArchiveMoneyAccount` confused list- and detail-shaped cache entries sharing a key prefix),
  proven via a regression test that fails against the old code. 65 new tests (61 frontend + 4
  backend), 424/424 total (267 backend + 157 frontend), 0 regressions.
- ✔ **Phase 2 Module 4 — Chart of Accounts (`74fed76`, frontend only)** — a read-only master-data
  screen: list (search, type/status filters), detail page (code/name/type/equity-subtype/founder/
  status plus the backend's own Trial Balance debit/credit figures for that account), "View in
  Journal" deep link. Confirmed the backend has no hierarchy anywhere in the schema, so this
  deliberately stayed a flat table rather than inventing a tree. No backend contract changes.
  Extended the Journal Workspace with a new Account filter (deep-link support). 24 new tests,
  448/448 total (267 backend + 181 frontend), 0 regressions.
- ✔ **Phase 2 Module 5 — Timeline (`b92abe0`, frontend only)** — the audit trail over the ledger: a
  filterable, paginated feed (event type, founder, Money Location, date range, reference-number
  search) plus a plain-language Event Detail dialog per entry, with a "View full Journal entry"
  link and, for reversals, a "View original entry" link (both real ids from the already-fetched
  payload, no extra request). Deep-linkable via URL (founderId/moneyAccountId/entryType/dateFrom/
  dateTo), mirroring the Journal Workspace's existing pattern. No backend changes — GET /timeline
  and its realtime invalidation already covered every filter needed. 28 new tests, 476/476 total
  (267 backend + 209 frontend), 0 regressions. Live-verified end to end including a genuine
  cross-tab realtime check (posted in one tab, watched an already-open Timeline in another pick it
  up via WebSocket invalidation with zero manual reload).
- ✔ **Phase 2 Module 6 — Financial Reports (`bd88884`, frontend only)** — Trial Balance (every
  account's live debit/credit balance, backend-verbatim totals and Balanced verdict, search/type
  filtering that never touches the totals row) and Founder Equity Statement (Capital + Profit Share
  entry tables with running balances, closing-balance StatCards, one page per founder, no entry-
  level filtering by design — a running-balance ledger is sequential). Export (a new presentation-
  only CSV utility) and Print (`window.print()` + Tailwind's `print:` variant) satisfy the founder's
  explicit "render, filter, export, print — never derive" scope; the Phase-5-scoped branded PDF pack
  stays out of scope. No backend changes. Found and fixed a real bug during live verification: the
  Trial Balance page conflated "backend genuinely has zero lines" with "filters hid everything,"
  showing a misleading empty-state message — now two distinct states. 21 new tests, 497/497 total
  (267 backend + 230 frontend), 0 regressions.

**Project foundation is closed as of 2026-07-16 (founder directive).** No new governance
documents, no new planning documents, no architecture redesign, no documentation expansion unless
required by a completed feature. Priority from here forward is implementation.

## In Progress

- Phase 2 Module 7 — Founder Settings, the final module in the founder's stated implementation
  order (Dashboard -> Journal Workspace -> Money Accounts -> Chart of Accounts -> Timeline ->
  Financial Reports -> Founder Settings). Not yet started; not yet researched what backend surface
  exists for it.

## Blocked

- None. One operational prerequisite before first real login: each founder runs
  `npm run auth:set-password -- "<name>"` once (passwords are never set via the API, and never
  performed by this agent — see DECISIONS.md).

## Next Task (in order)

1. Founder Settings (Phase 2 Module 7) — the final Phase 2 module. Start by confirming what backend
   surface already exists (Founder Service currently offers only read-only profile queries per
   HANDOVER.md) before assuming what's in scope; no financial calculations in React regardless.

## Known Issues

See [`KNOWN-ISSUES.md`](KNOWN-ISSUES.md) for the full tracked list. Currently empty (Open) — the
Docker item and both Phase 1A live-verification bugs are Resolved. See PHASE-1A-RELEASE.md
"Outstanding Known Issues" for the one open item carried forward from the Phase 1A freeze (the
same-money-location concurrent-withdrawal race, not directly tested).

## Progress Detail

Single-number progress across 6 phases would be misleading this early — reported at the level
that's actually informative:

| Scope                                                 | Status                                  |
| ----------------------------------------------------- | --------------------------------------- |
| Governance / docs / branding / design system / infra  | Complete                                |
| Phase 1A (Schema, Migration, DB Tests, Service Layer) | Complete — frozen as `v1.0.0-phase-1a`  |
| Phase 1B (Repository Layer)                           | Complete — 215/215 tests, 0 regressions |
| Phase 1C (API platform incl. Founder Login)           | Complete — 245/245 tests, 0 regressions |
| Phase 1D (Event Platform incl. WebSocket transport)   | Complete — 263/263 tests, 0 regressions |
| Phase 1E (Frontend Foundation)                        | Complete — 305/305 tests, 0 regressions |
| Phase 2 Module 1 (Dashboard)                          | Complete — 332/332 tests, 0 regressions |
| Phase 2 Module 2 (Journal Workspace)                  | Complete — 385/385 tests, 0 regressions |
| Phase 2 Module 3 (Money Accounts)                     | Complete — 424/424 tests, 0 regressions |
| Phase 2 Module 4 (Chart of Accounts)                  | Complete — 448/448 tests, 0 regressions |
| Phase 2 Module 5 (Timeline)                           | Complete — 476/476 tests, 0 regressions |
| Phase 2 Module 6 (Financial Reports)                  | Complete — 497/497 tests, 0 regressions |
| Phase 2 Module 7 (Founder Settings)                   | Not started                             |

---

**Last Updated:** 2026-07-19 (this session — Phase 2 Module 6, Financial Reports, built and
verified: Trial Balance (every account's debit/credit balance, backend-verbatim totals and Balanced
verdict, search/type filtering) and Founder Equity Statement (Capital + Profit Share entries with
running balances, closing-balance StatCards, per founder, deliberately no entry-level filtering) —
built to an explicit founder constraint that React performs zero financial calculations, frontend is
render/filter/export/print only. Export is a new presentation-only CSV utility; Print uses
window.print() with Tailwind's print: variant. No backend contract changes — both report endpoints
already existed and needed no new params. 21 new frontend tests, 497/497 total passing (267 backend

- 230 frontend), 0 regressions. Live-verified in a real authenticated browser session against the
  real backend: created a Money Account and posted a Capital Investment to populate both reports,
  confirmed the Trial Balance's type filter narrows rows while the Total row still shows the backend's
  real totals (proving no client-side recomputation), confirmed both founders' Equity Statement pages
  route correctly, confirmed Export CSV genuinely creates a blob: download with the correct filename
  (verified via a click-interceptor, not just absence of errors), confirmed Print calls window.print()
  and nav/filter/button elements carry print:hidden. Found and fixed a real bug during this
  verification: the Trial Balance page showed a misleading "no accounts match these filters" message
  even when zero filters were active and the backend genuinely had zero lines (every account at a
  zero balance) — now two distinct empty states. Responsive verified at 375px on both report pages;
  keyboard Tab order verified with no traps. The live-posted Capital Investment broke 10
  pristine-ledger-assuming backend tests across 7 files (a larger amount than prior rounds tripped
  more assertions); founder approved a `prisma migrate reset`, confirmed 267/267 backend green and the
  DB genuinely pristine afterward — 0 journal entries, 33 accounts, 2 founders, 0 money accounts, 0
  active refresh tokens)
