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
Current Git Commit      f46fe84 (HEAD) — working tree CLEAN
Current Branch          master
Current Phase           Phase 1 ("Ledger Foundation, Security
                        Shell & Correct Founder Equity")
Current Step            Phase 1A (sub-phase). Step 1 (DB Schema)
                        done. Step 2 (Migration) and Step 3 (DB
                        Tests, live) both still blocked on Docker.
                        Working ahead of Step 2-3, non-DB-dependent
                        only (founder-authorized exception, see
                        DECISIONS.md): the full Service Layer is now
                        implemented — Core Financial Engine (Journal
                        Posting, Balance, Equity, Transaction,
                        Reference Number) + Business Services
                        (Founder, Money Account, Chart of Accounts,
                        Journal Query, Timeline, Financial
                        Calculation, Report) — 12 services total, all
                        typechecked and unit-tested, UNVERIFIED
                        against a live database.
Last Completed Task     Built the 7-service Business Services layer
                        on top of the Core Financial Engine: Founder,
                        Money Account, Chart of Accounts, Journal
                        Query, Timeline (with TL-08 sweep
                        suppression), Financial Calculation (Money
                        Snapshot, Runway), Report (Trial Balance,
                        Founder Equity Statement) — every one reads
                        balances/entries exclusively through the
                        Core Engine, never a second computation.
Next Planned Task       Founder confirms Docker Desktop is actually
                        reachable, then: migrate (Migration Review
                        Rule) -> run the now-103 currently-skipped DB
                        tests for real (all 12 services' integration
                        suites plus the 6 trigger suites) -> only
                        then is the Service Layer considered verified
                        (not just typechecked/unit-tested) -> begin
                        Phase 4 (API layer).
Current Blockers        Docker Desktop still not detected from this
                        agent's tool environment (re-confirmed
                        2026-07-16, multiple times) — per founder
                        instruction this is treated as an external
                        prerequisite handled on the founder's local
                        machine, not re-diagnosed here. This blocks
                        Step 2, Step 3, and live verification of the
                        entire Service Layer built so far.
Test Status             65 passing (DB-independent, up from 11) /
                        103 pending (written, correctly skip with no
                        live DB; up from 67) / 168 total. Typecheck
                        clean across apps/api + apps/web, including
                        test/. Lint clean.
Documentation Status    Current. Per founder directive, only
                        PROJECT-STATUS.md / CHANGELOG.md /
                        HANDOVER.md are the primary targets for
                        routine updates now; KNOWN-ISSUES.md and
                        DECISIONS.md still get entries when
                        something concrete happens (a bug found, a
                        decision made), not on a schedule.
Last Updated Timestamp  2026-07-16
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

**Project foundation is closed as of 2026-07-16 (founder directive).** No new governance
documents, no new planning documents, no architecture redesign, no documentation expansion unless
required by a completed feature. Priority from here forward is implementation.

## In Progress

- Docker Desktop confirmation (founder's own action item — treated as an external prerequisite
  per founder instruction, not re-diagnosed by the agent)
- Full Service Layer (12 services): implemented and unit-tested, awaiting live-database
  verification before it can be considered done per the 11-step pipeline's own completion criteria

## Blocked

- **Docker Desktop not confirmed reachable.** This blocks: migration, live trigger testing, seed
  - verifySeed(), `audit:db`, `verify:ledger`, and live verification of the entire Service Layer
    built so far. Per the founder's explicit instruction, this is now a human-in-the-loop hand-off
    point, not something the agent re-diagnoses — see DECISIONS.md.

## Next Task (in order)

1. Founder runs `docker compose up -d postgres` and confirms it's healthy.
2. Generate migration (`prisma migrate dev --create-only`), paste in `triggers.sql`, **get
   founder approval on the full SQL** (Migration Review Rule — never blind-applied), then apply.
3. `prisma generate`, run seed + `verifySeed()`.
4. Run the 6 trigger suites + invariant suite + all 12 services' integration suites for real
   (103 currently-skipped tests).
5. `audit:db`, `verify:ledger`, Rollback Test Requirement (apply -> rollback -> reapply).
6. Only then is Phase 1A's Step 3/4 considered actually done — begin Phase 4 (API layer: REST
   endpoints over the now-complete 12-service Service Layer, per the founder's own
   implementation order).

## Known Issues

See [`KNOWN-ISSUES.md`](KNOWN-ISSUES.md) for the full tracked list. Headline: Docker Desktop
(blocking, High priority); a real pre-existing bug found and fixed this session (the test
harness's `withRollback` was passing `isolation` instead of Prisma's actual `isolationLevel`
option, silently running every DB test outside Serializable isolation — never caught because
`test/` was excluded from typecheck, which is also now fixed); two low-priority accepted
tradeoffs (Vite/Vitest dev-tooling audit warnings, no SVG rasterization tool available yet).

## Progress Detail

Single-number progress across 6 phases would be misleading this early — reported at the level
that's actually informative:

| Scope                                                         | Status                                                                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Governance / docs / branding / design system / infra          | Complete                                                                   |
| Phase 1A, Step 1 (DB Schema)                                  | Done                                                                       |
| Phase 1A, Step 2 (Migration)                                  | Blocked on Docker                                                          |
| Phase 1A, Step 3 (DB Tests)                                   | Code complete, unverified live                                             |
| Service Layer, 12 services (implementation-ahead-of-schedule) | Implemented, typechecked, unit-tested (65 tests) — unverified live         |
| Phase 1 overall (Architecture §4)                             | In progress — none of the 7 Acceptance Criteria can pass without a live DB |
| Phase 2-6                                                     | Not started (0%)                                                           |

---

**Last Updated:** 2026-07-16 (this session — full 12-service Service Layer built and
unit-tested: Core Financial Engine + Business Services, pre-existing test-harness isolation bug
found and fixed, test/ typecheck gate added)
