# NIMIKH FOS — PROJECT ROADMAP

Tracks every phase from [`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`](../../NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md)
§4. Phase scope, acceptance criteria, and exit tests are defined there in full — this file only
tracks progress and dependencies against that already-written plan. Update the bar whenever a
phase's Acceptance Criteria checklist changes state.

**Reconciled 2026-07-19** against actual implementation (this file had gone stale — see
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) for the full reconciliation,
including why "Phase 2" is tracked two different ways across this project's governance docs).

---

## V1 Roadmap (Phases 1-6)

```
Phase 1  Ledger Foundation, Security Shell & Correct Founder Equity
         [##########] 100%  COMPLETE (1A-1E all complete; MFA/SEC-02 is the one
                             originally-scoped Phase 1 item not yet built — see
                             VERSION-1-FEATURE-COVERAGE.md)

Phase 2  Money In/Out + Asset Register + Client/Vendor Due + Timeline
         [#####-----] ~50%  PARTIAL — Money In/Out and Timeline are complete
                             (built as part of this session's "Phase 2 Module 1-7"
                             business-screen buildout, see note below). Asset
                             Register and Client/Vendor Due are NOT started: zero
                             backend tables/services/routes exist for either.

Phase 3  Bank Reconciliation Engine
         [----------] 0%        NOT STARTED (depends on Phase 2)

Phase 4  Engagements, Subscriptions & Budgets
         [----------] 0%        NOT STARTED (depends on Phase 2-3)

Phase 5  Goals, Financial Health, AI Insights & Founder-Grade Polish
         [----------] 0%        NOT STARTED (depends on Phase 1-4)

Phase 6  Automation & Hardening
         [----------] 0%        NOT STARTED (depends on all prior phases)
```

**Note on "Phase 2 Module 1-7":** `PROJECT-STATUS.md`/`CHANGELOG.md` use "Phase 2 Module 1-7" to
mean a different, founder-directed sequence — the seven frontend business screens (Dashboard,
Journal Workspace, Money Accounts, Chart of Accounts, Timeline, Financial Reports, Founder
Settings) that Phase 1E had deliberately deferred. That work is fully complete and is what unlocked
this roadmap's Phase 1E bar. It happens to satisfy two of this roadmap's actual Phase 2 components
(Money In/Out, Timeline) along the way, but it is not the same scope as this roadmap's Phase 2,
which still needs Asset Register and Client/Vendor Due. See
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) §1 for the full reconciliation.

Future Version work (Architecture §30 — multi-entity, FX/ERQ, USD payroll, international
compliance, etc.) begins only after Phase 6, and only by explicit founder decision to open a new
major version. It is not on this roadmap.

---

## Phase 1 — Detail (current phase)

Phase 1 was resequenced by explicit founder direction: build the core ledger before Founder
Login, since "the ledger is the expensive-to-change permanent foundation, auth is cheap to redo
later" (see [`DECISIONS.md`](DECISIONS.md)). **Sub-phase breakdown updated 2026-07-16** — the
founder's own later, more granular build order folds Founder Login into 1C (API, as
"Authentication endpoints") rather than keeping it as its own sub-phase; this supersedes the
original 1A/1B/1C split below it. Phase 1 is tracked as five sub-phases:

```
1A  Core Ledger Schema, Triggers & Verification Framework
    [##########] 100%   COMPLETE — frozen as `v1.0.0-phase-1a` (2026-07-17)
    Step 1 (DB Schema)            DONE
    Step 2 (DB Migration)         DONE -- applied and verified live (`b462d5a`)
    Step 3 (DB Tests)             DONE -- 205 tests passed live, 0 failed
                                   (`699f962`). Rollback Verification
                                   (apply -> rollback -> reapply) DONE
                                   2026-07-19 -- hand-written rollback.sql
                                   for both migrations + `npm run
                                   verify:rollback` drill against a
                                   disposable scratch database; see
                                   KNOWN-ISSUES.md "Resolved"
    Step 4 (Service Layer)        DONE, ahead of schedule -- 12 services + 3
                                   Business Layer wrappers, hardened,
                                   verified live
    (API contracts prepared ahead of Step 5, for Phase 1C)
    Step 11 (Documentation)       Ongoing, current for what exists

1B  Repository Layer (Repository Interfaces + Prisma Repository
    Implementations + Repository Tests)
    [##########] 100%   COMPLETE (`350ba24`, 2026-07-17) -- 9 repository
                        interfaces (Founder, Account, MoneyAccount,
                        Journal, JournalLine, FiscalPeriod, Policy,
                        ReferenceNumber, Report), one Prisma
                        implementation each. All 12 services rewired to
                        constructor-inject repositories -- zero Service
                        depends on PrismaClient directly. Business logic
                        unchanged (pure extraction): 215/215 tests pass,
                        0 regressions against the 205 Phase 1A baseline.

1C  API (Authentication, Founder, Money Account, Journal, Timeline,
    Dashboard, Report endpoints)
    [##########] 100%   COMPLETE (`975959d`, migration `a9be1a2`, 2026-07-17) --
                        shared infra (correlation ids, metrics, audit log,
                        OpenAPI-from-zod), Argon2id auth with refresh-token
                        rotation and replay defense, `requireFounder`
                        authorization, 8 controller domains / 25+ endpoints.
                        245/245 tests, 0 regressions.

1D  WebSocket (journal.posted, journal.reversed, founder.updated,
    equity.updated, money-account.updated, dashboard.updated,
    timeline.updated) -- notification only, never the source of truth
    [##########] 100%   COMPLETE (`e7e2300`, 2026-07-17) -- transport-agnostic
                        InMemoryEventBus, typed 10-event catalog, post-commit-
                        only publishing, WebSocket as one bus subscriber.
                        263/263 tests, 0 regressions.

1E  Web (Dashboard, Journal, Timeline, Founder, Money Accounts, Reports --
    existing Design System only, no financial calculations in React)
    [##########] 100%   COMPLETE -- delivered in two stages: the platform
                        itself (`bd5d148`/`aef6e3b`, 2026-07-18 -- API SDK,
                        Auth Context, TanStack Query, Realtime, routing, no
                        business screens yet, by explicit founder scope), then
                        the seven business screens this roadmap's own 1E line
                        names, delivered as "Phase 2 Module 1-7" in
                        PROJECT-STATUS.md/CHANGELOG.md (`5769cf3` through
                        `b705bc3`, 2026-07-18/19). 504/504 tests, 0
                        regressions. See VERSION-1-FEATURE-COVERAGE.md §1 for
                        why this work carries the "Phase 2" label elsewhere.
```

