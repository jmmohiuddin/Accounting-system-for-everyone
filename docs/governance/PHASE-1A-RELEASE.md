# NIMIKH FOS — PHASE 1A RELEASE SNAPSHOT

**Tag:** `v1.0.0-phase-1a`
**Frozen:** 2026-07-17
**Status:** Phase 1A COMPLETE. Milestone frozen. Phase 1B (Repository Layer) begins after this
snapshot.

This document is a point-in-time freeze report — unlike `PROJECT-STATUS.md`, it is **not** a
living document and is never edited after the fact. If something here is later found wrong or
superseded, record that in `CHANGELOG.md`/`KNOWN-ISSUES.md`, not by editing this file.

---

## 1. Architecture Status

- **Version:** v4.0, LOCKED (2026-07-15). No redesign since lock; no redesign during Phase 1A.
- **Independent Architecture Audit:** 7 Critical / 6 High / 10 Medium / 6 Low findings — all
  Critical and High findings folded into v4.0 before lock.
- **Core invariants Phase 1A enforces at the database layer** (all live-verified this milestone):
  - Double-entry ledger, immutable journal (no UPDATE/DELETE ever — Trigger 5, BR-02).
  - Equity Change Rule — equity accounts change only via 5 specific entry types (Trigger 2,
    BR-24).
  - Two-Check Rule — every outflow requires both equity sufficiency and cash sufficiency
    (Trigger 3: BR-19 money-location floor, WD-02 profit-withdrawal floor, BR-25 capital-return
    cap).
  - Atomic Reversal — reversing a swept entry reverses its linked allocation in the same
    transaction (Trigger 4, BR-26).
  - Single shared PostgreSQL instance, no stored balance columns — every balance computed live
    from `journal_lines`.
- No architecture changes were required or made during Phase 1A live verification. Every bug
  found was an implementation defect against an already-correct design, not a design flaw.

## 2. Database Status

- **Migration:** `20260717200419_phase_1a_core_ledger`, applied to the live PostgreSQL instance
  (commit `b462d5a`).
- **Schema:** 5 enums, 9 tables, 9 indexes, 8 foreign keys — byte-diffed against a fresh
  `prisma migrate diff --from-empty --to-schema-datamodel schema.prisma` output before apply;
  zero drift.
- **Triggers:** 6 trigger functions, 7 trigger objects (`trg_1` through `trg_6`, with `trg_5`
  attached to both `journal_entries` and `journal_lines`) — all `DEFERRABLE INITIALLY DEFERRED`
  where the design requires multi-statement atomicity (Triggers 1 and 4), all confirmed attached
  to the correct table/event.
- **Seed:** 2 founders, 33 Chart-of-Accounts entries (29 shared + 4 per-founder), 1 open fiscal
  year (Bangladesh statutory year, 2026-07-01 to 2027-06-30), 7 default policies. Deliberately
  seeds **zero money accounts** — those are a founder-initiated business action, not seed data.
- **Prisma Client:** regenerated against the applied schema; `PrismaClient` in sync.

## 3. Verification Status

**Migration Review Package — 10/10 checks passed before apply** (schema fidelity, trigger
attachment, trigger-order safety, no duplicate triggers, no duplicate indexes/constraints, no
destructive SQL, migration-history idempotency, live syntax dry-run inside a rolled-back
transaction, no unexpected modification to Prisma-generated sections, rollback-expectation
review).

**Live verification sequence — all steps passed, in order:**

| Step                                        | Result                                                    |
| ------------------------------------------- | --------------------------------------------------------- |
| Apply migration                             | PASS                                                      |
| Prisma Generate                             | PASS                                                      |
| Seed                                        | PASS                                                      |
| verifySeed()                                | PASS (2 founders, 33 CoA, 7 policies, 1 open fiscal year) |
| Trigger Tests (6 suites)                    | PASS (47/47)                                              |
| Invariant Tests                             | PASS (21/21)                                              |
| Scenario Tests (10 worked scenarios)        | PASS (1/1 — one continuous narrative test)                |
| Stress Tests (100 / 1,000 / 10,000 entries) | PASS (3/3, zero balance drift, 461-2,125 entries/sec)     |
| `audit:db`                                  | PASS (6 passed, 1 expected benign warning, 0 failed)      |
| `verify:ledger`                             | PASS (same result)                                        |
| Full Service Layer live integration suite   | PASS (205/205, 0 failed)                                  |

**Rollback Verification (apply → rollback → reapply) — NOT performed this milestone.** See
Technical Debt below.

### Phase 1's 7 Acceptance Criteria (Dev Spec §4) — status against what 1A can prove

1. Unbalanced entry rejected at the DB layer (Trigger 1, BR-01) — **VERIFIED**
2. TRANSFER/ASSET_CONVERSION rejected on equity accounts (Trigger 2, BR-24) — **VERIFIED**
3. Two concurrent withdrawals against the _same_ money location, together exceeding its balance,
   resolve to exactly one success — **NOT DIRECTLY VERIFIED.** See Outstanding Known Issues.
4. Capital Return capped correctly — exact Architecture §10.1 worked example (Capital ৳500,000,
   Profit Share −৳600,000 → Available Capital Return ৳0) — **VERIFIED**
