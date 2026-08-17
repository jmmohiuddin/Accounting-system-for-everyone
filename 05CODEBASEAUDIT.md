# Document 5 — Codebase Audit

**System audited:** N-FOS — Nimikh Founder Financial Operating System
**Repository:** `ACCOUNTING SYSTEM/` · npm workspaces monorepo · single `main` branch · HEAD `a3dcec9`
**Method:** direct source inspection of the working tree — schema, migrations, triggers, services, routes, pages, tests, governance documents, CI and deployment configuration. No claim in this document rests on documentation alone; where a governance document and the code disagree, the code is reported and the disagreement is flagged.
**Date:** 2026-08-17

---

## 1. Executive summary

N-FOS is a **well-engineered, genuinely production-grade double-entry accounting system** — and it is engineered for exactly one company with exactly two users. Both halves of that sentence matter.

**What it is.** A Fastify + Prisma + PostgreSQL API with a React client, ~40 database models, 14 applied migrations, 27 service modules, 23 route files, 72 frontend page and component modules, and **1,004 tests** (618 backend, 386 frontend). It has an immutable journal enforced by database triggers, gap-free reference numbering, live-derived balances with no stored aggregates, a hash-chained audit trail, an independent verification engine that deliberately re-implements balance arithmetic so it can cross-check production code, per-module atomicity tests, encrypted backups with a restore drill, TOTP MFA, and a design system with real discipline behind it. The governance process — a mandatory eleven-step feature pipeline, a migration review rule, a rollback test requirement, a per-trigger test suite rule, and a decision log that records superseded decisions rather than overwriting them — is better than most commercial teams manage.

**What it is not.** It is not an accounting product. It is a founder's private ledger. It has no Balance Sheet, no Cash Flow Statement, no Statement of Retained Earnings, no inventory, no COGS, no depreciation, no accruals, no prepaids, no deferred revenue, no period close, no financial ratios, and no accrual accounting at all — invoices and bills are subledger records that never touch the ledger, so revenue is recognized at cash receipt and expense at cash payment. It has no tenant column on any table, no role or permission model, no self-service account lifecycle, and a hard-coded "exactly two founders" assertion that makes ledger verification **fail** the moment a third user exists.

**The strategic read.** The engine is worth keeping and the product is worth rebuilding around it. Roughly 40% of what the target product needs already exists and is well built; roughly 25% exists but must be generalized; roughly 35% does not exist at all. The single highest-risk item is not any missing feature — it is **C-05 from Document 1**: converting a structurally cash-basis ledger into an accrual-native one. Everything else is addition. That one is conversion, and it touches every posting path, every report, and all existing data.

**Two findings that should be addressed before anything else is built on top of this code:**

1. **The profit/loss allocation sweep is dead code.** `EquityEngine.allocateProfitOrLoss` is fully implemented, correctness-proved and tested — and has no production caller anywhere. The consequence is that founder Profit Share balances never move, the `3900 P&L Summary` clearing account is permanently zero, `PROFIT_WITHDRAWAL` is always rejected by its own floor rule because the balance it draws against is always zero, and the atomic-reversal trigger can never fire in production. A documented, tested, architecturally central mechanism does not run.

2. **The database trigger file may never have been applied.** `apps/api/prisma/triggers.sql` carries the header _"STAGED SQL, NOT YET APPLIED"_, describing itself as content to be pasted into a real migration later. Every integrity guarantee described as database-enforced — journal balance, immutability, the equity change rule, the money floor, atomic reversal, reference numbering — depends on that step having happened. This must be verified against the live database before any of those guarantees are relied on. If it did not happen, application-level `validateLines()` is the only balance check in the system and there is no immutability enforcement at all.

---

## 2. Repository structure

```
ACCOUNTING SYSTEM/
├── apps/
│   ├── api/                    Fastify + Prisma + PostgreSQL — all business logic
│   │   ├── prisma/             schema.prisma (1,722 lines), 14 migrations + rollbacks,
│   │   │                       triggers.sql (482 lines), seed.ts
│   │   ├── src/
│   │   │   ├── api-contracts/  21 Zod contract modules
│   │   │   ├── cli/            9 operational commands (backup, verify, set-password…)
│   │   │   ├── errors/         AppError, LedgerErrors
│   │   │   ├── events/         InMemoryEventBus, audit-chain subscriber, catalog
│   │   │   ├── lib/            audit-hash, backup-encryption, mfa, password, id (UUIDv7)
│   │   │   ├── plugins/        auth, authorization, security, websocket, openapi, metrics
│   │   │   ├── repositories/   ~30 repository modules + 8 unit-of-work modules
│   │   │   ├── routes/         23 route files, all under /api/v1
│   │   │   ├── services/       27 service modules
│   │   │   └── verification/   independent ledger verification engine
│   │   └── test/               91 files, 618 tests
│   └── web/                    React 18 + Vite + Tailwind + shadcn/Radix + TanStack Query
│       └── src/                36 routes, 35 pages, ~90 components, 94 test files, 386 tests
├── packages/shared/            DTOs and event contracts shared by both apps
├── docs/
│   ├── governance/             9 living documents (status, decisions, changelog, roadmaps…)
│   ├── DESIGN-SYSTEM.md        237 lines, enforced by review
│   ├── FINANCIAL-VERIFICATION.md
│   └── DATABASE-ER-DIAGRAM.md
├── deploy/                     Oracle Cloud Always Free runbook, Caddyfile, systemd unit
├── brand/                      Logo assets
├── NIMIKH-FOS-ARCHITECTURE.md               58 KB — v4.0, LOCKED
├── NIMIKH-FOS-ARCHITECTURE-AUDIT.md         24 KB — independent audit that produced the lock
├── NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md  55 KB — tech stack, phases, exit criteria
└── docker-compose.yml          Local PostgreSQL 16
```

---

## 3. Technology stack

| Layer        | Choice                                          | Version               | Assessment for the target product                                     |
| ------------ | ----------------------------------------------- | --------------------- | --------------------------------------------------------------------- |
| Runtime      | Node.js                                         | ≥20 (developed on 24) | Keep                                                                  |
| API          | Fastify                                         | ^5.1.0                | Keep                                                                  |
| ORM          | Prisma                                          | ^5.21.1               | Keep; note Prisma's row-level-security support is limited — see §11.3 |
| Database     | PostgreSQL                                      | 16-alpine             | Keep; the trigger-level integrity approach is correct and portable    |
| Validation   | Zod + fastify-type-provider-zod                 | ^3.23.8 / ^4.0.2      | Keep; end-to-end typed contracts are a real asset                     |
| API docs     | @fastify/swagger                                | ^9.8.1                | Keep                                                                  |
| Auth         | @fastify/jwt ^10.2, argon2 ^0.41, otplib ^12    |                       | Keep the primitives; the model around them must be replaced           |
| Security     | helmet ^12, cors ^10, rate-limit ^10.1          |                       | Keep; needs per-tenant quota                                          |
| Realtime     | @fastify/websocket ^11, ws ^8.18                |                       | **Blocker at scale** — single-process only, needs a broker            |
| IDs          | uuid ^14 (UUIDv7, generated in app code)        |                       | Keep; time-ordered UUIDs are the right call                           |
| CSV          | papaparse ^5.5.4                                |                       | Keep                                                                  |
| Frontend     | React ^18.3.1, Vite ^5.4.10, React Router ^7.18 |                       | Keep                                                                  |
| Client state | TanStack Query ^5.101                           |                       | Keep                                                                  |
| Styling      | Tailwind ^3.4.14 + shadcn/Radix                 |                       | Keep                                                                  |
| PWA          | vite-plugin-pwa ^1.3.0                          |                       | Keep                                                                  |
| Testing      | Vitest ^2.1.4 + Testing Library                 |                       | Keep                                                                  |

