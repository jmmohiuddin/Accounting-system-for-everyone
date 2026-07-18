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
Current Git Commit      e7e2300 (HEAD) — working tree CLEAN
Current Branch          master
Current Phase           Phase 1 ("Ledger Foundation, Security
                        Shell & Correct Founder Equity")
Current Step            Phase 1D COMPLETE. Transport-agnostic Event
                        Platform live: Service -> Domain Event ->
                        Event Dispatcher -> Event Bus -> Subscribers
                        -> Transport. WebSocket is now one subscriber
                        among future ones (email, push, webhooks,
                        audit streams, a broker) — adding a transport
                        is one subscribe() call, never a service
                        change. InMemoryEventBus: publish/subscribe/
                        unsubscribe, composable middleware, FIFO
                        delivery, per-subscriber error isolation, no
                        replay (best effort by design, per founder
                        spec). Typed catalog of 10 event types.
                        Services publish strictly POST-COMMIT
                        (journal.posted/reversed, money-account.
                        created/archived, report.generated,
                        reference-number.assigned, equity.changed); a
                        derived-events subscriber fans those into
                        dashboard.changed/timeline.changed.
Last Completed Task     Phase 1D Event Platform (`e7e2300`). Self-
                        review confirmed the three founder-specified
                        stop conditions all hold: zero business logic
                        in the bus (pure envelope routing), zero
                        service references WebSocket/realtime
                        (grepped), and event delivery is fire-and-
                        forget after commit so ordering can never
                        affect financial behavior. 18 new tests incl.
                        a real WebSocket client receiving broadcasts
                        and a controller-integration test proving an
                        HTTP mutation produces primary + derived
                        events on the wire. See CHANGELOG.md for full
                        detail.
Next Planned Task       Phase 1E — Web (connect Dashboard, Journal,
                        Timeline, Founder, Money Accounts, Reports
                        using only the existing Design System; no
                        financial calculations in React).
Current Blockers        None. (One operational prerequisite, not a
                        blocker: founders must run auth:set-password
                        once each before first real login.)
Test Status             263 passing live (245 baseline + 18 new
                        event-platform tests, 0 regressions) / 3
                        stress tests under RUN_STRESS_TESTS=1 / 1
                        permanent-write API suite under
                        RUN_API_LEDGER_TESTS=1 / 0 failing. Typecheck
                        clean across apps/api + apps/web, including
                        test/. Lint clean. audit:db / verify:ledger:
                        6 passed, 1 expected benign warning (no money
                        accounts in the committed seed by design), 0
                        failed. DB confirmed pristine after the full
                        suite (0 test rows of any kind left behind).
Documentation Status    Current. Per founder directive, only
                        PROJECT-STATUS.md / CHANGELOG.md /
                        HANDOVER.md are the primary targets for
                        routine updates now; KNOWN-ISSUES.md and
                        DECISIONS.md still get entries when
                        something concrete happens (a bug found, a
                        decision made), not on a schedule.
Last Updated Timestamp  2026-07-17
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

**Project foundation is closed as of 2026-07-16 (founder directive).** No new governance
documents, no new planning documents, no architecture redesign, no documentation expansion unless
required by a completed feature. Priority from here forward is implementation.

## In Progress

- Phase 1E (Web) — not yet started, next task.

## Blocked

- None. One operational prerequisite before first real login: each founder runs
  `npm run auth:set-password -- "<name>"` once (passwords are never set via the API).

## Next Task (in order)

1. Phase 1E — Web (connect Dashboard, Journal, Timeline, Founder, Money Accounts, Reports using
   only the existing Design System; no financial calculations in React; WebSocket events consumed
   only as a signal to re-fetch through the REST API, never as data itself).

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
| Phase 1E, Phase 2-6                                   | Not started (0%)                        |

---

**Last Updated:** 2026-07-17 (this session — Phase 1D Event Platform built and verified:
transport-agnostic InMemoryEventBus (publish/subscribe/middleware/FIFO/error-isolation/no-replay),
typed 10-event catalog, post-commit-only publishing from 3 services, a derived-events subscriber
for dashboard/timeline, WebSocket rewired as one bus subscriber among future ones, 18 new tests
incl. a real WebSocket client and controller-integration coverage; 263/263 passing)
