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
Current Git Commit      699f962 (HEAD) — working tree CLEAN
Current Branch          master
Current Phase           Phase 1 ("Ledger Foundation, Security
                        Shell & Correct Founder Equity")
Current Step            Phase 1A COMPLETE. Docker/PostgreSQL unblocked
                        this session (WSL2 + Docker Desktop installed).
                        Step 2 (Migration): applied and verified live.
                        Step 3 (DB Tests, live): the full verification
                        sequence ran for real for the first time —
                        Migration Review (10/10 checks) -> Apply ->
                        Prisma Generate -> Seed -> verifySeed() ->
                        Trigger Tests -> Invariant Tests -> Scenario
                        Tests -> Stress Tests -> audit:db ->
                        verify:ledger. All passed. The entire Service
                        Layer (12 services + 3 Business Layer wrappers)
                        is now verified against a live database, not
                        just unit-tested.
Last Completed Task     Live-database verification of the Phase 1A
                        migration and full Service Layer. Found and
                        fixed 2 real production bugs surfaced only by
                        live execution: (1) BalanceEngineImpl.
                        getAccountBalance() and the verification
                        layer's computeAccountBalance() both hard-
                        coded the credit-normal sign convention for
                        EVERY account type, giving the wrong sign for
                        ASSET/EXPENSE accounts — made both normal-
                        balance-aware, removed a compensating
                        .negated() workaround, updated Report
                        Service's Trial Balance to classify by account
                        type. (2) JournalPostingService.reverse()/
                        post() re-mapped already-typed AppErrors
                        (e.g. the BR-02 ValidationError) through
                        mapDatabaseError(), mangling them into a
                        generic error — fixed to only re-map genuinely
                        unrecognized errors. Also fixed 5 test-only
                        defects (fixture funding gaps, a premature
                        deferred-constraint flip, an escaped test
                        transaction, a too-short stress-test timeout).
                        See CHANGELOG.md (699f962, b462d5a) for full
                        detail.
Next Planned Task       Phase 1B — Repository Layer (Repository
                        interfaces + Prisma implementations + tests;
                        explicit architectural extraction only,
                        business logic must not change) -> Phase 1C
                        (API, wiring the prepared api-contracts/ into
                        Fastify routes) -> 1D (WebSocket) -> 1E (Web).
Current Blockers        None. Docker/PostgreSQL is up and reachable;
                        the Phase 1A live-verification blocker that
                        stood since 2026-07-16 is resolved.
Test Status             205 passing live (up from 97 DB-independent-
                        only) / 3 stress tests pass separately under
                        RUN_STRESS_TESTS=1 (100/1,000/10,000 entries,
                        zero drift) / 0 failing. Typecheck clean across
                        apps/api + apps/web, including test/. Lint
                        clean. audit:db / verify:ledger: 6 passed, 1
                        expected benign warning (no money accounts in
                        the committed seed by design), 0 failed.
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

**Project foundation is closed as of 2026-07-16 (founder directive).** No new governance
documents, no new planning documents, no architecture redesign, no documentation expansion unless
required by a completed feature. Priority from here forward is implementation.

## In Progress

- Phase 1B (Repository Layer) — not yet started, next task.

## Blocked

- None.

## Next Task (in order)

1. Phase 1B — Repository Layer (interfaces + Prisma implementations + tests; explicit
   architectural extraction, business logic unchanged).
2. Phase 1C — API (wire the already-prepared `api-contracts/` into Fastify routes, including
   authentication endpoints, over the now-complete + live-verified + repository-backed Service
   Layer).
3. Phase 1D — WebSocket (notification-only events). Phase 1E — Web (existing Design System only).

## Known Issues

See [`KNOWN-ISSUES.md`](KNOWN-ISSUES.md) for the full tracked list. Headline: two real production
bugs found and fixed during first live-database verification this session (account-balance sign
convention wrong for ASSET/EXPENSE accounts; error re-mapping discarding already-typed AppErrors
in JournalPostingService) — on top of six bugs found and fixed across two hardening passes the
previous session; two low-priority accepted tradeoffs (Vite/Vitest dev-tooling audit warnings, no
SVG rasterization tool available yet).

## Progress Detail

Single-number progress across 6 phases would be misleading this early — reported at the level
that's actually informative:

| Scope                                                | Status                                           |
| ---------------------------------------------------- | ------------------------------------------------ |
| Governance / docs / branding / design system / infra | Complete                                         |
| Phase 1A, Step 1 (DB Schema)                         | Done                                             |
| Phase 1A, Step 2 (Migration)                         | Done — applied and verified live                 |
| Phase 1A, Step 3 (DB Tests)                          | Done — verified live, 205 passed / 0 failed      |
| Service Layer + business wrappers + API contracts    | Implemented, hardened, live-verified (205 tests) |
| Phase 1A overall                                     | Complete                                         |
| Phase 1B (Repository Layer)                          | Not started — next task                          |
| Phase 1C-1E, Phase 2-6                               | Not started (0%)                                 |

---

**Last Updated:** 2026-07-17 (this session — Docker/PostgreSQL unblocked, Phase 1A migration
applied and the full Service Layer verified against a live database for the first time, 2 real
production bugs found and fixed, Phase 1A declared complete)
