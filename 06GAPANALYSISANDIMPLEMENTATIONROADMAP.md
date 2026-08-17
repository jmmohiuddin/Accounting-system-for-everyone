# Document 6 — Gap Analysis & Implementation Roadmap

**Product:** Nimikh Books (working name), evolving from N-FOS
**Inputs:** Documents 1–5
**Status:** v1.0 — the build plan
**Date:** 2026-08-17

---

## Part 1 — Gap Analysis

### 1.1 Method

Every requirement from Documents 2 and 3 was compared against the actual N-FOS working tree. Status is assigned from code inspection, never from documentation — four of the project's own governance documents are materially stale (Document 5 §11.4), so documentation is not evidence.

| Status        | Meaning                                                                                |
| ------------- | -------------------------------------------------------------------------------------- |
| **Complete**  | Exists, works, meets the requirement                                                   |
| **Partial**   | Exists, does not fully meet the requirement                                            |
| **Missing**   | Does not exist                                                                         |
| **Incorrect** | Exists and produces a wrong result, or enforces nothing while appearing to             |
| **Refactor**  | Exists and is correct for its current purpose, but its shape blocks the target product |

Priority: **P0** blocks everything downstream · **P1** MVP · **P2** Phase 2 · **P3** Phase 3.

---

### 1.2 Platform and tenancy

| Requirement                               | Existing                                                                        | Status        | Gap                                                                                                                           | Action                                                         | Pri    |
| ----------------------------------------- | ------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------ |
| Multi-tenant data model                   | None. No `businessId` on any table                                              | **Missing**   | Every table is implicitly one company's                                                                                       | Add `Business`; add `business_id` everywhere; backfill one row | **P0** |
| Tenant isolation at DB level              | None                                                                            | **Missing**   | Isolation would rest entirely on query discipline                                                                             | PostgreSQL RLS + session variable + repository guard           | **P0** |
| User identity separate from equity holder | `Founder` is identity, auth principal, equity holder and actor FK on ~20 tables | **Refactor**  | This coupling is _why_ the two-founder assumption reached the engine                                                          | Split into `User`, `BusinessMembership`, `Owner`               | **P0** |
| Role model                                | None. Authorization layer explicitly declines to model roles                    | **Missing**   | Nothing to extend                                                                                                             | Build 5 roles with a server-side permission matrix             | **P0** |
| Account lifecycle                         | CLI-only password setting; no signup, invite or reset                           | **Missing**   | Unusable by any real customer                                                                                                 | Signup, invitation, verification, reset, session management    | **P0** |
| Ownership percentages                     | Hard 50/50 divide-by-two; verification **hard-fails** unless exactly 2 founders | **Incorrect** | A third user breaks ledger verification                                                                                       | Replace with `Owner.ownershipPercent`; sums-to-100 constraint  | **P0** |
| Multi-instance realtime                   | In-memory event bus, in-process WebSocket                                       | **Refactor**  | A second instance breaks realtime                                                                                             | Redis Streams behind the existing bus interface                | P1     |
| Job scheduler                             | **None anywhere in the codebase**                                               | **Missing**   | Blocks depreciation, prepaid release, deferred recognition, interest accrual, scheduled verification, backups, every reminder | BullMQ + worker fleet                                          | **P0** |
| Tenant-partitioned storage                | One shared local directory; one process-wide backup key                         | **Refactor**  | Cross-tenant exposure risk                                                                                                    | S3-compatible, tenant-prefixed keys                            | P1     |
| Per-tenant audit sequencing               | Single global monotonic sequence, by explicit decision                          | **Refactor**  | Does not partition; leaks activity volume                                                                                     | Scope `sequence` to `businessId`                               | P1     |

### 1.3 Accounting core

| Requirement                            | Existing                                                                     | Status        | Gap                                                                                                                               | Action                                                             | Pri    |
| -------------------------------------- | ---------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------ |
| Single write gateway                   | `JournalPostingService` with in-transaction variants                         | **Complete**  | —                                                                                                                                 | Add tenant scoping only                                            | —      |
| Entry balances                         | Deferred trigger + service validation                                        | **Complete**  | **`triggers.sql` header says "STAGED SQL, NOT YET APPLIED"**                                                                      | **Verify against the live DB before anything else**                | **P0** |
| Immutability                           | Trigger on UPDATE/DELETE                                                     | **Complete**  | Same deployment question                                                                                                          | Same verification                                                  | **P0** |
| Minimum two lines                      | App-level only; a zero-line entry passes `0 = 0` at the DB                   | **Partial**   | Bypassable by any direct writer                                                                                                   | Deferred trigger T-02                                              | P1     |
| Entry-type / account-type consistency  | Only the equity rule constrains it                                           | **Partial**   | An expense-typed entry can credit revenue                                                                                         | Validation V-08                                                    | P1     |
| Trigger error mapping                  | Matched by **message substring**, never verified against a live DB           | **Incorrect** | Integrity rejections may return 500 instead of 422 — one confirmed instance already                                               | Map by `ERRCODE`; test every trigger against real PostgreSQL       | **P0** |
| Money-location floor                   | Current-total check with no date filter, not deferred                        | **Incorrect** | A backdated entry can drive a historical balance negative undetected; line ordering is load-bearing                               | Point-in-time, deferred                                            | P1     |
| Derived balances, no stored aggregates | Held absolutely                                                              | **Complete**  | —                                                                                                                                 | —                                                                  | —      |
| Balance as-of any date                 | Money accounts only; trial balance is current-moment                         | **Partial**   | Every financial report needs point-in-time                                                                                        | `asOf` on every balance method                                     | P1     |
| System-wide debits = credits check     | `computeSystemWideTotals` exists, **never called**                           | **Incorrect** | The headline invariant is not asserted                                                                                            | Wire into verification                                             | P1     |
| Fiscal period locking                  | Model exists; **exactly one reference in the codebase — its own definition** | **Incorrect** | Published statements are not reproducible                                                                                         | Trigger T-07 + close engine                                        | **P0** |
| Semantic account roles                 | Account codes hard-coded as string literals in services                      | **Missing**   | No business with a different chart can be onboarded                                                                               | `Account.systemRole` + `resolveAccount()`                          | **P0** |
| Chart of accounts CRUD                 | Read-only; fixed at seed                                                     | **Missing**   | A business cannot add an account                                                                                                  | Full CRUD, templates, hierarchy                                    | **P0** |
| Profit/loss allocation sweep           | Fully implemented, proved, tested — **no production caller**                 | **Incorrect** | Profit share never moves; the withdrawal floor always blocks; `3900` permanently zero; the atomic-reversal trigger can never fire | **Delete it.** Replace with the standard period close (AC-182…185) | P1     |
| Accrual basis                          | Cash-basis only; invoices and bills never post                               | **Incorrect** | **No correct Balance Sheet is possible**                                                                                          | The M3 conversion — §2.4                                           | **P0** |

### 1.4 Subledgers

| Requirement              | Existing                                                   | Status                | Gap                                                        | Action                               | Pri       |
| ------------------------ | ---------------------------------------------------------- | --------------------- | ---------------------------------------------------------- | ------------------------------------ | --------- |
| Customers                | Full CRUD, search, activity                                | **Complete**          | —                                                          | Add `businessId`                     | —         |
| Invoices                 | Numbered, lines, terms, VAT                                | **Partial**           | One revenue account per invoice, not per line; never posts | Per-line revenue account; AR posting | P1        |
| Receipts                 | Posts revenue at receipt                                   | **Incorrect**         | Under accrual this double-counts revenue                   | Post cash and reduce AR              | **P0**    |
| Receipt allocation       | One receipt to one invoice                                 | **Missing**           | Cannot express partial or bulk payment                     | `ReceiptAllocation`                  | P1        |
| Credit notes             | None                                                       | **Missing**           | —                                                          | Build                                | P2        |
| AR aging                 | Computed correctly; rendered as one line of dashboard text | **Partial**           | No report, no matrix, no drill-down                        | Aging report page                    | P1        |
| Customer statements      | None                                                       | **Missing**           | —                                                          | Build                                | P1        |
| Bad debt write-off       | None                                                       | **Missing**           | —                                                          | Build                                | P1        |
| Vendors, bills, payments | Mirror of the above                                        | **Partial/Incorrect** | Same issues                                                | Same fixes                           | **P0**/P1 |
| Money locations          | Bank/wallet/cash, live balances, transfers                 | **Complete**          | —                                                          | —                                    | —         |
| Bank reconciliation      | Full import→match→resolve→report pipeline                  | **Complete**          | Import requires typing exact CSV headers                   | Keep; improve import UX              | P2        |