No stack replacement is warranted. Every technology choice here is defensible for a multi-tenant SaaS.

---

## 4. Data model

### 4.1 Conventions — all correct, all worth preserving

- Every primary key is `String @id @db.Uuid`, with **UUIDv7 generated in application code**, never a Prisma `@default`. The reasoning is recorded: a `@default(uuid(7))` could not be verified at runtime.
- Every monetary column is `Decimal @db.Decimal(18,2)`. **No floats anywhere**, extending even to JSON policy values, which store money as decimal strings because JSON numbers are IEEE-754 doubles.
- Instants are `Timestamptz(3)`; calendar dates are `@db.Date`. `entryDate` (business-effective, backdatable) is deliberately distinct from `serverCreatedAt` (server-assigned).
- Soft delete via `archivedAt` universally. **Nothing is ever hard-deleted.**
- **No stored balance columns exist anywhere in the schema.** Every balance is recomputed from journal lines on read. This is stated in the schema itself and held to without exception.

### 4.2 Core ledger

`JournalEntry` (header) + `JournalLine` (detail), with lines carrying **two separate non-negative `Decimal(18,2)` columns, `debit` and `credit`**, rather than a single signed amount. Per-line validation forbids negatives, forbids both columns being non-zero, forbids both being zero, and requires the entry to balance.

`JournalEntry` fields of note: `entryType` (15-value enum), `referenceNumber` (unique, assigned by a database trigger as `JE-YYYY-NNNNNN`), `reversalOfEntryId` (unique self-FK — an entry can be reversed at most once), `sourceEntryId` (unique self-FK linking a transaction to its equity allocation sweep).

**Defect — missing indexes.** `journal_entries` has **no `@@index` at all** — not on `entryDate`, not on `entryType` — while the P&L, timeline and as-of-date queries all filter on `entryDate`. `journal_lines` is indexed on `accountId`, `moneyAccountId` and `founderId` but **not on `journalEntryId`**, despite every entry read performing `include: { lines: true }`. Trivial to fix; will matter well before anyone notices it as slowness.

### 4.3 Chart of accounts as seeded

38 accounts: 34 shared plus 4 per-founder. Normal balance is **not** a stored column — it is derived from `AccountType` (`ASSET` and `EXPENSE` are debit-normal; `LIABILITY`, `EQUITY`, `REVENUE`, `OTHER` are credit-normal). That derivation is deliberately declared **twice**, in `balance-engine.service.ts` and in `verification/balance-utils.ts`, so a bug in one cannot pass verification via the other.

| Block              | Accounts                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Assets 1xxx        | 1100 Bank, 1120 Mobile Wallet, 1150 Cash on Hand, 1200 Accounts Receivable, 1250 Due from Founders, 1300 Prepayments, 1500 Fixed Assets                                                                                        |
| Liabilities 2xxx   | 2100 Accounts Payable, 2200 Deferred Revenue, 2300 VAT Payable, 2400 Corporate Tax Provision, 2500 Loans from Founders, 2600 Accrued Expenses                                                                                  |
| Equity 3xxx        | 3100/3110 Capital & Profit Share (founder A), 3200/3210 Capital & Profit Share (founder B), 3300 Retained Earnings, 3900 P&L Summary (clearing, typed `OTHER`)                                                                 |
| Revenue 4xxx       | 4100 Project, 4200 Time & Materials, 4300 Retainer, 4400 Consulting, 4900 Discounts & Write-offs                                                                                                                               |
| Expenses 5xxx–6xxx | 5100 Salaries & Contractors, 5300 Project Costs, 6100 Facilities, 6200 Tooling, 6300 Marketing, 6400 Professional Fees, 6500 Banking Fees, 6600 Travel & Admin, 6700 Depreciation, 6800 Loss on Disposal, 6900 Office Expenses |
| Other 7xxx         | 7100 Gain on Disposal, 7200 Other Income, 7300 Interest Income                                                                                                                                                                 |

**Critical finding — seven accounts exist that nothing ever posts to.** `1200 Accounts Receivable`, `1300 Prepayments`, `2100 Accounts Payable`, `2200 Deferred Revenue`, `2400 Corporate Tax Provision`, `2600 Accrued Expenses` and `6700 Depreciation` are seeded and are never debited or credited by any code path. `3300 Retained Earnings` is written only by the dead allocation sweep. These are not oversights — they are the visible footprint of the accrual half of the design being unbuilt. The chart of accounts describes an accrual system; the code operates a cash-basis one.

### 4.4 The receivable/payable design decision

Client Due and Vendor Due are computed **application-side** from Invoice + Receipt and Bill + Payment rows. The schema states this is intentional: "not a stored column and not a Postgres VIEW."

The computation itself is good — a shared, domain-agnostic `computeDue` with standard `CURRENT / 1-30 / 31-60 / 61-90 / 90+` aging buckets and an injectable `asOf` for deterministic tests. The problem is not the computation, it is the consequence: **receivables and payables never appear in the general ledger**, so the Trial Balance shows no AR and no AP, and a Balance Sheet built from this ledger would be wrong. This is the concrete manifestation of the cash-basis constraint.

### 4.5 Complete model inventory

| Group          | Models                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Ledger         | JournalEntry, JournalLine, Account, MoneyAccount, FiscalPeriod, Policy, ReferenceNumberCounter, InvoiceNumberCounter, BillNumberCounter |
| Identity       | Founder, RefreshToken                                                                                                                   |
| Audit          | AuditEvent                                                                                                                              |
| Revenue        | Client, Deal, Invoice, InvoiceLine, Receipt                                                                                             |
| Expense        | Vendor, Bill, BillLine, Payment                                                                                                         |
| Registers      | Asset, RecurringItem, RecurringItemRenewal, OfficeExpense, MoneyDeposit, Budget                                                         |
| Reconciliation | StatementImport, StatementLine, ReconciliationMatch, ReconciliationReport                                                               |
| Cross-cutting  | Tag, EntityTag, Document, HealthCheck                                                                                                   |

