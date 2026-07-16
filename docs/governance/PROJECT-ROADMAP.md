# NIMIKH FOS — PROJECT ROADMAP

Tracks every phase from [`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`](../../NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md)
§4. Phase scope, acceptance criteria, and exit tests are defined there in full — this file only
tracks progress and dependencies against that already-written plan. Update the bar whenever a
phase's Acceptance Criteria checklist changes state.

---

## V1 Roadmap (Phases 1-6)

```
Phase 1  Ledger Foundation, Security Shell & Correct Founder Equity
         [##--------] ~15-20%   IN PROGRESS

Phase 2  Money In/Out + Asset Register + Client/Vendor Due + Timeline
         [----------] 0%        NOT STARTED (depends on Phase 1)

Phase 3  Bank Reconciliation Engine
         [----------] 0%        NOT STARTED (depends on Phase 2)

Phase 4  Engagements, Subscriptions & Budgets
         [----------] 0%        NOT STARTED (depends on Phase 2-3)

Phase 5  Goals, Financial Health, AI Insights & Founder-Grade Polish
         [----------] 0%        NOT STARTED (depends on Phase 1-4)

Phase 6  Automation & Hardening
         [----------] 0%        NOT STARTED (depends on all prior phases)
```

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
    [#####-----] ~50%   IN PROGRESS
    Step 1 (DB Schema)            DONE
    Step 2 (DB Migration)         BLOCKED on Docker
    Step 3 (DB Tests)             Code complete, not run live
    Step 4 (Service Layer)        DONE, ahead of schedule (non-DB-dependent
                                   exception) -- 12 services + 3 Business
                                   Layer wrappers, hardened, unverified live
    (API contracts prepared ahead of Step 5, for Phase 1C)
    Step 11 (Documentation)       Ongoing, current for what exists

1B  Repository Layer (Repository Interfaces + Prisma Repository
    Implementations + Repository Tests)
    [----------] 0%    NOT STARTED -- explicit architectural extraction the
                        founder requested: Service Layer depends only on
                        repository interfaces, never Prisma directly.
                        Business logic does not change in this phase.
                        Gated on live verification of 1A passing completely.

1C  API (Authentication, Founder, Money Account, Journal, Timeline,
    Dashboard, Report endpoints)
    [----------] 0%    NOT STARTED -- api-contracts/ (DTOs, mappers,
                        pagination/error types) already built ahead of
                        this, so it is mostly wiring once it starts.

1D  WebSocket (journal.posted, journal.reversed, founder.updated,
    equity.updated, money-account.updated, dashboard.updated,
    timeline.updated) -- notification only, never the source of truth
    [----------] 0%    NOT STARTED

1E  Web (Dashboard, Journal, Timeline, Founder, Money Accounts, Reports --
    existing Design System only, no financial calculations in React)
    [----------] 0%    NOT STARTED
```

Phase 1's own 7 Acceptance Criteria (Dev Spec §4) are all DB-behavior assertions (unbalanced
entry rejected, Trigger 1 test, Trigger 2 concurrency test, BR-25 capital-return-cap worked
example, Trigger 3 atomicity, AR-09 rounding, WebSocket `equity.updated` delivery) — **none can
pass without a live database**, which is why Phase 1 progress is gated almost entirely on the
Docker blocker in [`PROJECT-STATUS.md`](PROJECT-STATUS.md).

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

| Milestone                                   | Status            | Date                   |
| ------------------------------------------- | ----------------- | ---------------------- |
| Architecture v1.0 drafted                   | Done              | 2026-07-15             |
| Architecture locked at v4.0                 | Done              | 2026-07-15             |
| Infrastructure scaffolding complete         | Done              | 2026-07-15             |
| Branding + Design System complete           | Done              | 2026-07-16             |
| 11-step pipeline + governance rules adopted | Done              | 2026-07-16             |
| Phase 1A Step 1 (schema) committed          | Done              | 2026-07-16 (`ede459f`) |
| Financial Verification Framework built      | Done, uncommitted | 2026-07-16             |
| Docker Desktop confirmed running            | Pending           | —                      |
| First live migration applied                | Pending           | —                      |
| Phase 1A fully verified against live DB     | Pending           | —                      |
| Phase 1 (Service Layer/API/UI) started      | Pending           | —                      |
| Phase 1 Exit Test passed                    | Pending           | —                      |

---

**Last Updated:** 2026-07-16