### 1.5 Missing domain engines

| Requirement                                        | Existing                                           | Status        | Action                                            | Pri                                                                                                                                                                                                                                               |
| -------------------------------------------------- | -------------------------------------------------- | ------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inventory (perpetual and periodic)                 | None                                               | **Missing**   | Full engine, layers, movements, consumption       | P2                                                                                                                                                                                                                                                |
| Costing: FIFO, LIFO, weighted average, specific ID | None                                               | **Missing**   | All four                                          | P2                                                                                                                                                                                                                                                |
| COGS engine                                        | None                                               | **Missing**   | Per-sale and period-end, with the worksheet       | P2                                                                                                                                                                                                                                                |
| Stock counts and shrinkage                         | None                                               | **Missing**   | Build                                             | P2                                                                                                                                                                                                                                                |
| Depreciation (SL, DDB, UOP)                        | None. `6700 Depreciation` seeded, never posted     | **Missing**   | Full engine + schedules + auto-posting            | P2                                                                                                                                                                                                                                                |
| Accumulated depreciation                           | No contra account exists                           | **Missing**   | Build                                             | P2                                                                                                                                                                                                                                                |
| Disposal gain/loss vs. book value                  | Measured against **original cost**                 | **Incorrect** | Fix once depreciation exists                      | P2                                                                                                                                                                                                                                                |
| Intangibles and amortization                       | None                                               | **Missing**   | Build (shares the depreciation engine)            | P2                                                                                                                                                                                                                                                |
| Prepaid expenses                                   | `1300 Prepayments` seeded, never posted            | **Missing**   | Register + release schedules                      | P1                                                                                                                                                                                                                                                |
| Deferred revenue                                   | `2200 Deferred Revenue` seeded, never posted       | **Missing**   | Register + recognition schedules                  | P1                                                                                                                                                                                                                                                |
| Accrued expenses / revenue                         | `2600 Accrued Expenses` seeded, never posted       | **Missing**   | Adjusting entries                                 | P1                                                                                                                                                                                                                                                |
| Loans with interest accrual                        | None                                               | **Missing**   | Register + schedule + **current/long-term split** | **P1** — the split is a Balance Sheet line (AC-154, FR-151), so it cannot lag the Balance Sheet. An MVP Balance Sheet without it presents every term loan wholly as long-term, understating current liabilities and overstating the current ratio |
| Period close and closing entries                   | None. `3900` clearing account seeded, never posted | **Missing**   | Close engine + checklist                          | **P0**                                                                                                                                                                                                                                            |
| Opening balances                                   | `OPENING_BALANCE` entry type exists, never posted  | **Missing**   | Wizard + suspense account                         | P1                                                                                                                                                                                                                                                |

### 1.6 Reporting

| Report                             | Existing                               | Status       | Action                                                                         | Pri    |
| ---------------------------------- | -------------------------------------- | ------------ | ------------------------------------------------------------------------------ | ------ |
| Trial Balance                      | Current-moment only                    | **Partial**  | Add `asOf`, adjusted toggle, abnormal explanations, the honest limitation note | P1     |
| Income Statement                   | Exists as P&L                          | **Partial**  | Add COGS, gross profit, new classification, comparatives, basis toggle         | P1     |
| **Balance Sheet**                  | None                                   | **Missing**  | Build — depends entirely on the accrual conversion                             | **P0** |
| **Statement of Retained Earnings** | None                                   | **Missing**  | Build — depends on the close engine                                            | **P0** |
| **Cash Flow Statement**            | None                                   | **Missing**  | Both presentations from one classified source                                  | P2     |
| Cash vs. accrual comparison        | None                                   | **Missing**  | Build                                                                          | P1     |
| Financial ratios (all 11)          | None                                   | **Missing**  | Build with formula, inputs, reading, limitation                                | P2     |
| AR/AP aging reports                | Backend buckets only                   | **Partial**  | Report pages                                                                   | P1     |
| Inventory valuation                | None                                   | **Missing**  | Build                                                                          | P2     |
| Fixed asset schedule               | None                                   | **Missing**  | Build                                                                          | P2     |
| Founder equity statement           | Since-inception only                   | **Refactor** | Becomes the multi-owner equity statement with period bounds                    | P1     |
| VAT summary                        | Output VAT only, flat 5%, no input VAT | **Partial**  | Move to the tax module; add input VAT                                          | P3     |
| Verification report                | Engine exists; no user-facing report   | **Partial**  | Surface it                                                                     | P1     |
| Accountant pack                    | None                                   | **Missing**  | Build                                                                          | P1     |
| Drill-through from every figure    | None                                   | **Missing**  | Build — a cross-cutting requirement                                            | P1     |

### 1.7 Experience

| Requirement                         | Existing                                                                   | Status       | Gap                                                                          | Action                                                      | Pri    |
| ----------------------------------- | -------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------- | ------ |
| Business-action capture             | 8 actions, plain-language picker, "Paid from"/"Received into" labels       | **Partial**  | ~60% of Simple Mode already built and working                                | Extend to the full catalogue                                | P1     |
| **Plain-language confirmation**     | None — posting navigates to the accountant-facing debit/credit table       | **Missing**  | The single largest UX gap                                                    | Build; generate from the posted entry                       | **P0** |
| Simple / Accounting mode separation | None; both layers always visible                                           | **Missing**  | Beginners always see the journal, chart of accounts and debit/credit columns | Mode toggle as a presentation layer                         | P1     |
| Onboarding                          | **None of any kind**                                                       | **Missing**  | A new user lands on empty states                                             | Setup wizard + checklist                                    | **P0** |
| Learning layer                      | None. No tooltip primitive exists; one explanatory string in the whole app | **Missing**  | Nothing teaches                                                              | Glossary, term tooltips, contextual first-time explanations | P1     |
| "What did this do to my books?"     | None                                                                       | **Missing**  | —                                                                            | Build                                                       | P1     |
| Design system                       | 237-line documented system, enforced by review                             | **Complete** | —                                                                            | Carry forward; add `Tooltip`                                | —      |
| Accessibility                       | WCAG-aware throughout                                                      | **Complete** | —                                                                            | Maintain                                                    | —      |
| Empty states                        | Systematic across 27 screens                                               | **Complete** | —                                                                            | —                                                           | —      |
| Global search                       | None                                                                       | **Missing**  | —                                                                            | Command palette                                             | P1     |
| Notifications                       | Ephemeral toasts only                                                      | **Missing**  | No centre, no email, no reminders                                            | Build                                                       | P2     |
| Import                              | Bank statements only, with manual header typing                            | **Partial**  | No account, customer, vendor, product or opening-balance import              | Build with mapping and dry-run                              | P2     |
| Export                              | CSV + print on 4 report pages                                              | **Partial**  | No whole-company export, no accountant pack                                  | Build                                                       | P1     |
| Mobile capture                      | PWA installed, mobile-first stated                                         | **Partial**  | No camera capture flow                                                       | Build                                                       | P2     |

### 1.8 Quality and operations