13 enums. No `businessId`, `tenantId`, `organizationId` or `companyId` on any model. No `currency` column anywhere — a grep returns zero hits, which directly contradicts the locked architecture document's claim that entity and currency fields are reserved for a future version.

---

## 5. The accounting engine

### 5.1 Single write gateway — the strongest design decision in the codebase

`JournalPostingService` is the only code permitted to write `journal_entries` or `journal_lines`. It exposes four methods: `post`, `reverse`, `postWithinTransaction`, `reverseWithinTransaction`. The `*WithinTransaction` variants let six different modules compose "domain row + journal entry" atomically through their own narrow unit-of-work, without any of them opening a Prisma transaction themselves. Isolation is **SERIALIZABLE**.

Every money-moving domain row carries a **mandatory unique `journalEntryId`** — `Receipt`, `Payment`, `RecurringItemRenewal`, `OfficeExpense`, `MoneyDeposit`, `Asset.acquisitionJournalEntryId`. The register and the ledger are structurally incapable of diverging. Where a nullable, after-the-fact link is correct instead (`ReconciliationMatch.resultingJournalEntryId`), the difference is documented at both sites.

This pattern should be carried forward unchanged.

### 5.2 The business-action model

There is **no generic "post arbitrary debit and credit lines" endpoint**. Every ledger write is one of a fixed set of named business actions. That is exactly the architecture the target product's Simple Mode needs, already built.

| Action                           | Entry type           | Debit                   | Credit                                                 |
| -------------------------------- | -------------------- | ----------------------- | ------------------------------------------------------ |
| Record expense                   | EXPENSE              | Expense account         | Money location                                         |
| Record income                    | REVENUE              | Money location          | Revenue account                                        |
| Transfer                         | TRANSFER             | Destination location    | Source location                                        |
| Vendor payment (ad hoc)          | EXPENSE              | Expense account         | Money location                                         |
| Client payment (ad hoc)          | REVENUE              | Money location          | Revenue account                                        |
| Invest capital                   | CAPITAL_CONTRIBUTION | Money location          | Founder Capital                                        |
| Return capital                   | CAPITAL_RETURN       | Founder Capital         | Money location                                         |
| Withdraw profit                  | PROFIT_WITHDRAWAL    | Founder Profit Share    | Money location                                         |
| Client receipt (against invoice) | REVENUE              | Money location (gross)  | Invoice's revenue account + VAT Payable                |
| Bill payment                     | EXPENSE              | Bill's category account | Money location                                         |
| Subscription renewal             | EXPENSE              | Subscription's category | Money location                                         |
| Office expense                   | EXPENSE              | **6900, always**        | Money location                                         |
| Asset acquisition                | ASSET_CONVERSION     | 1500 Fixed Assets       | Money location                                         |
| Asset disposal                   | ASSET_DISPOSAL       | Proceeds + Loss (6800)  | 1500 at full cost + Gain (7100)                        |
| Money deposit                    | Varies by reason     | Money location          | Capital / Revenue / Other Income / Loans from Founders |
| Reversal                         | REVERSAL             | Original credits        | Original debits                                        |

**Finding — five of fifteen entry types are never posted:** `LOSS_ALLOCATION`, `PROFIT_ALLOCATION` (only via dead code), `FORMAL_EQUITY_ADJUSTMENT`, `OPENING_BALANCE`, `FOUNDER_LOAN_REPAYMENT`. `FOUNDER_LOAN` posts only in the money-in direction; there is no repayment action at all.

**Finding — the client receipt is the only VAT-aware posting.** It splits gross into revenue and VAT Payable at a flat 5%, rounding the VAT portion and deriving revenue by subtraction so the two always sum exactly to gross. That rounding discipline is correct. Bills have no VAT fields whatsoever, so there is no input VAT and no net VAT position.

### 5.3 Balances

`BalanceEngine` is the single production source, and every method bottoms out in one primitive: `aggregateDebitCredit(where)`.

- Money-location balance = Σdebit − Σcredit for that location
- Money-location balance as of a date = same, filtered by `entryDate <= asOf`
- Account balance = normal-direction signed (debit−credit for asset/expense, credit−debit otherwise)
- Account movement for a period = same convention, `entryDate` between bounds
- Trial balance totals = system-wide debit and credit totals plus a `balanced` flag

Clean, correct, and consistent with the no-stored-balances rule.

### 5.4 Precision

Correct throughout. `Prisma.Decimal` (decimal.js) for all arithmetic; API inputs are decimal strings validated by `/^\d+(\.\d{1,2})?$/`; outputs use a `MoneyString` schema. Rounding policy is defined in exactly one place for exactly one purpose — the 50/50 equity split floors each share to the paisa and credits the residual (always 0.00 or 0.01) to retained earnings, with a written correctness proof in the source file.

**No currency handling exists.** Single implicit BDT. Adding a second currency is a schema-wide change.

### 5.5 Database integrity triggers

Nine triggers, all in `apps/api/prisma/triggers.sql`.

> **Numbering caution.** These are N-FOS's _existing_ trigger numbers, 1–9, as the codebase names them. Document 3 §6.2 specifies a _target_ set numbered `T-01`…`T-12`, and the two schemes do not correspond — N-FOS's trigger 5 is immutability, Document 3's `T-03` is immutability. Always qualify which scheme is meant.

| #   | Rule                                                                                           | Mechanism                             | Errcode |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------- | ------- |
| 1   | Journal balance                                                                                | Deferred constraint trigger at COMMIT | P0001   |
| 2   | Equity change rule — only eight entry types may touch an equity account                        | AFTER INSERT on lines                 | P0002   |
| 3a  | Money-location floor — no location may go below zero                                           | AFTER INSERT on lines                 | P0003   |
| 3b  | Profit-withdrawal floor; loss allocation deliberately exempt                                   | AFTER INSERT on lines                 | P0004   |
| 3c  | Capital-return cap at `max(0, capital + min(0, profit share))`                                 | AFTER INSERT on lines                 | P0005   |
| 4   | Atomic reversal — reversing a swept entry requires reversing the sweep in the same transaction | Deferred constraint trigger           | P0006   |
| 5   | Immutability — UPDATE and DELETE unconditionally rejected on entries and lines                 | BEFORE UPDATE OR DELETE               | P0007   |
| 6   | Reference number assignment `JE-YYYY-NNNNNN`                                                   | BEFORE INSERT                         | —       |
| 7   | Audit event immutability                                                                       | BEFORE UPDATE OR DELETE               | P0008   |
| 8   | Invoice number assignment `INV-YYYY-NNNNNN`                                                    | BEFORE INSERT                         | —       |
| 9   | Bill number assignment `BILL-YYYY-NNNNNN`                                                      | BEFORE INSERT                         | —       |

Counter tables rather than PostgreSQL sequences, because a sequence burns numbers on rollback and gap-freeness is a real requirement here. The reasoning is written out at all four sites (journal, invoice, bill, audit sequence).

