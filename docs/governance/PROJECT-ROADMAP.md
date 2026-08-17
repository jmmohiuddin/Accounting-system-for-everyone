# NIMIKH FOS — PROJECT ROADMAP

Tracks every phase from [`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`](../../NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md)
§4. Phase scope, acceptance criteria, and exit tests are defined there in full — this file only
tracks progress and dependencies against that already-written plan. Update the bar whenever a
phase's Acceptance Criteria checklist changes state.

**Reconciled 2026-07-19** against actual implementation (this file had gone stale — see
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) for the full reconciliation,
including why "Phase 2" is tracked two different ways across this project's governance docs).

> **Reconciled again 2026-08-17** (roadmap item 0.10, audit finding AUD-73). **This file went stale
> a second time, in the same way, within a month of being fixed for exactly this.** It showed
> Phase 3 as `0% NOT STARTED` when the Bank Reconciliation Engine had shipped and been
> live-verified on 2026-07-23 (`7941561`, corrected by `5178ef5` during that verification), and it
> showed Phase 2 at ~50% when its two missing components — Asset Register and Client/Vendor Due —
> had both since shipped. Phases 4, 5 and 6 have also all moved off zero.
>
> A recurrence of the identical failure one month later is the finding worth recording here, more
> than any individual bar. The 2026-07-19 note above and the Milestones table were both correct at
> the time; the bars were not maintained alongside the feature commits that changed them, which is
> what R-12 exists to prevent. Every bar below now carries the commit and live-verification date it
> rests on, so the next drift is visible rather than inferred.
>
> Verified 2026-08-17 against 17 applied migrations, `apps/api/src/{services,routes}/`,
> `apps/web/src/pages/`, and a live `npm run audit:db` (11 passed / 1 warning / 0 failed).
>
> **Counts in this document are timestamped, not permanent.** They were taken on 2026-08-17 between
> 05:42 and 06:10 UTC, while integrity work was actively landing in this repository — a ninth ledger
> check (INV-14), a tenth trigger (fiscal period lock, P0009) and a seventeenth migration all
> arrived during that window. Re-derive from `pg_trigger`, `_prisma_migrations` and
> `runLedgerVerification`'s own array before relying on a number here. That instruction is itself
> part of the fix: the drift these corrections repair happened because counts were copied forward
> rather than re-derived.

---

## V1 Roadmap (Phases 1-6)

```
Phase 1  Ledger Foundation, Security Shell & Correct Founder Equity
         [##########] 100%  COMPLETE (1A-1E all complete). MFA/SEC-02, the one
                             originally-scoped Phase 1 item still missing on
                             2026-07-19, shipped and was live-verified
                             2026-07-20 (`218f106`), so Phase 1 now has no
                             known gap against its own scope.

Phase 2  Money In/Out + Asset Register + Client/Vendor Due + Timeline
         [##########] 100%  COMPLETE (2026-08-17). All four components:
                             Money In/Out and Timeline (2026-07-18/19),
                             Client Due (`c71898c`) and Vendor Due (`6fb5df0`),
                             both live-verified 2026-07-23; Company Asset
                             Register (`66b2264`), live-verified 2026-07-27.

Phase 3  Bank Reconciliation Engine
         [##########] 100%  COMPLETE — built `7941561`, then live-verified
                             2026-07-23, which found and fixed a real
                             outstanding-balance query bug (`5178ef5`). This
                             is the bar AUD-73 flagged as still reading 0%.

Phase 4  Engagements, Subscriptions & Budgets
         [######----] ~60%  PARTIAL. Subscriptions & Renewals COMPLETE
                             (`418ac94`, live-verified 2026-07-30). Budgets
                             PARTIAL — the register shipped (`320a1ba`,
                             live-verified 2026-08-10) but nothing computes
                             budget vs. actual. Engagements NOT built: no
                             engagements/projects/milestones/rate-card models
                             (the `Deal` entity from `7637128` is adjacent, not
                             equivalent — see VERSION-1-FEATURE-COVERAGE.md M6).

Phase 5  Goals, Financial Health, AI Insights & Founder-Grade Polish
         [#---------] ~10%  BARELY STARTED. Goals, Financial Health Score and
                             AI Insights all have zero implementation —
                             re-verified by direct search 2026-08-17, not
                             assumed. Only "Founder-Grade Polish" has moved:
                             a system-wide UI/UX pass against a 12-point
                             founder checklist (`dbb59bf`, `e9d1bd4`).

Phase 6  Automation & Hardening
         [#####-----] ~50%  PARTIAL, and out of order — hardening work landed
                             ahead of Phase 5 because it was needed sooner.
                             Verified done: Backup Engine with scheduled
                             verify-drill (`94df1a5`), nightly integrity
                             workflow, CI database seeding, full security
                             audit with all CRITICAL/IMPORTANT findings fixed
                             (`c0d36ae`), production deployment configs
                             (`edc0df7`), PWA (`af3472c`), and the 2026-08-17
                             integrity pass (semantic account roles, ERRCODE
                             mapping, the deferred-trigger commit fix, journal
                             indexes). The bar is an estimate: Phase 6's full
                             Acceptance Criteria live in the Dev Spec §4 and
                             have NOT been checked off item by item here.
                             Treat as PARTIAL-UNVERIFIED, not ~50% measured.
```