| Requirement                              | Existing                                                                                                            | Status        | Action                                                                                                                      | Pri          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Test suite                               | 1,004 tests, one-file-per-trigger, atomicity, scenarios, invariants                                                 | **Complete**  | Extend; keep the discipline                                                                                                 | —            |
| Concurrent same-location withdrawal test | **Never written** — the project's own acceptance criterion #3                                                       | **Missing**   | Write it; add the inventory equivalent                                                                                      | **P0**       |
| Flaky tests                              | ~15 core-ledger concurrency/stress tests                                                                            | **Partial**   | Isolate per-test databases                                                                                                  | P1           |
| Test type-checking                       | Vitest does not type-check; a separate `tsc` run is the only guard                                                  | **Partial**   | Wire into CI                                                                                                                | P1           |
| CI seeding                               | **No `db seed` step**, while DB-gated suites run                                                                    | **Incorrect** | Those suites run against an empty database                                                                                  | Add the step | **P0** |
| Integrity gates in CI                    | `verify:rollback`, `audit:db`, `verify:audit-trail`, `backup:verify-drill` all exist as commands, **none is in CI** | **Missing**   | Wire into nightly                                                                                                           | P1           |
| E2E tests                                | None                                                                                                                | **Missing**   | Playwright on critical paths                                                                                                | P1           |
| Tenant isolation tests                   | N/A                                                                                                                 | **Missing**   | Every repository method, in CI                                                                                              | **P0**       |
| Deployment                               | Hand-written single-VM runbook, **never run**                                                                       | **Missing**   | Automated pipeline, staging + production                                                                                    | P1           |
| Observability                            | pino + a metrics plugin; no collector, dashboard or alerting                                                        | **Partial**   | OpenTelemetry, alerting                                                                                                     | P1           |
| Backups                                  | Manual command, manual off-site copy                                                                                | **Partial**   | Automated, scheduled, tested                                                                                                | P1           |
| Governance documents                     | 4 materially stale                                                                                                  | **Incorrect** | Correct them in week 1 — in a project that treats status documents as binding, a stale status document is a process failure | **P0**       |

### 1.9 Gap summary

Counted mechanically from the rows in §1.2–§1.8. One row (vendors, bills and payments in §1.4) carries a combined Partial/Incorrect status and is counted once, as Incorrect.

| Area               | Rows   | Complete | Partial | Missing | Incorrect | Refactor |
| ------------------ | ------ | -------- | ------- | ------- | --------- | -------- |
| Platform & tenancy | 10     | 0        | 0       | 5       | 1         | 4        |
| Accounting core    | 15     | 4        | 3       | 2       | 6         | 0        |
| Subledgers         | 10     | 3        | 2       | 4       | 1         | 0        |
| Domain engines     | 14     | 0        | 0       | 13      | 1         | 0        |
| Reporting          | 15     | 0        | 5       | 9       | 0         | 1        |
| Experience         | 14     | 3        | 4       | 7       | 0         | 0        |
| Quality & ops      | 12     | 1        | 4       | 5       | 2         | 0        |
| **Total**          | **90** | **11**   | **18**  | **45**  | **11**    | **5**    |

**Reading this table.** Weighted by engineering effort rather than row count, roughly 40% of the target product exists in some usable form — the ledger core, the audit chain, the reconciliation engine and the test suite are a large share of the work and a small share of the rows. (Document 4 K.2 counts _concepts_ unweighted and lands at 19% carrying forward. Both are correct measures of different things.)

The 11 **Incorrect** items matter more than the 45 Missing ones: a missing feature costs time, an incorrect one costs trust and propagates into everything built on top of it. Six of the eleven are direct consequences of the cash-basis ledger.

---

## Part 2 — The critical path

### 2.1 The dependency chain that determines everything

```
  Trigger deployment verified          ← nothing is guaranteed until this is known
            ↓
  Multi-tenancy + identity + roles     ← no second business can exist without it
            ↓
  Semantic account roles + CoA CRUD    ← no business with its own chart can be onboarded
            ↓
  ACCRUAL CONVERSION                   ← the highest-risk step in the plan
            ↓
  Fiscal periods + period close        ← statements are not reproducible without it
            ↓
  Balance Sheet · Retained Earnings    ← impossible before both of the above
            ↓
  Inventory → COGS → Gross Profit
  Assets → Depreciation
  Adjustments → schedules              ← all require the scheduler
            ↓
  Cash Flow Statement                  ← requires a complete classified accrual set
            ↓
  Financial ratios                     ← requires a Balance Sheet
```

**Any plan that sequences "Balance Sheet" before "accrual conversion", or "depreciation" before "scheduler", is wrong** and will require the work to be done twice.

### 2.1a Two dependencies an earlier draft of this roadmap got wrong

**The loan register must precede the Balance Sheet.** A term loan's next twelve months of principal is a _current_ liability and the remainder is long-term — a Chapter 2 concept from the source, formalized as AC-154 and required by FR-151. An earlier draft placed the loan register in Phase 10 while the Balance Sheet shipped in Phase 5, which would have produced an MVP Balance Sheet presenting every term loan wholly as long-term: current liabilities understated, current ratio overstated, and no flag telling the reader. The loan register is now Phase 4.10.

**The close checklist can only list steps whose engines exist.** FR-140 describes a checklist including depreciation, amortization and inventory adjustments. Those engines land in Phases 8 and 9. The Phase 4 checklist therefore ships with the steps it can actually perform — reconciliation, prepaid, deferred revenue, accruals, loan interest — and **grows** as engines land, rather than displaying steps that silently do nothing. A checklist item that cannot run is worse than an absent one, because the user believes it ran.

### 2.2 Why tenancy comes first, before any accounting work

It is tempting to build the Balance Sheet first — it is the most visible gap and it demos well. That would be a mistake. Adding `business_id` to a table with production data and no RLS is a straightforward migration. Adding it to fifteen _new_ tables built without it, plus retrofitting RLS across a doubled schema, is several times the work and carries far more risk of a leak. Tenancy is the cheapest it will ever be right now.

The same argument applies to semantic account roles: every new engine will reference accounts. If roles land first, none of them can hard-code a code. If roles land later, every engine written in between has to be revisited — which is exactly how N-FOS accumulated eight hard-coded account-code literals across its services.

### 2.3 Why the accrual conversion is the highest risk

It is the only item in the plan that **changes the meaning of existing data** rather than adding to it. Everything else is additive.

Specifically: every historical invoice and bill must retroactively produce an AR or AP entry as of its issue date, and every existing receipt and payment entry must be reversed and reposted against AR and AP instead of revenue and expense. Get it wrong and the historical books are silently misstated — a failure mode with no obvious symptom.

**It is done without mutating a single posted row.** An earlier draft proposed re-pointing the existing entries in place, which would have required disabling the immutability trigger immediately after Phase 0 established that it works. The compliant path — new dated entries plus reversal-and-replacement pairs, all tagged as one migration batch — leaves a visible record that the basis of the books changed on a particular date. That is the right outcome: it is exactly what an accountant reviewing the conversion needs to see, and it means the rule that makes the ledger trustworthy has no exceptions, not even for us.

**Mandatory validation gates, all three of which must pass or the migration rolls back:**

1. The trial balance still balances, before and after.
2. Total revenue and total expense for every historical period are **unchanged under the cash-basis view** — because cash-basis reporting must reproduce exactly what the old system said.
3. AR and AP balances after conversion equal the figures the existing application-side due calculation produces independently. Two computations, arrived at differently, must agree.

The migration runs on a full production clone first, with a complete before-and-after trial balance diff reviewed by a human. It is reversible. Nothing else proceeds until all three gates pass.

### 2.4 Why the sweep gets deleted rather than fixed

N-FOS's per-transaction 50/50 profit sweep is fully implemented with a written correctness proof, and it has never run. The instinct is to wire it up. That is wrong for three reasons:

1. It encodes a fixed two-owner 50/50 split that the generalized product cannot carry.
2. It duplicates what period close does correctly and conventionally — revenue and expense accumulate, then close to retained earnings through Income Summary. That is the model the source describes and the model every accountant expects.
3. A continuous sweep makes the Income Statement's own accounts a moving target mid-period, which complicates every report for no benefit.

Delete it. The rounding function and its correctness proof are worth keeping for the optional owner-allocation feature.

---

## Part 3 — Roadmap

### Phase 0 — Verify and stabilize (2 weeks)

**Nothing is built in this phase. Its entire purpose is to establish what is actually true.**