**Critical — deployment status unverified.** The file header reads _"STAGED SQL, NOT YET APPLIED"_ and describes itself as content to be pasted into a real migration once a live database exists. No evidence was found in the migration directory confirming that step happened. **Verify against the live database before relying on any of these guarantees.**

### 5.6 Verification engine

`src/verification/ledger-verification.ts` re-derives invariants independently and explicitly does not trust the triggers. It runs seven checks: entries balanced, no orphan lines, no orphan references, reference numbers valid and unique, money-account balances consistent across two independent computations, founder equity consistent, no negative cash.

`balance-utils.ts` computes every figure **two ways** — Prisma `aggregate()` and raw SQL — and reports inconsistency as the finding. It is deliberately forbidden from importing `BalanceEngine`. Duplication as a correctness feature, reasoned in writing at both copies. This is unusual and right.

**Defects:** the file's own doc comment claims eight checks while seven run. `computeSystemWideTotals` exists and is never called, so there is **no direct system-wide "total debits equal total credits" assertion** in the verification run (the per-entry check covers it transitively, but the headline invariant is not asserted). The negative-cash check honours an `overdraft_allowed` policy that does not exist, making one branch unreachable.

---

## 6. Feature inventory

### 6.1 API surface

~120 endpoints under `/api/v1`, every business route behind `requireFounder`.

| Area                                    | Endpoints                                                               |
| --------------------------------------- | ----------------------------------------------------------------------- |
| Health & platform                       | 5 + WebSocket                                                           |
| Auth                                    | 7 (login, MFA login-verify, refresh, logout, MFA enroll/verify/disable) |
| Founders                                | 3                                                                       |
| Chart of accounts                       | 2 (read-only — **no create, update or archive**)                        |
| Money accounts                          | 5                                                                       |
| Journal reads                           | 3                                                                       |
| Journal posting actions                 | 9                                                                       |
| Timeline                                | 1                                                                       |
| Reports                                 | 4                                                                       |
| Financial calculations                  | 2                                                                       |
| Dashboard                               | 1                                                                       |
| Clients, invoices, receipts, client due | 14                                                                      |
| Vendors, bills, payments, vendor due    | 11                                                                      |
| Deals                                   | 6                                                                       |
| Assets                                  | 6                                                                       |
| Subscriptions                           | 6                                                                       |
| Office expenses                         | 4                                                                       |
| Money deposits                          | 4                                                                       |
| Budgets                                 | 5                                                                       |
| Reconciliation                          | 11                                                                      |
| Documents                               | 5                                                                       |
| Tags                                    | 8                                                                       |
| Audit events                            | 3                                                                       |

Notably absent: any chart-of-accounts write endpoint. The chart is fixed at seed time.

### 6.2 Reports implemented — four

| Report                       | Computation                                                                                                                                                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Trial Balance**            | All accounts, live balances concurrently, zero balances skipped, debit-normal/credit-normal column placement with abnormal positions shown in the opposite column at absolute value, totals with a `balanced` verdict. Current-moment only — **no as-of-date slicing.** |
| **Profit & Loss**            | Revenue, expense and other accounts, period movement per account, `3900` unconditionally excluded, other accounts split by sign into other income and other expense. Produces operating profit and net profit.                                                          |
| **Founder Equity Statement** | Per founder, capital and profit-share ledgers with running balances since inception. **No opening/closing for a partial period.**                                                                                                                                       |
| **VAT Summary**              | Period movement on `2300` plus its current balance.                                                                                                                                                                                                                     |

Plus a stored Reconciliation Report and the two aging reports produced by the due services.

**Absent: Balance Sheet, Cash Flow Statement, Statement of Retained Earnings, any ratio, any inventory or COGS report, any depreciation schedule, any period-close pack.**

### 6.3 Frontend

36 routes, 35 pages, navigation grouped as Dashboard · Ledger (Journal, Chart of Accounts, Money Accounts, Reconciliation) · Business (Clients, Vendors, Office Expenses, Money Added, Budgets, Subscriptions, Assets) · Insights (Reports, Timeline, Tags, Audit Trail).

Dashboard composes seven widgets across six independent queries so a slow section never blocks a fast one: Money Snapshot, Founder Equity, Runway, Client Due, Vendor Due, This Month P&L, Renewals Due, Recent Activity. The page performs no arithmetic; every figure comes from the backend verbatim.

### 6.4 The existing plain-language layer — better than expected

This is the finding that most changes the plan. **The "what happened?" model is already substantially built.**

The New Entry page asks _"Choose what kind of entry you're posting"_ and presents eight cards with human descriptions — "Money leaving a Money Location for a business cost", "A founder puts personal money into the company", "Move money between two of your own Money Locations". Form fields are labelled **"Paid from"**, **"Received into"**, **"Added to"** — never "credit account". Errors render under **"Couldn't post this entry"** with the backend's own plain-language message.

The Money Added dialog is the strongest example of reason-based capture in the codebase: the user answers _"Where did this come from"_ with **"Owner Money (Capital)" / "Client Payment (not tied to an invoice)" / "Other Income" / "Loan (must be paid back)"**, and the service maps that answer to the correct entry type and GL account.

Asset acquisition, asset disposal and subscription renewal were **deliberately removed** from the generic picker so that each register and the ledger cannot diverge — each is reachable only through its own register's action.

**The gap is the confirmation half, not the capture half.** After posting, the app navigates straight to the journal detail page, whose own source comment calls it _"the accountant-facing view of an entry: every debit/credit line"_ and which renders literal Debit and Credit columns. A beginner clicks "Record an Expense" and lands on a debit/credit table. There is no plain-language receipt saying what changed and what the new balance is.

Two places also leak raw accounting into user-facing copy: the office expense dialog says _"Posts a real journal entry immediately (6900 Office Expenses)"_ — showing a raw GL code — and several dialogs say _"Posts a real journal entry immediately"_, which is accurate but is the system's vocabulary, not the user's.

### 6.5 Design system

`docs/DESIGN-SYSTEM.md`, 237 lines, with a governing rule that an undocumented component is a process violation rather than a shortcut. Tailwind + shadcn/Radix; one brand accent used sparingly; semantic state colours kept separate from brand; system font stack with no webfont; monetary figures always `tabular-nums`; native `<select>` chosen over a custom combobox specifically so keyboard and mobile behaviour come from the browser.

Patterns that are enforced, not aspirational: every form field has a visible label (never placeholder-as-label); field errors render inline in destructive colour, never as a toast; every emptyable list uses a structured `EmptyState` with an icon, a plain-language title, a description and one action — never a bare "No data"; loading uses content-shaped skeletons, never a full-screen spinner; destructive confirmations state what will happen in plain language rather than "Are you sure?"; print rules require that an overdue amount also _say_ "Overdue" rather than merely being red.

Accessibility is treated as a requirement: `aria-labelledby` on dashboard sections, `role="status"` on loading regions, accessible labels on every icon-only control, 44×44px touch targets, no hover-only interactions.