**Two standing caveats on the bars above.** (1) A bar reaching 100% means that phase's named
components exist and were live-verified; it does not mean the Dev Spec's Acceptance Criteria
checklists have been individually ticked — several remain `- [ ]` in
`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md` §4 and closing them is separate work. (2) Phases stopped
running in order somewhere around Phase 4: hardening (Phase 6) is materially further along than
Phase 5. The dependency graph below still describes what _needs_ what, but no longer describes the
sequence work actually happened in.

**Note on "Phase 2 Module 1-7":** `PROJECT-STATUS.md`/`CHANGELOG.md` use "Phase 2 Module 1-7" to
mean a different, founder-directed sequence — the seven frontend business screens (Dashboard,
Journal Workspace, Money Accounts, Chart of Accounts, Timeline, Financial Reports, Founder
Settings) that Phase 1E had deliberately deferred. That work is fully complete and is what unlocked
this roadmap's Phase 1E bar. It happens to satisfy two of this roadmap's actual Phase 2 components
(Money In/Out, Timeline) along the way, but it is not the same scope as this roadmap's Phase 2,
which still needs Asset Register and Client/Vendor Due. See
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) §1 for the full reconciliation.

_Updated 2026-08-17: the naming ambiguity this note resolves is still worth reading, but its
closing clause is no longer true — Asset Register (2026-07-27) and Client/Vendor Due (2026-07-23)
have both shipped, so this roadmap's Phase 2 is complete._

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

~~**MFA (Architecture §24 SEC-02)** was in Phase 1's original security scope and was never
implemented — see VERSION-1-FEATURE-COVERAGE.md §3. It does not block the Exit Test above (which
tests reachability and event delivery, not MFA specifically) but it is a real, previously
undocumented gap against Phase 1's full originally-planned scope.~~

**RESOLVED 2026-07-20** (`218f106`, migration `20260720043317_mfa_totp`, V1 roadmap item 3).
TOTP enrolment and verification exist, the secret is stored AES-256-GCM-encrypted (encrypted, not
hashed — a TOTP secret must be recoverable to verify a code), `mfaVerified` is no longer hardcoded
`false`, and recovery is CLI-only via `npm run auth:reset-mfa`, mirroring the password-reset path.
The paragraph above is struck rather than deleted because it is the record of a gap this project
found by reconciliation rather than by bug report — worth keeping visible.

Also worth recording against Phase 1's ledger foundation: on **2026-08-17** all `pg_trigger`
objects were confirmed present and enabled by direct query (10 at 05:45 UTC, 11 once the fiscal
period lock trigger landed later that morning), settling whether the staged trigger SQL
had ever been applied (it had, via the migrations); trigger error mapping moved to ERRCODE rather
than message-substring matching; and a real defect was found and fixed — Prisma does not throw when
a DEFERRED constraint trigger rejects at COMMIT, so callers were being told writes succeeded when
nothing was written. All nine Units of Work now force the check inside the transaction. See
`apps/api/src/repositories/shared/serializable-write.ts` and `docs/FINANCIAL-VERIFICATION.md`.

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