| #    | Task                                                                                                                     | Exit                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| 0.1  | **Verify whether `triggers.sql` was ever applied to the live database.** Query `pg_trigger` directly                     | Documented answer; if unapplied, applied via a reviewed migration          |
| 0.2  | Verify how Prisma surfaces trigger exceptions against a live database; fix the error mapping to use `ERRCODE`            | Every trigger has a test asserting the correct typed error and HTTP status |
| 0.3  | Fix the vendor-payment 500-instead-of-422 mapping bug                                                                    | Test asserts 422                                                           |
| 0.4  | Add the missing indexes: `journal_entries(entry_date)`, `journal_entries(entry_type)`, `journal_lines(journal_entry_id)` | Migration applied; query plans verified                                    |
| 0.5  | Wire `computeSystemWideTotals` into the verification run; correct the "eight checks" comment                             | Verification asserts INV-03                                                |
| 0.6  | Write the concurrent same-money-location withdrawal test                                                                 | Test exists and passes                                                     |
| 0.7  | Stabilize the ~15 flaky tests via per-test database isolation                                                            | Three consecutive green CI runs                                            |
| 0.8  | Add `prisma db seed` to CI; wire test type-checking into CI                                                              | CI green with DB-gated suites actually running                             |
| 0.9  | Wire the four integrity gates into a nightly CI job                                                                      | Nightly job green                                                          |
| 0.10 | **Correct the four stale governance documents**                                                                          | Each reflects reality as of HEAD                                           |
| 0.11 | Delete the dead allocation sweep; keep the rounding function                                                             | Grep finds no dead path                                                    |
| 0.12 | Fix the duplicate object key in the due calculation                                                                      | —                                                                          |

**Exit criteria:** the team can state, with evidence, exactly which integrity guarantees are enforced and which are aspirational. Until then, every downstream estimate is a guess.

---

### Phase 1 — Foundation (6 weeks) · **P0**

**Goal:** a second business can exist, with its own users, roles and chart of accounts.

| #    | Slice                       | Deliverable                                                                                                                             |
| ---- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1  | Tenancy schema              | `Business`, `business_id` on every table, backfilled to one row; every index updated                                                    |
| 1.2  | RLS                         | Policies on every business-scoped table; session-variable context plugin; repository guard; `BYPASSRLS` reserved for migrations         |
| 1.3  | Tenant isolation tests      | Cross-tenant access attempted through every repository method; zero rows; runs in CI                                                    |
| 1.4  | Identity                    | `User`, `BusinessMembership`, `Owner`; migrate the two founders; preserve all historical attribution                                    |
| 1.5  | Roles                       | Five-role permission matrix, enforced server-side on every endpoint                                                                     |
| 1.6  | Account lifecycle           | Signup, email verification, invitations, password reset, session and device management                                                  |
| 1.7  | Ownership                   | `ownershipPercent`, sums-to-100 constraint; **remove the two-founder hard failure from verification**; replace with the ownership check |
| 1.8  | Event broker                | Redis Streams behind the existing bus interface; multi-instance verified                                                                |
| 1.9  | Job scheduler               | BullMQ, worker fleet, idempotent job contract, run history                                                                              |
| 1.10 | Object storage              | S3-compatible, tenant-prefixed keys; migrate existing documents                                                                         |
| 1.11 | Per-tenant audit sequencing | `sequence` scoped to `businessId`; chain re-verified                                                                                    |

**Exit:** two businesses coexist with zero cross-tenant leakage under adversarial testing; a new user signs up, creates a business, invites a colleague, and both work in it with different roles.

---

### Phase 2 — Chart of accounts and roles (3 weeks) · **P0**

| #   | Slice                   | Deliverable                                                                                              |
| --- | ----------------------- | -------------------------------------------------------------------------------------------------------- |
| 2.1 | Account model extension | `systemRole`, `liquidityClass`, `expenseClass`, `cashFlowClass`, `parentAccountId`, `isContra`           |
| 2.2 | Role resolution         | `resolveAccount(businessId, role)`; **every hard-coded account code literal removed from every service** |
| 2.3 | Chart of accounts CRUD  | Create, update, archive, hierarchy, validation                                                           |
| 2.4 | Templates               | Service, retail and mixed templates with all roles bound; template selection at setup                    |
| 2.5 | Retire `OTHER`          | Reclassify its accounts to the five standard types                                                       |
| 2.6 | Simple-Mode categories  | The category presentation over accounts, with no codes visible                                           |

**Exit:** a business creates a chart from a template, renames and renumbers every account, and every engine keeps working.

---

### Phase 3 — Accrual conversion (5 weeks) · **P0 · highest risk**

| #   | Slice                   | Deliverable                                                                                                                                                                                                                                                                                         |
| --- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 | Posting rules           | Invoice issue → debit AR, credit revenue. Bill record → credit AP, debit expense/inventory/asset                                                                                                                                                                                                    |
| 3.2 | Settlement rules        | Receipt → debit cash, credit AR. Payment → debit AP, credit cash                                                                                                                                                                                                                                    |
| 3.3 | Allocation              | `ReceiptAllocation`, `PaymentAllocation`; partial and bulk settlement                                                                                                                                                                                                                               |
| 3.4 | Per-line revenue        | Invoice lines carry their own revenue account                                                                                                                                                                                                                                                       |
| 3.5 | **Historical backfill** | Dated AR/AP entries for every existing invoice and bill; **reversal-plus-replacement** for every existing receipt and payment entry, tagged as one identifiable migration batch. **No posted row is mutated** — immutability is not suspendable for a migration (Document 1 C-12, Document 3 §14.3) |
| 3.6 | **Validation gates**    | All three gates from §2.3, run on a production clone, human-reviewed                                                                                                                                                                                                                                |
| 3.7 | Cash-basis view         | Reporting filter reproducing the old behaviour exactly                                                                                                                                                                                                                                              |
| 3.8 | Basis on every report   | Stated on output; INV-18                                                                                                                                                                                                                                                                            |
| 3.9 | Bad debt write-off      | Action + posting rule                                                                                                                                                                                                                                                                               |

**Exit:** AR and AP carry correct GL balances; the trial balance includes them; the cash-basis view reproduces every historical period's figures exactly.

---

### Phase 4 — Periods and close (4 weeks) · **P0**

| #    | Slice                   | Deliverable                                                                                                                                                                                                            |
| ---- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1  | Period enforcement      | Trigger T-07; backfill historical periods as `LOCKED`                                                                                                                                                                  |
| 4.2  | Core adjustments        | Prepaid register, deferred revenue register, accrued expense, accrued revenue — with schedules                                                                                                                         |
| 4.3  | Scheduled posting       | Adjustment schedules post via the scheduler, idempotently, respecting locks                                                                                                                                            |
| 4.4  | Adjustment proposals    | `proposeAdjustments` with amounts, entries and one-sentence explanations                                                                                                                                               |
| 4.5  | Close checklist         | Dependency-ordered, with blockers named                                                                                                                                                                                |
| 4.6  | Closing entries         | The four-step sequence through Income Summary to Retained Earnings                                                                                                                                                     |
| 4.7  | Post-close verification | Temporary accounts zero; Income Summary zero; RE change = NI − distributions; failure blocks the lock                                                                                                                  |
| 4.8  | Lock and reopen         | Privileged, reasoned, audit-logged, reversible                                                                                                                                                                         |
| 4.9  | Opening balances        | Migration wizard + suspense account                                                                                                                                                                                    |
| 4.10 | **Loan register**       | Principal, rate, term, repayment schedule; monthly interest accrual; **current-vs-long-term split at any reporting date**. Pulled forward from Phase 10 because the Balance Sheet in Phase 5 depends on it — see §2.1a |

**Exit:** a business closes a month, the statements reproduce identically on re-run, and a posting attempt into that period is rejected from every path including scheduled jobs.

---

### Phase 5 — Statements (4 weeks) · **P0/P1**