This design system carries forward essentially intact.

---

## 7. Auth, authorization and security

### 7.1 Model

- **Users:** the `Founder` model, seeded as exactly two named rows. `Founder` is simultaneously the identity, the auth principal, and the actor foreign key on roughly twenty tables.
- **Roles:** **none.** `plugins/authorization.ts` states it explicitly — two founders with identical full access, so there is "deliberately NO role hierarchy or permission matrix." There is nothing here to extend.
- **Passwords:** Argon2id, set **only** via a server-side CLI. No signup, no password-change endpoint, no reset flow.
- **MFA:** TOTP, secrets AES-256-GCM encrypted at rest. Login returns a provisional token with `mfaVerified: false` that the auth plugin rejects exactly like an expired token — enforced on REST and, since a 2026-08-11 audit, on WebSocket too. **MFA is opt-in and never enforced**, despite the architecture specifying it as mandatory. Recovery is a CLI break-glass command; there are no recovery codes, by decision.
- **Sessions:** short-TTL JWT access token held in memory client-side, plus an opaque refresh token stored only as a SHA-256 hash and rotated on every use. Presenting an already-revoked token is treated as replay and revokes **all** of that founder's sessions. There is no session-list or device-management UI.
- **Rate limiting:** global, plus 5/minute on login and MFA routes and 30/minute on refresh.

### 7.2 What is in place

Parameterized access throughout via Prisma; Helmet; CORS restricted to configured origins; PostgreSQL bound to localhost with no default password (compose fails fast if unset); append-only hash-chained audit trail with database-level immutability; document upload with a strict extension and MIME allowlist, server-generated storage keys eliminating path traversal, and a 10 MB cap; AES-256-GCM encrypted backup bundles with validated manifest paths; no third-party analytics; a full-system security and integrity audit completed 2026-08-11 across eleven areas with all critical and important findings fixed.

### 7.3 What is missing — for the current product

MFA not enforced despite being specified as mandatory; no session or device management UI; no new-device login notification to the other founder; no key custody split or escrow; database volume encryption is a deployment assumption, not a verified control; hash-chain verification is manual CLI only, never scheduled; backups are manual with a manual off-site copy; losing the backup encryption key makes backups permanently unrestorable, by design; dev-tooling CVEs in the Vite/Vitest chain deliberately unpatched.

### 7.4 What is missing — for a multi-tenant product

All structural, all blocking:

- No tenant or organization entity; no row-level tenant scoping; no RLS policies; no per-tenant key isolation.
- **No roles or permissions of any kind**, and an authorization layer that explicitly refuses to model them.
- No self-service signup, invitation, password reset, or account lifecycle.
- No per-tenant rate limiting or quota.
- A single shared filesystem for documents and backups with no tenant partitioning.
- A **single global monotonic audit sequence**, by explicit decision, which does not partition per tenant without redesign.
- The two-founder invariant is asserted as a hard failure in the verification engine, so any third user breaks ledger verification.

---

## 8. Audit trail

Two trails, deliberately separate and cross-referenced: the **financial** trail (the immutable, reversal-only journal) and the **behavioural** trail (`audit_events`).

`AuditEvent` carries a gap-free `sequence BigInt` computed from the chain tip inside the write transaction — deliberately not a PostgreSQL sequence, so an aborted write never burns a number — plus `prevHash` and `hash` forming a SHA-256 chain, server-assigned `occurredAt`, and request/correlation IDs. Trigger 7 blocks UPDATE and DELETE unconditionally. A subscriber with an explicit allowlist of ~45 event types writes the chain, deliberately excluding derived UI-invalidation signals.

The event bus is an in-memory, transport-agnostic publish/subscribe with per-subscriber error isolation, published strictly **post-commit** and always inside a swallowed try/catch. A rejected posting emits nothing; a broken subscriber can never roll back committed money.

**The honest limitation is documented in the code:** because audit writes are best-effort and independent of financial writes, a crash between commit and the subscriber's write leaves one audit row permanently missing, with no sequence gap to reveal it. The trail can prove nothing in it was altered; it cannot prove nothing was omitted. That trade-off is stated plainly in the source and is defensible.

Latest verification run reported 1,597 rows with an unbroken chain.

---

## 9. Testing

### 9.1 Measured counts

| Location        | Files   | `it()` calls |
| --------------- | ------- | ------------ |
| `apps/api/test` | 91      | **618**      |
| `apps/web/src`  | 94      | **386**      |
| **Total**       | **185** | **1,004**    |

Backend breakdown: services 43 files, triggers 9, API contracts 9, API integration 6, lib 6, repositories 5, events 4, verification 3, scenarios 1, stress 1.

### 9.2 What is well tested

- **Trigger invariants** — one dedicated file per trigger, never two triggers in one file, each with positive, negative, boundary and concurrency groups, run against a **live** PostgreSQL inside a transaction that is always rolled back (necessary, because the immutability trigger makes deletion impossible). Boundary cases are real: balanced to the paisa passes, one paisa off fails; drain a money location exactly to zero succeeds, one paisa past fails; a negative profit share correctly reduces the capital-return cap.
- **The verification engine** is driven to both PASS and FAIL by deliberately corrupting state under `session_replication_role = replica`, so the detector itself is proven to detect.
- **Equity mathematics**, including the rounding proof.
- **Per-unit-of-work atomicity**, with simulated mid-sequence failures.
- **A ten-step narrative scenario** — two capital investments, a purchase later reversed, a renewal, a client advance, a final payment, a profit allocation, a profit withdrawal, a capital return, and a reversal — each asserted against exact expected balances, closing with a full ledger verification pass.
- **Frontend**: nearly every page and component has a colocated test.

### 9.3 Gaps and weaknesses

| Issue                                           | Detail                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The core concurrency case is untested**       | The same-money-location concurrent double-withdrawal race — Phase 1's own acceptance criterion #3 — is still not directly tested. The trigger concurrency test proves a weaker property: that independent accounts do not cross-contaminate. Open since 2026-07-17. |
| **~15 tests are intermittently flaky**          | Core-ledger concurrency and stress tests across triggers 1, 3, 4, 5, 6, 7, 8, 9 plus balance, equity and transaction engines. Attributed to parallel-test contention against a live database.                                                                       |
| **Tests share one development database**        | Several assert _absolute_ balances, so stray fixtures have broken suites twice — a leftover capital contribution broke 9 tests across 7 files.                                                                                                                      |
| **Vitest does not type-check**                  | A separate `tsc -p tsconfig.test.json` is the only guard. This gap once allowed an `isolation` vs `isolationLevel` typo to silently disable SERIALIZABLE in the harness.                                                                                            |
| **No end-to-end suite**                         | "Live verification" is a manual browser session per feature.                                                                                                                                                                                                        |
| **CI likely runs against an unseeded database** | See §10.                                                                                                                                                                                                                                                            |

---

## 10. CI/CD and deployment