5. Reversing a swept entry atomically reverses its linked allocation (Trigger 4, BR-26) —
   **VERIFIED** (this was one of the two production bugs found and fixed this milestone)
6. Uneven profit split rounds down per founder, residual to 3300 (AR-09) — **VERIFIED**, both as
   a pure function and against the exact Architecture §7.1 worked example live
7. Every action reachable only via a versioned API endpoint; WebSocket delivers a live
   `equity.updated` event — **NOT YET POSSIBLE.** Requires Phase 1C (API) and 1D (WebSocket),
   neither of which exists yet. Expected at this stage, not a gap — Phase 1's Exit Test is
   defined across all of 1A-1E.

## 4. Test Summary

- **Live database suite:** 205 passed, 0 failed (up from 97 DB-independent-only before this
  milestone).
- **Stress suite** (opt-in, `RUN_STRESS_TESTS=1`): 3 passed, 0 failed. 10,000 entries in ~21.7s
  insert + ~8.4s deferred-constraint check, zero drift against the analytically-expected balance.
- **`audit:db` / `verify:ledger`:** 6 passed, 1 expected benign warning (no money accounts
  configured — by design), 0 failed.
- **Typecheck:** clean (`apps/api` + `apps/web`, including `test/`).
- **Lint:** clean (root-level `eslint . --ext .ts,.tsx`).
- **Bugs found and fixed during this milestone's live verification:** 2 production, 5 test-only
  (full detail: `CHANGELOG.md` `699f962`, `KNOWN-ISSUES.md` Resolved section).

## 5. Outstanding Known Issues

- **Same-money-location concurrent double-withdrawal race is not directly tested.** The existing
  Trigger 3 concurrency test (`trigger-3-two-check-rule.test.ts`) deliberately proves a weaker,
  related property instead — that independent money accounts in concurrent transactions enforce
  their own floor without cross-contamination — because manufacturing a genuine same-row race
  would require committing throwaway setup data into the real ledger first, and Trigger 5 makes
  that data permanently undeletable. This is a real, honest gap against Acceptance Criterion #3,
  not yet closed. Closing it needs a deliberate test-data strategy (e.g. a dedicated, clearly-
  labeled test money account accepted as permanent seed-adjacent data) — a decision for the
  founder, not one made unilaterally here.
- See `KNOWN-ISSUES.md` for the full open/resolved list; nothing else is currently Open.

## 6. Technical Debt

- **Rollback Verification (apply → rollback → reapply) has not been performed** against this
  migration. The Development Specification's own Rollback Test Requirement calls for this as a
  distinct step. No hand-written rollback/down script exists yet in `apps/api/prisma/` either.
  Both are deferred, not forgotten — should be done before a second, schema-changing migration
  makes rollback harder to reason about.
- **Trial Balance / balance-sign convention now has two independent but parallel implementations**
  (`BalanceEngineImpl.getAccountBalance()` in production, `computeAccountBalance()` in the
  verification layer) that had to be fixed in tandem this milestone for the same latent bug. This
  duplication is intentional (DECISIONS.md: the verification layer must never share code with the
  path it's meant to cross-check) but means any future normal-balance-convention change must be
  applied, and tested, in both places — a standing maintenance cost, not a defect.

## 7. Risks

- **Concurrency correctness under real multi-founder load is only partially proven.** The Two-
  Check Rule's SERIALIZABLE isolation is exercised by tests, but the specific "two simultaneous
  withdrawals from the same account" scenario Acceptance Criterion #3 names has not been. Low
  likelihood of an actual bug (SERIALIZABLE is a strong guarantee), but genuinely unverified —
  should be closed before Phase 1 is considered fully exited, not necessarily before 1B starts.
- **No rollback script exists for the applied migration.** If a future migration needs to be
  rolled back in a shared environment, there is currently no tested procedure for undoing this
  one first. Low near-term risk (no destructive migrations planned before 1B), but should not be
  allowed to compound across multiple un-rollback-tested migrations.
- **Phase 1B (Repository Layer) is a pure extraction with no live-DB safety net of its own until
  its own tests are written.** Business logic must not change during 1B by explicit founder
  instruction — the existing 205 live tests are the regression guard; any 1B change that breaks
  one of them is a signal the extraction altered behavior, not just structure.

## 8. Phase 1B Entry Checklist

- [x] Working tree completely clean (`git status` — nothing to commit).
- [x] Every governance document synchronized to current reality (`PROJECT-STATUS.md`,
      `HANDOVER.md`, `PROJECT-ROADMAP.md`, `DECISIONS.md`, `KNOWN-ISSUES.md`, `CHANGELOG.md`).
- [x] Migration committed (`b462d5a`).
- [x] All verification-framework and bug-fix code committed (`699f962`).
- [x] Governance sync committed (`5176aaf`).
- [x] This release snapshot created and committed.
- [x] Git tag `v1.0.0-phase-1a` created at the frozen commit.
- [x] Full live test suite passing (205/205) at the tagged commit.
- [x] No open blockers.

Phase 1B (Repository Layer — Repository Interfaces + Prisma Repository Implementations +
Repository Tests; explicit architectural extraction only, business logic unchanged) begins after
this checklist is complete and the tag is pushed/recorded.

---

**This snapshot is frozen.** Do not edit it to reflect later state — that's what
`PROJECT-STATUS.md` and `CHANGELOG.md` are for.