| #   | Slice                              | Deliverable                                                                                                                                                 |
| --- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5.1 | Balance engine `asOf`              | Every method accepts a point-in-time date                                                                                                                   |
| 5.2 | **Balance Sheet**                  | Sections, contra netting, comparatives, the loan current-vs-long-term split from 4.10, an income tax payable line, and the equation assertion in the footer |
| 5.3 | **Statement of Retained Earnings** | Roll-forward, per owner, presented as the bridge                                                                                                            |
| 5.4 | Income Statement rebuild           | COGS and gross profit placeholders, new classification, comparatives, basis toggle                                                                          |
| 5.5 | Trial Balance rebuild              | `asOf`, adjusted toggle, abnormal-balance explanations, the honest limitation note                                                                          |
| 5.6 | Cross-statement tie-outs           | INV-09, INV-10 as continuous verification                                                                                                                   |
| 5.7 | Drill-through                      | Every figure on every report, including subtotals                                                                                                           |
| 5.8 | Cash vs. accrual comparison        | Side by side with differences itemized                                                                                                                      |
| 5.9 | PDF rendering                      | Headless Chromium; one template serving screen and print                                                                                                    |

**Exit:** all three available statements balance, tie out to each other, and every figure drills through to its entries.

---

### Phase 6 — Simple Mode and onboarding (5 weeks) · **P0/P1**

| #    | Slice                           | Deliverable                                                                     |
| ---- | ------------------------------- | ------------------------------------------------------------------------------- |
| 6.1  | Action catalogue                | Server-defined actions with input schemas; client forms generated from them     |
| 6.2  | Full action set                 | The complete posting-rule catalogue from Document 1 §3                          |
| 6.3  | **Plain-language confirmation** | Generated from the posted entry; states what changed and the resulting balances |
| 6.4  | "Show me the accounting"        | The entry, line by line, described in words                                     |
| 6.5  | Mode separation                 | Simple / Accounting toggle as a presentation layer over identical data          |
| 6.6  | Onboarding                      | Business setup wizard, checklist, resumable, non-blocking                       |
| 6.7  | Learning layer                  | Glossary, term tooltips, contextual first-time explanations                     |
| 6.8  | Simple-Mode undo                | Reversal, described as a correction                                             |
| 6.9  | Mobile capture                  | Camera receipt capture attached at record time                                  |
| 6.10 | Global search                   | Command palette across every entity                                             |

**Exit:** a user with no accounting knowledge completes setup and records ten transactions with zero accounting decisions, and the integrity engine confirms all ten are correct.

---

### Phase 7 — Receivables, payables and handoff (4 weeks) · **P1**

Aging report pages with drill-down · customer and vendor statements · invoice branding, quotes, credit and debit notes · payment calendar · recurring invoices and bills · verification report surfaced to users · **the accountant pack** · full report export.

**Exit:** an accountant completes a quarterly review from the pack alone, asking the owner for nothing.

---

### MVP release gate

Everything through Phase 7. **The gate is not a feature list — it is these six assertions, each independently verified:**

1. A service business keeps a full accrual set of books, closes a month, and produces a Balance Sheet, Income Statement and Statement of Retained Earnings that tie out.
2. A non-accountant records ten transactions with zero accounting decisions and zero errors.
3. Ledger verification passes on every tenant, continuously.
4. Cross-tenant isolation holds under adversarial testing.
5. An external accountant reviews the books and finds no structural error.
6. A closed period's statements reproduce identically after any subsequent activity.

---

### Phase 8 — Inventory and COGS (6 weeks) · **P2**

Products · perpetual and periodic systems · FIFO, LIFO, weighted average, specific identification · layers, movements, consumption records · purchases with returns, discounts and freight · the two-entry perpetual sale · periodic COGS worksheet term by term · stock counts, variance and shrinkage · valuation report · gross profit on the Income Statement and Dashboard · the method-comparison preview · low-stock alerts.

**Exit:** scenarios S-02 through S-05 pass with hand-computed expected values, and the same physical facts demonstrably produce three different COGS figures under three methods.

---

### Phase 9 — Fixed assets and depreciation (5 weeks) · **P2**

Asset register with categories and defaults · capitalize-or-expense guidance · straight-line, double declining balance with final-period true-up, units of production · schedules displayed before posting · scheduled auto-posting · accumulated depreciation contra accounts · **disposal gain/loss corrected to measure against book value** · intangibles with the shorter-life rule · amortization · fixed asset and intangible schedules for the accountant pack.

**Exit:** scenarios S-06 through S-09 pass; accumulated depreciation never exceeds depreciable cost under any method or timing.

---

### Phase 10 — Cash flow and ratios (4 weeks) · **P2**

Cash-flow classification on every account · **Cash Flow Statement in both presentations from one source**, asserted to produce identical net change, with the compound-entry apportionment rule of Document 3 §5.8 · **all eleven ratios** with formula, linked inputs, reading and limitation · trend charts · dashboard health section. (The loan register moved to Phase 4.10 — see §2.1a.)

**Exit:** scenarios S-18 and S-21 pass; every ratio traces to its statement lines.

---

### Phase 11 — Import, notifications, polish (4 weeks) · **P2**

Full import with header auto-detection, mapping preview, per-row validation, dry-run and atomic commit · improved bank statement import · notification centre, email and push · reminders for overdue, due, close and renewals · bulk actions · saved views · keyboard shortcuts · performance work against the §12 targets.

---

### Phase 12 — Tax and regional (Phase 3 scope)

Tax module contract · Bangladesh VAT with input and output, exemptions, net position and return summary · multi-currency with FX revaluation · budgeting and variance · cash flow forecasting · projects and job costing · public API.

---

## Part 4 — Sequencing rules

Rules that govern how work is done, independent of what is being built.

| #    | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-01 | **Vertical slices only.** Every slice ships schema through UI through test. No horizontal layers, no "we'll add the UI later".                                                                                                                                                                                                                                                                                                                      |
| R-02 | **The eleven-step pipeline holds**, unchanged from N-FOS: schema → migration → DB tests → service → API → API tests → events → UI → UI tests → manual verification → documentation.                                                                                                                                                                                                                                                                 |
| R-03 | **Migration review rule holds.** Generated → reviewed line by line → approved by a human → applied. Never blind-applied.                                                                                                                                                                                                                                                                                                                            |
| R-04 | **Rollback test requirement holds.** Every non-additive migration has hand-written rollback SQL, proven apply → rollback → apply on a scratch database.                                                                                                                                                                                                                                                                                             |
| R-05 | **Per-trigger test suite rule holds.** One file per trigger, with positive, negative, boundary and concurrency cases.                                                                                                                                                                                                                                                                                                                               |
| R-06 | **No posting rule ships without a test** asserting its exact debit and credit treatment against a hand-computed expectation.                                                                                                                                                                                                                                                                                                                        |
| R-07 | **No report ships without a scenario test** with hand-computed expected figures.                                                                                                                                                                                                                                                                                                                                                                    |
| R-08 | **No engine ships without its invariant wired into the verification engine.**                                                                                                                                                                                                                                                                                                                                                                       |
| R-09 | **Every verification check must be provably able to fail** — a test that manufactures the corrupt state and asserts detection.                                                                                                                                                                                                                                                                                                                      |
| R-10 | **Verification code is never shared with production code.** Duplication is the point.                                                                                                                                                                                                                                                                                                                                                               |
| R-11 | **No hard-coded account codes, ever.** Roles only. A code review that lets one through is the failure.                                                                                                                                                                                                                                                                                                                                              |
| R-12 | **Governance documents are updated in the same commit** as the change they describe. A commit that changes project state is not complete until the status document reflects it.                                                                                                                                                                                                                                                                     |
| R-13 | **No new scope mid-phase.**                                                                                                                                                                                                                                                                                                                                                                                                                         |
| R-14 | **Manual live verification per feature**, using realistic business scenarios — never `test123` data.                                                                                                                                                                                                                                                                                                                                                |
| R-15 | **Closing and adjusting entries are always specified as explicit debits and credits**, never as arrows. Arrow notation means "closed into" to an accountant and "debit → credit" to an engineer, and two of the four closing steps invert between those readings.                                                                                                                                                                                   |
| R-16 | **Identifier namespaces are distinct and never reused**: `AC-nnn` accounting concepts · `F-nn` formulas · `INV-nn` invariants · `CM-nn` concept modules · `M-nn` product modules · `FR-nn` product requirements · `GAC-nn` global acceptance criteria · `TR-xxx-nn` technical requirements · `AUD-nn` audit findings · `S-nn` test scenarios · `T-nn` target triggers · `RK-nn` risks. A reference that does not resolve unambiguously is a defect. |