**CI** (`.github/workflows/ci.yml`): a single job on push and PR to `main` — PostgreSQL 16 service container, checkout, Node from `.nvmrc`, `npm ci`, lint, format check, typecheck, `prisma generate`, `prisma migrate deploy`, test, build.

**CI defects:**

1. **No `prisma db seed` step.** Because the database is reachable, `isLiveDatabaseAvailable()` returns true and the database-gated suites run — against an **unseeded** database, where `getSeededFounders` and `getSeededAccount` have no rows to find. Either those suites are failing in CI or CI has not been green with them. Nothing in the governance documents reports a CI result either way.
2. Only JWT secrets are set; MFA and backup encryption keys fall back to test placeholders.
3. Stress tests never run (the gating env var is unset).
4. **The project's own real integrity gates are not CI steps** — `verify:rollback`, `audit:db`, `verify:audit-trail` and `backup:verify-drill` all exist as commands and none is wired into CI.
5. No deploy job, no artifact publication, no container image build.
6. All work is committed directly to `main`. Commitlint and husky enforce conventional commits and staged formatting, but there is no branch protection or review gate.

**Deployment** (`deploy/`): a hand-written runbook for **one** Oracle Cloud Always Free ARM VM. Docker Compose runs PostgreSQL only; the API runs directly under systemd; the Vite build is served as static files by Caddy, which also terminates HTTPS. Hardening steps are specified — unprivileged users, firewall limited to SSH/HTTP/HTTPS, key-only SSH with root login disabled. `deploy/README.md` states plainly: **"Nothing in this file has been run against a real server yet."** The current blocker is provisioning the VM and pointing DNS.

**What a multi-tenant product additionally requires:** an automated pipeline with staging and production environments and migration gating; a rollback path for a running service; managed or replicated PostgreSQL with point-in-time recovery and automated encrypted off-site backups; horizontal scalability, which the in-memory event bus and in-process WebSocket fan-out currently prevent — a second instance breaks realtime and requires a real broker; centralized logging, metrics and alerting; secrets management beyond hand-edited `.env` files; and **a scheduler**, which the codebase does not have anywhere. That last one is not a nice-to-have: depreciation auto-posting, prepaid and deferred-revenue release, renewal reminders, scheduled chain verification and automated backups are all blocked on it.

---

## 11. Findings

Severity: **S1** blocks the target product · **S2** materially wrong or risky · **S3** should be fixed · **S4** noted.

Findings are numbered `AUD-nn`. They were originally `F-nn`, which collided across their entire range with Document 1's formula register (`F-01`…`F-45`) — Document 1's `F-27` is the gain-on-disposal formula while this document's was the hard-coded-account-codes finding. The prefix was changed so a bare reference is never ambiguous.

### 11.1 Accounting correctness

| ID     | Severity | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-01 | **S1**   | **The profit/loss allocation sweep is dead code.** `EquityEngine.allocateProfitOrLoss` has no production caller. Consequences: profit-share balances never move; `3900` is permanently zero; `PROFIT_WITHDRAWAL` is always rejected because its floor draws against a zero balance; the atomic-reversal trigger can never fire in production; the architecture's "continuous per-transaction sweep" does not exist at runtime.                                                                                                                        |
| AUD-02 | **S1**   | **Trigger deployment unverified.** `triggers.sql` says "STAGED SQL, NOT YET APPLIED". If it was never applied, there is no database-level balance enforcement and no immutability enforcement. Must be verified against the live database before anything is built on these guarantees.                                                                                                                                                                                                                                                               |
| AUD-03 | **S1**   | **The ledger is cash-basis only, structurally.** Invoices and bills never post. Revenue is recognized at receipt, expense at payment. AR and AP exist in the chart of accounts and carry no balance. A correct Balance Sheet cannot be produced from this ledger.                                                                                                                                                                                                                                                                                     |
| AUD-04 | **S1**   | **Fiscal periods are decorative.** `FiscalPeriod` has `OPEN`/`LOCKED` status and `lockedAt`, and `entryDate` is freely backdatable, but **no posting path consults either**. A single grep finds exactly one reference to the repository: its own definition. Published statements are not reproducible.                                                                                                                                                                                                                                              |
| AUD-05 | **S2**   | **Trigger-error mapping is by message substring and is admittedly unverified.** Errors are matched against `error.message` text rather than the PostgreSQL error codes the triggers deliberately set. The source file flags that how Prisma surfaces a trigger exception has never been confirmed against a live database. If the text lands on `.meta` instead, every integrity rejection degrades from a correct 422 to a 500. One instance of exactly this is already known: a money-floor rejection on vendor payment returns 500 instead of 422. |
| AUD-06 | **S2**   | **The money-location floor is a current-total check, not point-in-time.** The trigger sums all lines for the location with no date filter. A backdated entry can drive the historical balance negative on an intermediate date while the current total stays non-negative, and nothing detects it. The as-of-date balance method exists and would surface it; no invariant check uses it.                                                                                                                                                             |
| AUD-07 | **S2**   | **Asset disposal measures gain and loss against original cost**, because depreciation does not exist. A three-year-old laptop sold at market value books an artificially large loss. Honestly documented as a deferral, and materially wrong on the P&L the moment any asset is disposed of.                                                                                                                                                                                                                                                          |
| AUD-08 | **S2**   | **No system-wide debit-equals-credit assertion in the verification run.** `computeSystemWideTotals` exists and is never called. The per-entry check covers it transitively; the headline invariant is not asserted directly. The engine's own doc comment claims eight checks while seven run.                                                                                                                                                                                                                                                        |
| AUD-09 | **S3**   | The money floor keys on `moneyAccountId`, not on the GL account. A line hitting a cash GL account without that field set bypasses the floor entirely. Latent today because every path sets it and there is no generic posting endpoint.                                                                                                                                                                                                                                                                                                               |
| AUD-10 | **S3**   | An entry with **zero lines** passes the balance trigger (0 = 0). Only application-level validation requires at least one line.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| AUD-11 | **S3**   | The money-floor trigger is not deferred and fires per row, so intra-entry line **ordering is load-bearing**. An entry crediting a location before a compensating debit to the same location lands would be rejected even though the entry as a whole is fine. No current shape does this; nothing prevents a future one.                                                                                                                                                                                                                              |
| AUD-12 | **S3**   | Entry type is largely a label outside the equity space. Only the equity change rule constrains account type by entry type. Nothing stops an EXPENSE-typed entry from crediting a revenue account.                                                                                                                                                                                                                                                                                                                                                     |
| AUD-13 | **S3**   | `Account` has no unique constraint on (founder, equity subtype). A second capital account for a founder would make lookups pick an arbitrary row and would make one trigger raise on multiple rows.                                                                                                                                                                                                                                                                                                                                                   |
| AUD-14 | **S4**   | A duplicated object key in a money-computing return literal in `client-due-service/due-calculation.ts` — harmless at runtime, should be deleted.                                                                                                                                                                                                                                                                                                                                                                                                      |