Phase 1's own 7 Acceptance Criteria (Dev Spec §4) are all DB-behavior assertions. With 1A complete,
5 of 7 are directly verified live: unbalanced entry rejected (Trigger 1/BR-01), TRANSFER/
ASSET_CONVERSION rejected on equity accounts (Trigger 2/BR-24), BR-25 capital-return-cap exact
Architecture §10.1 worked example, atomic reversal of a swept allocation (Trigger 4/BR-26), AR-09
rounding exact Architecture §7.1 worked example. 1 of 7 (same-money-location concurrent double-
withdrawal race resulting in exactly one success) is only partially verified — see
PHASE-1A-RELEASE.md "Outstanding Known Issues," carried forward as open technical debt, not
resolved by this reconciliation. The 7th (API-only reachability + a live WebSocket `equity.updated`
delivery) is now satisfied — Phase 1C (API) and 1D (WebSocket) both completed and live-verified
2026-07-17, so **Phase 1's Exit Test (defined across all of 1A-1E) has passed**; see the Milestones
table below.

**MFA (Architecture §24 SEC-02)** was in Phase 1's original security scope and was never
implemented — see VERSION-1-FEATURE-COVERAGE.md §3. It does not block the Exit Test above (which
tests reachability and event delivery, not MFA specifically) but it is a real, previously
undocumented gap against Phase 1's full originally-planned scope.

---

## Dependencies

```
Phase 1A ──> Phase 1B ──> Phase 1C ──> Phase 1 Exit Test
                                          │
                                          v
Phase 2 ──> Phase 3 ──> Phase 4 ──> Phase 5 ──> Phase 6
```

- Phase 2 needs Phase 1's ledger + equity engine (invoices/expenses post through it).
- Phase 3 (Reconciliation) needs Phase 2's Money & transaction data to reconcile against.
- Phase 4 (Budgets/Subscriptions/Engagements) needs Phase 2's category/vendor data.
- Phase 5 (Health Score/Insights/Goals) needs Phase 2-4's data to compute against.
- Phase 6 (Hardening) is last by definition — it hardens what already exists.

No phase has ever been found to require reopening a prior phase's schema — this is the specific
property the pre-lock Architecture Audit exists to have guaranteed (see Architecture §32,
Self-Review point 1).

---

## Milestones

| Milestone                                                                                          | Status      | Date                              |
| -------------------------------------------------------------------------------------------------- | ----------- | --------------------------------- |
| Architecture v1.0 drafted                                                                          | Done        | 2026-07-15                        |
| Architecture locked at v4.0                                                                        | Done        | 2026-07-15                        |
| Infrastructure scaffolding complete                                                                | Done        | 2026-07-15                        |
| Branding + Design System complete                                                                  | Done        | 2026-07-16                        |
| 11-step pipeline + governance rules adopted                                                        | Done        | 2026-07-16                        |
| Phase 1A Step 1 (schema) committed                                                                 | Done        | 2026-07-16 (`ede459f`)            |
| Financial Verification Framework built                                                             | Done        | 2026-07-16                        |
| Docker Desktop confirmed running                                                                   | Done        | 2026-07-17                        |
| First live migration applied                                                                       | Done        | 2026-07-17 (`b462d5a`)            |
| Phase 1A fully verified against live DB                                                            | Done        | 2026-07-17 (`699f962`)            |
| Phase 1A frozen (`v1.0.0-phase-1a`)                                                                | Done        | 2026-07-17                        |
| Phase 1B (Repository Layer) complete                                                               | Done        | 2026-07-17 (`350ba24`)            |
| Phase 1C (API) complete                                                                            | Done        | 2026-07-17 (`975959d`)            |
| Phase 1D (Event Platform) complete                                                                 | Done        | 2026-07-17 (`e7e2300`)            |
| Phase 1E (Frontend platform) complete                                                              | Done        | 2026-07-18 (`bd5d148`, `aef6e3b`) |
| Phase 1E business screens ("Phase 2 Module 1-7") complete                                          | Done        | 2026-07-19 (`5769cf3`…`b705bc3`)  |
| **Phase 1 Exit Test passed**                                                                       | **Done**    | **2026-07-17**                    |
| Phase 2 partially complete (Money In/Out, Timeline done; Asset Register, Client/Vendor Due remain) | In Progress | 2026-07-19                        |
| Documentation reconciliation (this file, HANDOVER.md, DECISIONS.md, VERSION-1-FEATURE-COVERAGE.md) | Done        | 2026-07-19                        |
| V1 Implementation Roadmap produced (18 items, Tier 1/2/3)                                          | Done        | 2026-07-19                        |
| Rollback Verification Test — apply → rollback → reapply proven (roadmap item 1)                    | Done        | 2026-07-19                        |

---

**Last Updated:** 2026-07-19