---

## Part 5 — Risks

| #     | Risk                                                                                  | Impact                                                   | Likelihood                                                                                                                                                                                                                                          | Mitigation                                                                                                                                                                                                          |
| ----- | ------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RK-01 | **The accrual backfill silently misstates history**                                   | Catastrophic — wrong books with no symptom               | Medium                                                                                                                                                                                                                                              | Three independent validation gates; production clone first; human-reviewed trial balance diff; reversible migration                                                                                                 |
| RK-02 | **Triggers were never deployed**, so integrity was never enforced                     | Severe — existing data may already violate invariants    | Unknown until Phase 0.1                                                                                                                                                                                                                             | Verify first; if unapplied, run full verification over all existing data before trusting any of it                                                                                                                  |
| RK-03 | Tenant isolation leaks                                                                | Catastrophic — cross-business data exposure              | Low with RLS, high without                                                                                                                                                                                                                          | RLS as authority plus repository guard plus adversarial tests in CI                                                                                                                                                 |
| RK-04 | Inventory costing produces wrong COGS                                                 | Severe — misstated profit and assets                     | Medium                                                                                                                                                                                                                                              | Hand-computed scenario tests per method; layer consumption records make every figure traceable                                                                                                                      |
| RK-05 | Depreciation schedules drift from posted entries                                      | Moderate                                                 | Medium                                                                                                                                                                                                                                              | Schedule rows link to their entries; verification re-derives book value                                                                                                                                             |
| RK-06 | Concurrency: double-spend on a money location or double-consumption of stock          | Severe                                                   | Medium                                                                                                                                                                                                                                              | `SERIALIZABLE` with row locking; the untested race from Phase 0.6 written first; explicit concurrency scenarios                                                                                                     |
| RK-07 | Simple Mode hides something that matters, and a user makes a bad decision             | Severe — a trust failure, not a bug                      | Medium                                                                                                                                                                                                                                              | Every simplification must be provably lossless; the accountant-facing view is always complete; confirmations are generated from posted entries                                                                      |
| RK-08 | Scope creep from the source's breadth                                                 | Moderate                                                 | High                                                                                                                                                                                                                                                | Document 4 is the checklist; nothing outside it ships; phase gates are hard                                                                                                                                         |
| RK-09 | Performance degrades as ledgers grow                                                  | Moderate                                                 | Medium                                                                                                                                                                                                                                              | Indexes first, measured; materialized snapshots only at close, only if measured need, always with a derivable authority                                                                                             |
| RK-10 | The team optimizes away the deliberate verification duplication                       | Severe — removes the only independent check              | Medium                                                                                                                                                                                                                                              | R-10; comments at both sites explaining why, as N-FOS already does                                                                                                                                                  |
| RK-11 | Governance drift recurs — documents go stale again                                    | Moderate                                                 | High (it has already happened four times)                                                                                                                                                                                                           | R-12 enforced in review; a CI check that flags a status document older than the last state-changing commit                                                                                                          |
| RK-12 | A cross-document identifier collision causes an engineer to implement the wrong thing | Moderate                                                 | Medium — it has already occurred three times in this document set (`F-nn` meaning both a formula and an audit finding, `M-nn` meaning both a concept module and a product module, trigger numbers differing between the current and target schemes) | Namespaces are now distinct (`F-nn` formulas, `AUD-nn` findings, `CM-nn` concept modules, `M-nn` product modules, `GAC-nn` acceptance criteria); every trigger reference states which scheme it uses                |
| RK-13 | Closing-entry direction is implemented backwards from arrow notation                  | Severe — a wrong-signed close corrupts retained earnings | Medium                                                                                                                                                                                                                                              | Every closing step is stated as explicit debit and credit in Documents 1 §3.7, 2 FR-142 and 3 §5.7. Arrow notation is banned in all three, because it reads as "closed into" in one and "debit → credit" in another |

---

## Part 6 — Effort summary

| Phase | Focus                                | Weeks | Cumulative |
| ----- | ------------------------------------ | ----- | ---------- |
| 0     | Verify and stabilize                 | 2     | 2          |
| 1     | Tenancy, identity, platform          | 6     | 8          |
| 2     | Chart of accounts and roles          | 3     | 11         |
| 3     | **Accrual conversion**               | 5     | 16         |
| 4     | Periods, close and the loan register | 5     | 21         |
| 5     | Statements                           | 4     | 25         |
| 6     | Simple Mode and onboarding           | 5     | 30         |
| 7     | Receivables, payables, handoff       | 4     | 34         |
| —     | **MVP release gate**                 | —     | **34**     |
| 8     | Inventory and COGS                   | 6     | 40         |
| 9     | Assets and depreciation              | 5     | 45         |
| 10    | Cash flow and ratios                 | 4     | 49         |
| 11    | Import, notifications, polish        | 4     | 53         |
| —     | **Phase 2 complete**                 | —     | **53**     |
| 12    | Tax, multi-currency, regional        | 12+   | 65+        |

Estimates assume a team of 2–3 engineers working at the quality bar the existing codebase already sets — which is high, and is the reason these numbers are not smaller. They are deliberately not compressed: a project whose defining claim is that its books can be trusted cannot buy schedule with correctness.

---

## Part 7 — The five decisions to make before Phase 1

Each of these changes the plan materially, and each is a judgement call rather than a technical fact.

| #   | Decision                                                                                                                                               | Recommendation                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Does the existing Nimikh business migrate onto the multi-tenant product, or stay on N-FOS as a frozen system while the new product is built fresh?** | **Migrate.** Real data with real history is the only honest test of the accrual conversion, and building the conversion against synthetic data would prove nothing.                                                                                 |
| 2   | **Is the MVP accrual-only, or must cash-basis reporting ship with it?**                                                                                | **Ship both.** The cash-basis view is the migration's own validation gate — it must reproduce the old figures exactly — so it is not extra work, it is the proof.                                                                                   |
| 3   | **Does the product launch as multi-tenant SaaS, or as a single-tenant deployment per customer?**                                                       | **Multi-tenant.** Single-tenant defers the tenancy work rather than removing it, and every month of deferral makes it more expensive.                                                                                                               |
| 4   | **Retail or service first?**                                                                                                                           | **Service.** It reaches a complete, correct set of books fastest, because inventory is the largest single engine and it is not on the critical path to a correct Balance Sheet.                                                                     |
| 5   | **Keep the N-FOS governance process, or lighten it for a larger team?**                                                                                | **Keep it, and fix its drift.** The eleven-step pipeline, migration review and per-trigger test rules are why the existing ledger is trustworthy. The four stale documents are a process failure to correct, not evidence the process is too heavy. |

---

## Part 8 — Decisions taken (2026-08-17)

Two of the questions above have now been answered by the product owner. Both are recorded here rather than in a commit message, because a later reader who finds single-tenant code and a document recommending multi-tenancy needs to know which one is current.

### D-01 · Multi-tenancy is deferred; the MVP ships single-tenant

**This overrides the recommendation in Part 7, decision 3.** That recommendation ("Multi-tenant — single-tenant defers the tenancy work rather than removing it, and every month of deferral makes it more expensive") is still believed to be correct on the merits. It was overridden deliberately on sequencing grounds, not because the reasoning was found wanting.

**What is being deferred.** FR-01 (business creation and tenant provisioning), FR-08 (invite users, assign roles), FR-144's privileged-role requirement for reopening a period, FR-191's per-tenant audit sequencing, INV-16 (no cross-tenant rows), TR-SEC-01/02/03 (RLS and the tenant guard) and TR-AUTH-01 (retiring `Founder` as the auth principal). PRD §41 lists multi-tenancy as MVP scope item 1, so **the MVP as shipped will not meet PRD §41's first bullet.** That is the cost, stated plainly.

**Current state, so nobody has to rediscover it.** There is no `Business` or `Tenant` model and no `business_id`/`tenant_id` column on any of roughly forty tables. Zero tables have `relrowsecurity` set. `plugins/authorization.ts` implements no role hierarchy and no permission matrix, and says so explicitly in its own header. `founders` remains the auth principal, and passwords are set only through `cli/set-password.ts` — never an API endpoint.