### 11.2 Product and feature gaps

| ID     | Severity | Finding                                                                                                                                                                                                                                            |
| ------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-20 | **S1**   | No Balance Sheet, no Cash Flow Statement, no Statement of Retained Earnings. Three of the four statements the source treats as primary do not exist.                                                                                               |
| AUD-21 | **S1**   | No inventory, no COGS, no FIFO/LIFO/average cost. An entire chapter of the source has no product surface.                                                                                                                                          |
| AUD-22 | **S1**   | No depreciation, no amortization, no intangibles. Two chapters of the source have no product surface. Assets are held at cost indefinitely.                                                                                                        |
| AUD-23 | **S1**   | No accruals, no prepaids, no deferred revenue, no adjusting entries.                                                                                                                                                                               |
| AUD-24 | **S1**   | No period close, no closing entries, no income summary posting, no retained-earnings roll-forward.                                                                                                                                                 |
| AUD-25 | **S1**   | No financial ratios of any kind. A runway figure and an unwired health-weights policy are the entire analytical surface.                                                                                                                           |
| AUD-26 | **S2**   | The chart of accounts is **fixed at seed time** — there is no create, update or archive endpoint. A business cannot add an account.                                                                                                                |
| AUD-27 | **S2**   | GL account codes are hard-coded as string literals inside services — `'3900'`, `'3300'`, `'2500'`, `'7200'`, `'6900'`, `'6800'`, `'7100'`, `'2300'`. A business with a different chart cannot be onboarded.                                        |
| AUD-28 | **S2**   | Trial Balance has no as-of-date; the Founder Equity Statement has no partial-period opening and closing. Both are since-inception or current-moment only.                                                                                          |
| AUD-29 | **S2**   | No onboarding of any kind. A repository-wide search for onboarding, tour or walkthrough returns only incidental matches. A new user lands on a dashboard of empty states.                                                                          |
| AUD-30 | **S2**   | No in-app education. No glossary, no term explanations, no tooltips — a `Tooltip` primitive does not exist in the component library. One search for explanatory copy across all pages returns a single hit: a reversal-reason placeholder.         |
| AUD-31 | **S2**   | No beginner/advanced mode separation. The plain-language layer sits _alongside_ the accounting layer rather than being a switchable presentation of it, so the chart of accounts, journal, audit trail and debit/credit tables are always exposed. |
| AUD-32 | **S2**   | No plain-language post-action confirmation. Posting drops the user into the accountant-facing debit/credit view.                                                                                                                                   |
| AUD-33 | **S3**   | Aging exists only as backend buckets rendered as one line of dashboard text. No aging report page, no customer×bucket matrix, no drill-down.                                                                                                       |
| AUD-34 | **S3**   | No customer or vendor statement of account.                                                                                                                                                                                                        |
| AUD-35 | **S3**   | Invoicing is thin: no template customization, no logo on the invoice, no send action, no payment link, no recurring invoices, no quotes, no credit notes.                                                                                          |
| AUD-36 | **S3**   | No import except bank statements, and that import requires typing exact CSV header names — no auto-detection, no preview, no saved profiles. No import for accounts, customers, vendors, products or opening balances.                             |
| AUD-37 | **S3**   | Export is CSV and print on four report pages only. No whole-company export; the specified accountant pack does not exist.                                                                                                                          |
| AUD-38 | **S3**   | Search exists on four screens; there is no global search. No search on vendors, bills, invoices, assets, subscriptions, expenses, deposits, budgets or documents.                                                                                  |
| AUD-39 | **S3**   | Notifications are ephemeral toasts. No notification centre, no unread state, no email or push, no scheduled reminders.                                                                                                                             |
| AUD-40 | **S4**   | No bulk actions, no sortable grid (deferred by design), no saved views, no keyboard shortcuts.                                                                                                                                                     |

### 11.3 Multi-tenancy blockers

Every item here must be resolved before a second business can exist.

| ID     | Severity | Finding                                                                                                                                                                                                                                                                                    |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AUD-50 | **S1**   | **No tenant column on any model.** Every table is implicitly one company's data.                                                                                                                                                                                                           |
| AUD-51 | **S1**   | **Ledger verification hard-fails unless exactly two founders exist.** Any third user breaks verification, the database audit CLI, and every scenario and stress assertion.                                                                                                                 |
| AUD-52 | **S1**   | The equity engine throws unless there are exactly two founders; the split function hard-divides by two. There is no ownership-percentage model anywhere.                                                                                                                                   |
| AUD-53 | **S1**   | The chart of accounts is seeded **per named person** — capital and profit-share accounts are created for two specific individuals by name.                                                                                                                                                 |
| AUD-54 | **S1**   | **No roles or permissions**, and an authorization layer that explicitly declines to model them.                                                                                                                                                                                            |
| AUD-55 | **S1**   | No account lifecycle: no signup, no invitation, no password reset, no self-service anything. Credentials are set by a server-side CLI whose usage examples hard-code a founder's name.                                                                                                     |
| AUD-56 | **S2**   | Single-process realtime — an in-memory event bus and in-process WebSocket subscriber. A second application instance breaks realtime.                                                                                                                                                       |
| AUD-57 | **S2**   | Single shared document and backup directories with no tenant partitioning; one process-wide backup encryption key for all data.                                                                                                                                                            |
| AUD-58 | **S2**   | A single global monotonic audit sequence, by explicit decision, which does not partition per tenant.                                                                                                                                                                                       |
| AUD-59 | **S2**   | Currency is implicit BDT with no column, no enum and no formatting parameter. VAT is a flat 5% rule; the fiscal year is fixed July–June.                                                                                                                                                   |
| AUD-60 | **S3**   | Branding is locked to one logo on every surface with no theming path. Deployment hard-codes one VM, one domain, one database.                                                                                                                                                              |
| AUD-61 | **S3**   | Prisma has limited native support for PostgreSQL row-level security. Tenant isolation will need either a session-variable pattern with RLS policies, or disciplined query-layer scoping with a repository-level guard, or both. This is a design decision Document 3 must make explicitly. |

### 11.4 Documentation drift