**Milestones added 2026-08-17** — the month this table was not updated. Every row below was already
in `CHANGELOG.md`; none of them had reached this file, which is the AUD-73 drift itself.

| Milestone                                                                          | Status                   | Date                             |
| ---------------------------------------------------------------------------------- | ------------------------ | -------------------------------- |
| Tags (V1 item 2)                                                                   | Done                     | 2026-07-19 (`8f9f54b`)           |
| MFA/TOTP — SEC-02 closed (V1 item 3)                                               | Done                     | 2026-07-20 (`218f106`)           |
| Audit Trail hash-chain + Trace (V1 item 4)                                         | Done                     | 2026-07-20 (`0902274`)           |
| **Bank Reconciliation Engine live-verified — Phase 3 complete**                    | **Done**                 | **2026-07-23** (`5178ef5`)       |
| Client Due (V1 item 6)                                                             | Done                     | 2026-07-23 (`c71898c`)           |
| Vendor Due (V1 item 7)                                                             | Done                     | 2026-07-23 (`6fb5df0`)           |
| Company Asset Register (V1 item 8) — **Phase 2 complete**                          | Done                     | 2026-07-27 (`66b2264`)           |
| Profit & Loss Report (V1 item 9)                                                   | Done                     | 2026-07-29 (`84cfb53`)           |
| Subscriptions & Renewals Register (V1 item 10)                                     | Done                     | 2026-07-30 (`418ac94`)           |
| Client Mgmt & Business Ops (Deal, Office Expense)                                  | Done                     | 2026-08-10 (`7637128`)           |
| Budgets register (V1 item 11)                                                      | Partial — no vs-actual   | 2026-08-10 (`320a1ba`)           |
| VAT Summary report (V1 item 12)                                                    | Done                     | 2026-08-10 (`ebc284a`)           |
| Documents Vault (V1 item 13)                                                       | Done                     | 2026-08-10 (`2ac2e54`)           |
| Backup Engine (V1 item 14)                                                         | Done                     | 2026-08-11 (`94df1a5`)           |
| Full security & integrity audit — all CRITICAL/IMPORTANT fixed                     | Done                     | 2026-08-11 (`c0d36ae`)           |
| Production deployment configs / PWA / UI pass                                      | Done                     | 2026-08-12 (`edc0df7`…`a3dcec9`) |
| Trigger application settled — all `pg_trigger` objects live and enabled (item 0.1) | Done                     | 2026-08-17                       |
| ERRCODE-based trigger error mapping (item 0.2, TR-DB-01)                           | Done                     | 2026-08-17                       |
| Deferred-trigger COMMIT defect found and fixed (`serializable-write`)              | Done                     | 2026-08-17                       |
| INV-03 and INV-14 checks added — verification engine now 9 checks                  | Done                     | 2026-08-17                       |
| Journal performance indexes, with proven rollback                                  | Done                     | 2026-08-17                       |
| Fiscal period lock enforced — Trigger 10 / P0009 (PL-01, PL-02)                    | Done                     | 2026-08-17                       |
| Semantic account roles — AUD-27 closed, account codes no longer keys               | Done                     | 2026-08-17                       |
| CI database seeding + nightly integrity workflow                                   | Done                     | 2026-08-17                       |
| **Governance documents corrected (item 0.10, AUD-70…73)**                          | **Done**                 | **2026-08-17**                   |
| Flaky-test stabilization (item 0.7)                                                | **Diagnosed, NOT fixed** | Open — see below                 |

**Open, diagnosed, not fixed (roadmap item 0.7).** ~15 tests fail intermittently. Cause is
established: every test file runs against **one shared development database** in parallel. With
`--no-file-parallelism` the whole suite passes; in parallel, 8-13 fail at random. The fix is
per-test database isolation. Recorded as an open milestone rather than quietly omitted, because
this table's credibility is the thing roadmap item 0.10 is repairing.

---

**Last Updated:** 2026-08-17