**Why now was judged the wrong moment.** The change touches the schema, every repository query and both auth plugins simultaneously. Eleven workstreams were in flight across `prisma/`, six API service directories and most of `apps/web/src` when the decision was taken, and a half-applied concurrent migration had already occurred once during this work. Landing a schema-wide sweep into that is how you get a corrupt migration and a lost afternoon.

**What this does _not_ excuse.** Nothing about deferring tenancy weakens the accounting core. Every invariant, trigger and verification check remains in force. Three items that read as tenancy work are in fact independently valuable and are **not** deferred: T-05's gap-free entry numbering is already correct and merely global rather than per-business; T-12 is correctly implemented in application code and the TRD's own escape clause says it should not be a trigger at all; and the two-founder hard failure in the verification engine (`ledger-verification.ts:304-311`) is being removed now under TR-VER-03, because failing an entire nightly integrity run for any business that is not exactly two founders is a defect regardless of how many tenants exist.

**The retrofit cost, honestly.** Adding tenancy later means a second sweep across the whole schema, a backfill for every existing row, and revisiting every repository query. The estimate in Part 6 does not shrink by deferring; it is deferred, not avoided, exactly as the original recommendation warned.

### D-02 · The fixed 50/50 founder equity engine is retired now

Two equity models coexisted. `equity-engine.service.ts:115-121` split profit evenly between exactly two founders — hard-throwing unless `founders.length === 2` — and credited per-founder `PROFIT_SHARE` accounts, with only the rounding residual reaching Retained Earnings. `close-service/closing-entries.ts` drains Income Summary into Retained Earnings as the four-step close requires. **Both drained the same Income Summary, so had both ever run, profit would have been allocated twice.**

PRD §11.6 explicitly supersedes the fixed-50/50, two-founder governance (SEC-01). The close-service model therefore wins, and the 50/50 path is being removed. It was unreachable at the time of the decision — no route called it — which is why removal is low-risk today and would not have stayed so.

**Deliberately not built:** full N-owner equity (PRD §11.4, arbitrary ownership percentages with a sum-to-100 invariant, and T-11 enforcing it). That requires an `Owner` model, which is entangled with D-01. The retirement is being done so that N-owner equity can be added later without unpicking it.

**Consequence to watch.** Until N-owner equity lands, the product supports exactly one ownership arrangement: profit accumulates in Retained Earnings and owner-specific equity movement happens only through capital contributions and drawings. That is correct accounting and it is a genuine product limitation. It should be stated in the product's own limitations copy, not just here.

### D-03 · FR-184's "readiness" is undefined, and is deliberately not built

FR-184 says the product "suggests Accounting Mode when a user's behaviour indicates readiness". **The PRD defines readiness nowhere**, and nothing in the codebase observes behaviour: `mode/mode-context.tsx` persists one string to `localStorage`, and the only behavioural state that exists anywhere is `first-run-storage.ts` recording that a learning note was dismissed.

Building it would have meant inventing the signals, the store and the threshold, then shipping a prompt whose trigger nobody could defend. **The cost of a false positive here is unusually high**: §2.3 states that staying in Simple mode permanently is a _success_, not incomplete adoption, so a prompt that fires on the wrong founder does not merely annoy — it teaches them to dismiss the mode switch for good, which forecloses the thing the feature exists to encourage.

Recorded rather than guessed, per the project's standing rule on ambiguity. **What it needs before it can be built well:**

1. **A definition of readiness**, from the PRD or a founder decision. Candidate signals that already have a natural home, all _learning_ behaviour rather than volume-of-use — which is what the mode switch actually gates: opened the glossary N distinct times; opened `/verification` unprompted; used a report's "how to read this"; dismissed the four FR-183 first-run notes.
2. **A counter store.** `first-run-storage.ts`'s shape generalises cleanly — per user, per business, `localStorage`, and every failure path meaning "do not suggest".
3. **A `hasDeclinedSuggestion` flag** in `mode/mode-context.tsx`, cleared by `setMode`. Without it, declining once means being asked again on every page load.

Everything else FR-184 would sit beside now exists, so this is a decision waiting on a rule, not on engineering.

### D-04 · The equity floors do not bind `MANUAL_JOURNAL` (2026-08-17)

FR-40's hand-written multi-line entry posts as a new `MANUAL_JOURNAL` type, admitted to Trigger 2's allow-list (now seven members). **Trigger 3's two equity floors — WD-02's Profit Share floor and BR-25's Capital Return cap — deliberately do not bind it.**

Three reasons, the second being the one that decided it:

1. **The floors are action-scoped, not state-scoped.** Trigger 3's own header already states that a negative Profit Share is legitimate — it is "the accurate reflection of accumulated losses, not an error condition". The database already accepts the _state_. What the floors forbid is a particular founder-facing **button** being the thing that causes it.
2. **`REVERSAL` is already exempt and already on the allow-list.** An accountant can drive a Profit Share negative today by reversing a capital contribution. Binding `MANUAL_JOURNAL` while `REVERSAL` stayed exempt would make the same end state reachable through one correction instrument and refused through the other — which does not prevent the state, it teaches people to reach for a reversal to get around the rule. An inconsistent rule is worse than either consistent answer.
3. **It would block the correction the endpoint exists for.** If an amount was wrongly credited to an owner's Profit Share and withdrawals have happened since, the correction must debit it back _through_ zero. A floor there leaves the books knowingly wrong with no in-product way to fix them.

**The alternative, recorded because it is not unreasonable:** "an accountant can drive an owner's equity negative and nothing objects" is an uncomfortable sentence for a ledger whose selling point is refusing impossible states. Adopting it is `OR entry_type = 'MANUAL_JOURNAL'` on each of the two equity-floor branches of `enforce_two_check_rule`, plus tests — and reason 2 would then also argue for revisiting `REVERSAL`, or the inconsistency merely moves.

**What must not be over-generalised:** BR-19, the **money** floor, is scoped to no entry type and binds `MANUAL_JOURNAL` exactly like everything else. A manual entry cannot spend money that is not there, and a test proves it. Every manual entry also carries a mandatory `reason` — no other action requires one.

A `no-negative-owner-equity` verification check that **reports rather than refuses** was proposed as a compensating control and deliberately **not** built: it would be a fourteenth check added in passing rather than by its own workstream, and the decision taken was the plain one, not the variant with a nightly report.

### D-05 · Payment terms default to Net 15, not Net 30 (2026-08-17)

Invoice due dates were hardcoded to issue date + 15 days (BR-10). Adding payment terms (FR-70/FR-80) required a default for existing invoices, and **Net 15 was chosen to preserve today's behaviour** even though Net 30 is the more common commercial default and the PRD's own illustration.

The reason is not conservatism for its own sake: **AR aging buckets and overdue calculations are already in use.** Re-deriving due dates for existing rows would move what the business has already been told about data it has already recorded, silently changing which invoices count as overdue. Net 30 is a sensible default for _new_ invoices to be set to; it is not a retrospective re-dating.

### D-06 · A credit limit warns, it does not refuse (2026-08-17)

FR-70's credit limit is stored and enforced as a **warning naming the limit and the overage**, with the owner free to proceed.

**A credit limit is a policy, not a physical impossibility.** The money floor refuses because the cash genuinely is not there; a customer exceeding their limit is a business judgement. An accounting system that will not record something that actually happened pushes the user to record it wrongly somewhere else — which is the workaround that corrupts books. Recording it silently was also rejected: the person who could act on the breach is the one issuing the invoice, and they are exactly who a report-only treatment hides it from.

### D-07 · The Cash Flow Statement claims the **accrual** basis, and holds non-cash counterparts out of its sections by role (FR-154, 2026-08-17)

**Two decisions, both about not lying on a statement.**