| ID     | Severity | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-70 | **S2**   | **`VERSION-1-FEATURE-COVERAGE.md` is materially stale.** Dated 2026-07-19, it lists as not-built: bank reconciliation, asset register, client and vendor due, subscriptions, budgets, documents vault, tags, audit trail query and trace, MFA, the P&L and VAT reports, and eight of ten dashboard widgets. **All of these now exist in code.** Its headline conclusion that the system is not feature complete cannot be trusted as a current picture.                                                              |
| AUD-71 | **S2**   | `DATABASE-ER-DIAGRAM.md` describes "the 9 tables that exist as of Phase 1A… not yet migrated" against a ~40-model schema with 14 applied migrations.                                                                                                                                                                                                                                                                                                                                                                 |
| AUD-72 | **S2**   | `FINANCIAL-VERIFICATION.md` still says verification has never been executed against a live PostgreSQL instance, though it has run live since 2026-07-17.                                                                                                                                                                                                                                                                                                                                                             |
| AUD-73 | **S2**   | `PROJECT-ROADMAP.md` (2026-07-19) shows Phase 3 as not started; bank reconciliation shipped and was live-verified 2026-07-23.                                                                                                                                                                                                                                                                                                                                                                                        |
| AUD-74 | **S2**   | The locked architecture document claims the schema reserves entity and currency fields for a future multi-entity, multi-currency version. **It does not** — a grep for currency returns zero hits and no entity or company column exists on any model. The V2 path is not pre-reserved as claimed.                                                                                                                                                                                                                   |
| AUD-75 | **S3**   | Specified-but-unbuilt scope, from the governance documents: dual-approval infrastructure for the six irreversible actions (no confirmations table, no service, no route); fiscal period locking; export/accountant pack; goals; financial health score; AI insights; corporate tax provision; depreciation; engagements, projects, milestones and rate cards; company reserve; gateway-fee separation; the receipt-required threshold; concentration and payment-behaviour scoring; the formal equity adjustment UI. |

### 11.5 Accepted trade-offs — do not "fix" these

Recorded in `KNOWN-ISSUES.md` with reasoning; each was a deliberate decision.

- Vite and Vitest development-tooling CVEs, deferred because they affect only the dev server and test runner and fixing requires an unverified major version jump.
- No SVG rasterization tooling in the development environment.
- The polymorphic tag join table has no database foreign key — a generic entity-type/entity-id pair cannot carry one.
- Balance sign convention deliberately implemented twice, in production and in verification, so a bug in one cannot pass the other.
- Audit writes are best-effort and post-commit, accepting that a crash can lose one audit row rather than accepting that a broken subscriber can roll back committed money.

---

## 12. Component-by-component disposition

| Component                                               | Verdict               | Rationale                                                                                                                                                      |
| ------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Journal posting service and unit-of-work pattern        | **Keep**              | The strongest design in the codebase. Add tenant scoping only.                                                                                                 |
| Journal entry / line schema                             | **Keep + extend**     | Add `businessId`, dimension columns, source-document link, and the missing indexes.                                                                            |
| Balance engine                                          | **Keep + extend**     | Add as-of-date variants everywhere and tenant scoping.                                                                                                         |
| Verification engine                                     | **Keep + extend**     | Add the new invariants from Document 1 §4. Remove the two-founder hard failure.                                                                                |
| Database triggers                                       | **Keep + extend**     | **Verify deployment first.** Add period-lock enforcement, tenant checks, minimum-line-count. Fix the point-in-time floor.                                      |
| Reference numbering                                     | **Keep**              | Counter-table approach is correct. Scope counters per tenant.                                                                                                  |
| Audit hash chain                                        | **Keep + refactor**   | Partition the sequence per tenant.                                                                                                                             |
| Event bus                                               | **Refactor**          | Replace the in-memory transport with a broker for multi-instance. The interface is right.                                                                      |
| Chart of accounts service                               | **Rebuild**           | Read-only, fixed at seed, hard-coded codes. Needs full CRUD, templates, hierarchy, and semantic roles.                                                         |
| Transaction engine (business actions)                   | **Keep + extend**     | The right shape. Extend from 8 actions to the full posting-rule catalogue; replace hard-coded codes with role resolution.                                      |
| Equity engine                                           | **Rebuild**           | Two-founder and 50/50 assumptions are structural. Replace with an owner/ownership model. Wire the allocation, or drop it in favour of a standard period close. |
| Client / invoice / receipt services                     | **Refactor**          | Correct as subledger; must additionally post to AR under accrual.                                                                                              |
| Vendor / bill / payment services                        | **Refactor**          | Same, for AP.                                                                                                                                                  |
| Asset register                                          | **Keep + extend**     | Add depreciation schedules, accumulated depreciation, methods, intangibles.                                                                                    |
| Subscriptions, budgets, office expenses, money deposits | **Keep + generalize** | Sound modules; remove hard-coded account codes.                                                                                                                |
| Reconciliation engine                                   | **Keep**              | Substantial and well built. Improve the import UX.                                                                                                             |
| Documents vault                                         | **Keep + refactor**   | Add tenant-partitioned storage.                                                                                                                                |
| Tags                                                    | **Keep**              | Fine as is.                                                                                                                                                    |
| Report service                                          | **Extend heavily**    | Four reports today; the target needs roughly twenty.                                                                                                           |
| Auth service                                            | **Rebuild**           | Founder-as-identity, CLI-only credentials, no roles, no lifecycle.                                                                                             |
| Authorization plugin                                    | **Rebuild**           | Explicitly has no model to extend.                                                                                                                             |
| Frontend design system                                  | **Keep**              | Carries forward intact.                                                                                                                                        |
| Posting forms and plain-language layer                  | **Keep + extend**     | Already ~60% of Simple Mode. Add the confirmation half, mode separation, and the education layer.                                                              |
| Dashboard                                               | **Keep + extend**     | Structure is right; needs the new figures.                                                                                                                     |
| Governance process                                      | **Keep**              | The eleven-step pipeline, migration review, rollback test and per-trigger suite rules should govern the new work unchanged.                                    |

---

## 13. What the audit changes about the plan

Three things this audit establishes that a plan written without it would get wrong:

1. **The plain-language capture model already exists and works.** The plan should not budget for building "Simple Mode" from scratch. It should budget for completing it — the confirmation half, the mode separation, and the education layer — and for extending its action catalogue as new accounting capability lands.

2. **The accrual conversion is the critical path, not inventory or statements.** The Balance Sheet cannot be correct until AR and AP carry real balances. Inventory cannot be correct until purchases post to an asset. Depreciation cannot post until there is a scheduler. Every headline missing feature sits downstream of accrual conversion, and accrual conversion sits downstream of the tenant boundary. Any roadmap that sequences "Balance Sheet" before "accrual" is wrong.

3. **The governance discipline is an asset worth more than any single feature.** A team that writes rollback SQL for every migration, tests one trigger per file with boundary and concurrency cases, records superseded decisions rather than overwriting them, and treats an undocumented UI component as a process violation, can be trusted with a much larger system. The plan should extend that process rather than replace it — and should start by fixing the four stale governance documents identified in §11.4, because a stale status document in a project that treats status documents as binding is a process failure, not a documentation nit.

---

**End of Document 5.**

---

## Verification pass

This document was reviewed adversarially against the source book and against the other five documents before release. Corrections made are recorded in Document 1 §8 — they include three accounting errors that would have produced wrong books (the periodic COGS closing entry, the periodic COGS formula, and an inverted retained-earnings identity that would have caused a correct period close to be rejected), two source deviations now stated rather than silently followed, and four identifier-namespace collisions resolved. Anything a later reader finds that is still wrong should be added there, not fixed silently.