**The basis.** INV-18 makes `basis` a required parameter on every statement header, deliberately un-defaulted. A cash flow statement is about money that moved, which invites the answer "cash basis" — and that answer would be false. TR-RPT-03 defines the cash basis as a FILTER that re-times revenue to when it was received and expense to when it was paid; no such filter runs here, and the indirect presentation begins from the period's **accrual** net income. A `CASH` stamp would put an accrual figure under a cash-basis heading on the statement's own first line. The header names the basis of the BOOKS the statement was drawn from. `basis=CASH` is refused with its own sentence rather than reusing the Balance Sheet's, whose middle argument is about a statement of position and would be a true sentence about the wrong report.

**The non-cash counterpart.** The indirect presentation adds a depreciation charge back to operating because it moved no cash. Accumulated Depreciation is the other half of that same entry, and reporting its movement inside a section as well counts the identical amount twice — the double-count the `cashFlowClass` backfill migration warns about, one step further along than the comment follows it. That resolves itself if the counterpart carries no classification, and the engine was first written assuming it. **It does not:** the seeded chart classifies `1550 Accumulated Depreciation` as `INVESTING`, which is defensible for a fixed-asset contra account and is emphatically not defensible as an investing cash flow — depreciation buys nothing. So the pairing is stated **by role** (`ACCUMULATED_DEPRECIATION`, `ACCUMULATED_AMORTIZATION`) rather than depending on a classification the reporting engine does not own.

**Rejected:** changing `1550`'s `cashFlowClass`. It would fix the cash flow statement by making a Balance Sheet classification wrong, and it would leave the engine depending on a chart nobody is stopped from editing.

**The known limit, stated rather than hidden:** an accumulated-depreciation account also absorbs the write-off when its asset is disposed of, and a period's NET movement cannot tell that apart from the period's charge. In a period with both, the indirect presentation's investing section is overstated by the charge and its unclassified line understated by the same amount. The totals still agree, the direct presentation gets it right, and the divergence is reported per section in the statement's own comparison block.

### D-08 · `/imports` is Accounting-only, and splitting the screen is **deferred, not rejected** (FR-200, 2026-08-17)

**Decision:** the CSV importer is gated to Accounting mode, both the route and the link into it from Business Settings.

**Reason.** The mapping screen's job is to match the columns in the user's own file. For two of the five importable kinds those columns are `Debit` and `Credit` — both Tier 1, hard-banned in Simple mode by §13.3. There is no honest paraphrase: a debit to an expense is not "money in", so renaming the labels would make the screen match neither the user's spreadsheet nor the accounting. §2.1's rule for exactly this case is to hide the surface rather than rename it into something it is no longer, which is how `/reports/trial-balance` and `/reports/general-ledger` are already handled.

**The cost, recorded because it is real and was accepted rather than overlooked:** importing customers and suppliers needs no accounting vocabulary at all, and gating the whole screen puts those behind the mode switch too. A founder in Simple mode cannot bulk-load their customer list.

**The better answer, deferred:** split the screen — the three list-shaped kinds (categories, customers, suppliers) in both modes, the two ledger-shaped ones (opening balances, past transactions) Accounting-only. That is a screen-shaping decision rather than a wiring one and was not made at the end of a build. Whoever takes it should know the server already supports it: `GET /imports/catalog` returns each kind independently with its own columns, so the split needs no API change.

### D-09 · An imported entry is **retained** on a cash basis, and the source type stays one value (FR-200, 2026-08-17)

**Decision:** every journal entry the importer posts carries `sourceType: 'IMPORT'`, and `BASIS_TREATMENTS` classifies it `RETAIN`.

**Considered and rejected:** stamping an imported row with what it resembles — an imported sale as `INVOICE`, an imported collection as `RECEIPT` — so that every engine treats it like the real thing. **This would have silently lost revenue from every cash-basis report.** `INVOICE` is a `RECOGNITION`, so the cash-basis lens REMOVES it and waits for a matching `RECEIPT` to add the amount back against the recognition's own accounts. An imported row has no receipt anywhere in this system — the settlement, if it happened, happened in the software the file came out of. The revenue would be removed and never restored. Retaining it is not a compromise between two treatments; it is the only one true of what the row is.

**The importer also could not do it if it wanted to.** A transactions file is a journal — reference, date, category, debit, credit — and carries no column saying which of those a row is. Reading an entry type from the file was considered and rejected separately: the types carry posting rules, and picking one from a spelling in a spreadsheet would be choosing those rules on the user's behalf.

**On the framing.** `sourceType` is PROVENANCE in this codebase, not classification — `JournalEntry.sourceType`'s own comment names "a migration batch" among the producers the column exists for, and `RECEIPT`/`PAYMENT` are provenance too. "A CSV import" is a complete answer to what produced the entry; `OPENING_BALANCE` would say less, losing the fact that it came from a file, which is what FR-46 wants recorded and what makes the import reversible as a unit.

**The limitation, and how it is enforced rather than merely documented:** a file importing BOTH an invoice-shaped entry and the receipt that settled it, as two ordinary transactions, counts the income twice on a cash basis — neither carries a stamp making the pair recognisable. One treatment for the whole source type is defensible only while every ledger-writing import is a plain two-sided entry with no settlement in this system to pair with. So `LEDGER_WRITING_KINDS` is **pinned by a test**: adding a ledger-writing import kind fails with the decision spelled out in the failure message. The limitation arrives as a red test the day someone adds an invoice import, rather than as an unexplainable report a year later.

### D-10 · M22's first tax module computes **VAT only**; corporate income tax is deferred (FR-212, FR-213, 2026-08-17)

**Decision:** the Bangladesh tax module computes output VAT — and, once the schema lands, input VAT. It does **not** compute corporate income tax. The seeded `2400 Corporate Tax Provision` stays exactly as it is: present in the chart, bound to no `systemRole`, written to by nothing.

**Recorded at the point the decision was taken rather than at the end of the build**, because a deferral written up afterwards reads as a justification for what happened instead of a choice that was made.

**Reason.** FR-212 scopes the first module explicitly: _"Bangladesh VAT is the first module: output and input VAT, exemptions with reason, net position, and a period return summary."_ Corporate tax is not in that sentence. It is also already deferred by the governance log (2026-08-10), which named the `2400` account and said to leave it untouched; this decision does not overturn that one, it declines the opportunity to.

**Nothing is left incomplete by it,** and that is the part worth checking rather than assuming. RS-12 requires income tax expense to occupy its own line before net income _"whether or not a tax module is enabled"_ — the worry being a statement with a hole in it. There is no hole: the **core** provides that line, and FR-213 is explicit that only a module ever computes the amount. Shipping VAT without corporate tax leaves the Income Statement structurally correct with a zero on that line.

**Considered and rejected: computing a provision from the known NBR position** — the tax holiday to 30 June 2027, then 27.5%. Rejected because the rate is the easy half and the base is the hard one. A provision is a percentage of **taxable profit**, which is not book profit: it needs disallowable expenses identified, capital allowances substituted for book depreciation, and losses carried forward. None of those exist in this system and two of them are judgements rather than calculations. `27.5% × net income` would produce a figure that looks authoritative, sits on the Balance Sheet as a liability, and is wrong by an amount nobody reading it can estimate. **A missing provision is visibly missing; a wrong one is not.**

**What it costs, stated because it is real and was accepted rather than overlooked:** a founder gets no accruing tax liability, so the Balance Sheet understates what will eventually be owed to the NBR, and the understatement grows through the year. That is a known gap in a deferred module rather than a defect in a shipped one — but anyone reading a Balance Sheet from this system should know that line is absent, not zero-because-nothing-is-due.

**What would close it:** a taxable-profit worksheet — book profit, then the add-backs and deductions as reviewable lines — with the rate applied to its result. That is a module of its own, and it belongs after the VAT module rather than inside it, because it shares no computation with VAT beyond the word "tax".

---

**End of Document 6.**

---

## Verification pass

This document was reviewed adversarially against the source book and against the other five documents before release. Corrections made are recorded in Document 1 §8 — they include three accounting errors that would have produced wrong books (the periodic COGS closing entry, the periodic COGS formula, and an inverted retained-earnings identity that would have caused a correct period close to be rejected), two source deviations now stated rather than silently followed, and four identifier-namespace collisions resolved. Anything a later reader finds that is still wrong should be added there, not fixed silently.
