# Document 3 — Technical Requirements Document

**Product:** Nimikh Books (working name)
**Evolving from:** N-FOS · Fastify + Prisma + PostgreSQL + React monorepo
**Contracts:** Document 1 (domain), Document 2 (product), Document 5 (implementation reality)
**Status:** v1.0 — the engineering contract
**Date:** 2026-08-17

> **How to use this document.** The TRD is the engineering contract. It specifies _what must be true_ of the system, not line-by-line implementation. Where it conflicts with the PRD, the PRD wins on product behaviour and this document must change. Where it conflicts with the existing codebase, this document wins and Document 6 sequences the change. Every schema and API decision below derives from a stated accounting requirement; nothing here is architecture for its own sake.

---

## 1. Architectural principles

Six principles, each inherited from N-FOS or forced by the accounting domain. Every subsequent section is an application of one of them.

**A1 — One write gateway.** Only the Journal Posting Service writes `journal_entries` or `journal_lines`. Every engine — transaction, inventory, depreciation, adjustment, close — _proposes_ entries and posts them through that gateway, inside the caller's transaction where atomicity with a domain row is required. This is N-FOS's strongest existing design and it carries forward unchanged.

**A2 — No stored balances.** Every balance and every statement figure is derived from journal lines at read time. Where performance demands materialization, the materialized value is a **cache with a derivable authority**, never a source of truth, and a verification job proves it matches. N-FOS holds this rule absolutely today; the new engines must not break it.

**A3 — Integrity at the lowest possible layer.** An accounting invariant that can be enforced by a database constraint is enforced by a database constraint. Service validation is defence in depth, not the authority. An invariant enforced only in application code is one raw SQL statement away from being violated.

**A4 — Verification is independent of production.** The verification engine re-derives every invariant using code deliberately _not_ shared with the production balance engine. Duplication here is a correctness feature. N-FOS does this already and documents why at both copies; every new invariant follows the same pattern.

**A5 — Tenancy is a database property, not a query convention.** Every business-scoped table carries `business_id`, and isolation is enforced by PostgreSQL row-level security driven by a session variable — not by remembering to add a `where` clause. A query bug must not be able to cross a tenant boundary.

**A6 — The client computes nothing financial.** Every figure rendered comes from the API verbatim. The client formats; it never calculates, aggregates, or derives. N-FOS enforces this and states it in source comments across the dashboard, the CSV exporter and the posting forms.

---

## 2. System architecture

```
                          ┌─────────────────────────┐
                          │  Web (React PWA)        │
                          │  Simple / Accounting    │
                          └───────────┬─────────────┘
                                      │ REST + WebSocket
              ┌───────────────────────┴────────────────────────┐
              │              API (Fastify)                      │
              │  routes → services → repositories → Prisma      │
              │  tenant context · auth · authz · rate limit     │
              └───────────────────────┬────────────────────────┘
                                      │
   ┌──────────────────────────────────┼──────────────────────────────────┐
   │                                  │                                  │
┌──┴──────────┐  ┌────────────────────┴──────────┐  ┌───────────────────┴──┐
│ PostgreSQL  │  │  Domain engines               │  │  Platform             │
│ RLS · trig- │  │  Transaction · Inventory      │  │  Job scheduler        │
│ gers · funcs│  │  Depreciation · Adjustment    │  │  Event broker         │
│             │  │  Close · Reporting · Tax      │  │  Object storage       │
└─────────────┘  └───────────────────────────────┘  │  Mail                 │
                                                     └──────────────────────┘
```

### 2.1 Layer contract

| Layer        | May depend on                                  | Must never                                             |
| ------------ | ---------------------------------------------- | ------------------------------------------------------ |
| Routes       | Services, contracts                            | Contain business logic; touch Prisma                   |
| Services     | Repository interfaces, engines, other services | Import `PrismaClient` directly                         |
| Engines      | Repository interfaces, the posting service     | Write to the ledger except through the posting service |
| Repositories | Prisma                                         | Contain business rules                                 |
| Verification | Raw SQL and its own arithmetic                 | Import the production balance engine                   |

This is N-FOS's existing layering, which is sound. The only addition is the engine layer, which sits beside services and is subject to A1.

### 2.2 Deployment topology

**MVP:** single API instance, managed PostgreSQL with point-in-time recovery, object storage for documents, Redis for the event broker and job queue, CDN for static assets.

**Scale:** horizontally scaled stateless API behind a load balancer; PostgreSQL primary with read replicas serving reports; the job scheduler as a separate worker fleet.

**The blocker to fix first:** N-FOS's event bus is in-memory and the WebSocket subscriber is in-process. A second instance breaks realtime. Replacing the transport behind the existing bus interface is the minimum change; the interface itself is well designed and stays.

---

## 3. Technology stack

| Concern       | Choice                                                 | Rationale / change from N-FOS                                                    |
| ------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Runtime       | Node.js 22 LTS                                         | Upgrade from 20                                                                  |
| API           | Fastify 5                                              | Keep                                                                             |
| ORM           | Prisma 5                                               | Keep. **RLS caveat — see §6.3**                                                  |
| Database      | PostgreSQL 16+                                         | Keep. Triggers, RLS, generated columns and window functions are all load-bearing |
| Validation    | Zod + fastify-type-provider-zod                        | Keep — end-to-end typed contracts are a genuine asset                            |
| API docs      | OpenAPI via @fastify/swagger                           | Keep                                                                             |
| Auth          | JWT access + rotating hashed refresh; Argon2id; TOTP   | Keep the primitives, replace the model                                           |
| Money         | `Prisma.Decimal` (decimal.js) over `NUMERIC(18,2)`     | Keep. **No floats anywhere, including JSON**                                     |
| Quantities    | `NUMERIC(20,6)`                                        | New — inventory quantities need more than 2dp                                    |
| IDs           | UUIDv7, application-generated                          | Keep                                                                             |
| Events        | Redis Streams behind the existing bus interface        | **Change** — replaces the in-memory bus                                          |
| Jobs          | BullMQ on Redis                                        | **New** — N-FOS has no scheduler at all                                          |
| Storage       | S3-compatible object storage, tenant-prefixed          | **Change** — replaces the single shared local directory                          |
| Cache         | Redis                                                  | New                                                                              |
| Frontend      | React 18, Vite, TanStack Query, Tailwind, shadcn/Radix | Keep                                                                             |
| PDF           | Server-side headless Chromium rendering HTML templates | New — statements must be print-exact                                             |
| Testing       | Vitest, Testing Library, Playwright                    | Keep, **add E2E**                                                                |
| Observability | OpenTelemetry, structured logs, metrics, alerting      | New                                                                              |

---

## 4. Data model

### 4.1 Conventions

Inherited from N-FOS and all correct:

- Primary keys: `UUID`, UUIDv7 generated in application code, never a database default.
- Money: `NUMERIC(18,2)`, exact decimal, no floats — extending to JSON, where money is serialized as a decimal string.
- Quantities and unit costs: `NUMERIC(20,6)`.
- Instants: `TIMESTAMPTZ(3)`. Calendar dates: `DATE`. `entry_date` (business-effective, backdatable) is always distinct from `server_created_at`.
- Soft delete: `archived_at`. Nothing is hard-deleted.
- Every business-scoped table: `business_id UUID NOT NULL` with an index, and an RLS policy.

### 4.2 Tenancy and identity

```
Business
  id · name · legalName · businessType(SERVICE|RETAIL|MIXED)
  fiscalYearStartMonth(1-12) · functionalCurrency · country · timezone
  reportingBasis(CASH|ACCRUAL) · inventorySystem(PERPETUAL|PERIODIC|NONE)
  defaultCostingMethod(FIFO|LIFO|WEIGHTED_AVERAGE|SPECIFIC)
  materialityThreshold · capitalizationThreshold
  taxModuleKey? · status · createdAt · archivedAt

User                                    -- global identity, not per business
  id · email(unique) · passwordHash · emailVerifiedAt
  mfaSecretEncrypted? · mfaEnabled · name · locale · status

BusinessMembership                      -- the join that replaces `Founder`
  id · businessId · userId · role(OWNER|ADMIN|ACCOUNTANT|BOOKKEEPER|VIEWER)
  invitedByUserId? · acceptedAt? · status
  UNIQUE(businessId, userId)

Owner                                   -- an equity holder, not necessarily a User
  id · businessId · name · userId?
  ownershipPercent NUMERIC(9,6) · capitalAccountId · drawingsAccountId
  startedAt · endedAt?

RefreshToken · Session                  -- unchanged in shape from N-FOS
```

**Why `Owner` is separate from `User`.** An equity holder may not have a login (a silent partner), and a user may have access without owning equity (a bookkeeper). N-FOS conflates the two in `Founder`, which is exactly why the two-founder assumption leaked into the equity engine, the verification engine, the seed and the CLI. Separating them removes that class of coupling permanently.

**Constraint.** The sum of `ownershipPercent` over active owners must equal 100. Enforced by a deferred constraint trigger, not by application code.

### 4.3 Chart of accounts

```
Account
  id · businessId · code · name · description?
  type(ASSET|LIABILITY|EQUITY|REVENUE|EXPENSE)
  systemRole AccountRole?                    -- see §4.4
  parentAccountId?
  liquidityClass(CURRENT|NON_CURRENT)?       -- Balance Sheet section
  expenseClass(OPERATING|NON_OPERATING)?     -- Income Statement section
  cashFlowClass(OPERATING|INVESTING|FINANCING)?
  isContra BOOLEAN · contraOfAccountId?
  isSystem BOOLEAN                           -- system accounts cannot be deleted
  archivedAt?
  UNIQUE(businessId, code)
  UNIQUE(businessId, systemRole) WHERE systemRole IS NOT NULL
```

**Normal balance is not a column.** It is derived from `type`: `ASSET` and `EXPENSE` are debit-normal; `LIABILITY`, `EQUITY` and `REVENUE` are credit-normal. This derivation is implemented **twice on purpose** — once in the balance engine, once in verification — per A4. N-FOS does this today and it must not be "cleaned up" into one place.

**Note on N-FOS's `OTHER` account type.** N-FOS has a sixth type, `OTHER`, used for the P&L clearing account and for gains and other income. This is removed. Gains and other income become `REVENUE`; the clearing account becomes `EQUITY` with `systemRole = INCOME_SUMMARY`. Five types, exactly as the source describes.

**Naming.** `expenseClass` is a poor name once it also classifies revenue accounts as operating or non-operating. The column is therefore **`incomeStatementClass`** with values `OPERATING | NON_OPERATING`, applying to both revenue and expense accounts. Any reference elsewhere in this document set to `expenseClass` means this column.

### 4.4 Semantic account roles

```sql
CREATE TYPE account_role AS ENUM (
  'CASH','BANK','MOBILE_WALLET','ACCOUNTS_RECEIVABLE','INVENTORY',
  'PREPAID_EXPENSE','ACCRUED_REVENUE','FIXED_ASSET','ACCUMULATED_DEPRECIATION',
  'INTANGIBLE_ASSET','ACCUMULATED_AMORTIZATION','ACCOUNTS_PAYABLE',
  'ACCRUED_LIABILITY','UNEARNED_REVENUE','NOTES_PAYABLE','INTEREST_PAYABLE',
  'TAX_PAYABLE','TAX_RECEIVABLE','OWNER_CAPITAL','OWNER_DRAWINGS',
  'RETAINED_EARNINGS','INCOME_SUMMARY','OPENING_BALANCE_SUSPENSE',
  'SALES_REVENUE','SALES_RETURNS','SALES_DISCOUNTS','OTHER_INCOME',
  'INTEREST_INCOME','GAIN_ON_DISPOSAL','COST_OF_GOODS_SOLD','PURCHASES',
  'PURCHASE_RETURNS','PURCHASE_DISCOUNTS','FREIGHT_IN','INVENTORY_SHRINKAGE',
  'DEPRECIATION_EXPENSE','AMORTIZATION_EXPENSE','BAD_DEBT_EXPENSE',
  'INTEREST_EXPENSE','LOSS_ON_DISPOSAL'
);
```

**Requirement TR-COA-01.** No engine, service or posting rule may reference an account by code or by name. Resolution is always `resolveAccount(businessId, role)`. A business may rename and renumber its entire chart with zero engine impact.

This directly eliminates Document 5 AUD-27 — the hard-coded `'6900'`, `'2300'`, `'3900'`, `'3300'`, `'2500'`, `'7200'`, `'6800'`, `'7100'` string literals currently embedded in N-FOS services.

**Requirement TR-COA-02.** Every role required by an enabled module must resolve, checked at business creation and on every module enablement. A missing role is a startup-level error for that business, not a runtime failure at posting time.

**Requirement TR-COA-03.** `OWNER_CAPITAL` and `OWNER_DRAWINGS` resolve _per owner_, not per business. `Account` therefore carries a nullable `ownerId`, and the uniqueness rule splits in two:

```sql
-- business-wide roles: exactly one account each
CREATE UNIQUE INDEX ON accounts (business_id, system_role)
  WHERE system_role IS NOT NULL AND owner_id IS NULL;
-- per-owner roles: exactly one account per owner per role
CREATE UNIQUE INDEX ON accounts (business_id, system_role, owner_id)
  WHERE system_role IS NOT NULL AND owner_id IS NOT NULL;
```

Resolution is `resolveAccount(businessId, role, ownerId?)`. Without the `ownerId` column and the split index, the §4.3 constraint would make a second owner's capital account impossible to create — which is exactly the two-founder failure mode this section exists to remove. `Owner.capitalAccountId` and `Owner.drawingsAccountId` remain as convenience pointers, not as the constraint.

### 4.5 The ledger

```
JournalEntry
  id · businessId · entryNumber(UNIQUE per business, gap-free)
  entryDate DATE · fiscalPeriodId
  entryType JournalEntryType · description
  sourceType · sourceId                      -- which action/engine produced this
  reversalOfEntryId? UNIQUE · reversedByEntryId?
  isAdjusting BOOLEAN · isClosing BOOLEAN
  createdByUserId · serverCreatedAt
  INDEX(businessId, entryDate)
  INDEX(businessId, entryType)
  INDEX(businessId, fiscalPeriodId)
  INDEX(businessId, sourceType, sourceId)

JournalLine
  id · businessId · journalEntryId · lineNumber
  accountId
  debit NUMERIC(18,2) NOT NULL DEFAULT 0
  credit NUMERIC(18,2) NOT NULL DEFAULT 0
  description?
  -- dimensions
  moneyAccountId? · customerId? · vendorId? · productId?
  assetId? · ownerId? · projectId?
  INDEX(businessId, journalEntryId)          -- ** missing in N-FOS today **
  INDEX(businessId, accountId, journalEntryId)
  INDEX(businessId, moneyAccountId)
  CHECK (debit >= 0 AND credit >= 0)
  CHECK ((debit = 0) <> (credit = 0))        -- exactly one side non-zero
```

**Separate debit and credit columns, not a signed amount.** Inherited from N-FOS and correct: it makes the balance invariant a direct `SUM(debit) = SUM(credit)` in SQL, makes reversal a column swap rather than a sign flip, and makes the T-account and trial balance renderings trivial.

**`isAdjusting` and `isClosing` are new** and required by FR-141, FR-142 and the accountant pack: adjusting and closing entries must be listable separately from ordinary postings.

**The two missing indexes are fixed here.** Document 5 records that `journal_entries` has no index at all and `journal_lines` has none on `journal_entry_id`, despite every read doing `include: { lines: true }` and every report filtering on `entry_date`.

### 4.6 Fiscal periods

```
FiscalPeriod
  id · businessId · periodStart DATE · periodEnd DATE
  periodType(MONTH|QUARTER|YEAR) · fiscalYear
  status(OPEN|CLOSING|CLOSED|LOCKED)
  closedAt? · closedByUserId? · lockedAt? · lockedByUserId?
  reopenedAt? · reopenReason?
  UNIQUE(businessId, periodStart, periodEnd, periodType)
```

**Requirement TR-PER-01.** No posting is accepted into a `CLOSED` or `LOCKED` period. Enforced by a database trigger, not only in service code — because imports, scheduled jobs and future code paths must all be covered.

This closes Document 5 AUD-04: N-FOS has this model and **nothing in the codebase consults it**.

**Requirement TR-PER-02.** `CLOSING` is a transient status during the close workflow, during which only adjusting and closing entries may post.

### 4.7 Sales cycle

```
Customer      id · businessId · name · code · email · phone · address
              paymentTermsDays · creditLimit? · notes · archivedAt

Invoice       id · businessId · customerId · invoiceNumber(UNIQUE per business)
              issueDate · dueDate · status(DRAFT|ISSUED|PARTIAL|PAID|VOID)
              subtotal · taxTotal · total
              journalEntryId?                 -- set when issued under accrual
              archivedAt

InvoiceLine   id · businessId · invoiceId · lineNumber · description
              productId? · quantity · unitPrice · lineTotal
              revenueAccountId · taxCodeId? · taxAmount

Receipt       id · businessId · customerId · receiptNumber
              receiptDate · amount · moneyAccountId
              journalEntryId UNIQUE NOT NULL   -- created atomically with the entry

ReceiptAllocation
              id · businessId · receiptId · invoiceId · amountApplied

CreditNote    id · businessId · customerId · creditNoteNumber · date
              amount · reason · journalEntryId UNIQUE NOT NULL
```

**The change from N-FOS.** Today, `Invoice` has no `journalEntryId` and never posts; only `Receipt` posts, and it posts _revenue_. Under accrual, the invoice posts revenue and AR, and the receipt posts cash and reduces AR. This is the single largest behavioural change in the system.

**`ReceiptAllocation` is new** and required by FR-73: a receipt may settle several invoices, and an invoice may be settled by several receipts. N-FOS's one-receipt-to-one-invoice model cannot express partial or bulk payment.

### 4.8 Purchase cycle

Mirrors §4.7: `Vendor`, `Bill`, `BillLine`, `Payment`, `PaymentAllocation`, `DebitNote`. `BillLine` carries `accountId` **or** `productId` — a bill line either expenses to a category, capitalizes to an asset, or increases inventory, and which one it does is determined by the line, not by the bill.

### 4.9 Inventory

```
Product
  id · businessId · sku · name · productType(STOCK|NON_STOCK|SERVICE)
  unitOfMeasure · salePrice? · purchasePrice?
  incomeAccountId · expenseAccountId · inventoryAccountId?
  costingMethod?                    -- overrides the business default
  reorderLevel? · isSerialized · archivedAt
  UNIQUE(businessId, sku)

InventoryLayer                      -- perpetual only
  id · businessId · productId
  acquiredAt · sourceType · sourceId
  quantityIn NUMERIC(20,6) · quantityRemaining NUMERIC(20,6)
  unitCost NUMERIC(20,6) · totalCost NUMERIC(18,2)
  serialNumber?
  INDEX(businessId, productId, acquiredAt)
  CHECK (quantityRemaining >= 0 AND quantityRemaining <= quantityIn)

InventoryMovement                   -- every quantity change, ever
  id · businessId · productId · movementDate
  movementType(PURCHASE|SALE|RETURN_IN|RETURN_OUT|ADJUSTMENT|
               COUNT|TRANSFER|OPENING)
  quantity NUMERIC(20,6)            -- signed
  unitCost? · totalCost?
  journalEntryId? · sourceType · sourceId

LayerConsumption                    -- which layers a sale actually consumed
  id · businessId · inventoryMovementId · inventoryLayerId
  quantityConsumed · unitCost · totalCost
```

**`LayerConsumption` is the requirement that makes COGS explainable.** Without it, a COGS figure is an assertion. With it, every taka of COGS traces to the specific purchase it came from — which is what FR-95 and the accountant's review both need, and what makes FIFO versus LIFO demonstrable rather than merely claimed.

```
StockCount
  id · businessId · countDate · status(DRAFT|COUNTING|COMPLETED)
  journalEntryId?                   -- the adjustment entry
StockCountLine
  id · businessId · stockCountId · productId
  expectedQuantity · countedQuantity · variance
  expectedValue · countedValue
```

### 4.10 Fixed assets and intangibles

```
Asset
  id · businessId · assetNumber · name · description
  assetClass(TANGIBLE|INTANGIBLE) · categoryId
  cost · purchaseDate · inServiceDate
  salvageValue · usefulLifeMonths
  legalLifeMonths?                  -- intangibles only
  depreciationMethod(STRAIGHT_LINE|DOUBLE_DECLINING|UNITS_OF_PRODUCTION|NONE)
  totalExpectedUnits?               -- units-of-production only
  assetAccountId · accumulatedAccountId · expenseAccountId
  status(ACTIVE|FULLY_DEPRECIATED|DISPOSED)
  acquisitionJournalEntryId UNIQUE NOT NULL
  disposalDate? · disposalProceeds? · disposalJournalEntryId? UNIQUE

DepreciationSchedule
  id · businessId · assetId · periodNumber · periodStart · periodEnd
  openingBookValue · depreciationAmount
  accumulatedDepreciation · closingBookValue
  status(SCHEDULED|POSTED|SKIPPED) · journalEntryId?
  UNIQUE(businessId, assetId, periodNumber)
```

**The schedule is materialized, and this is a deliberate exception to A2.** Depreciation is not derivable from the ledger — it is a forward-looking plan that _produces_ ledger entries. The schedule is generated once at asset creation, displayed in full before anything posts (FR-113), and each row posts on its period. Regenerating a schedule after entries have posted is a controlled operation that preserves posted rows and recalculates only future ones.

**Requirement TR-DEP-01.** Accumulated depreciation may never exceed depreciable cost (`cost − salvageValue`). The double-declining method's final period is trued up so closing book value equals salvage exactly. Verified as invariant INV-13.

**Requirement TR-DEP-02.** For intangibles, the amortization term is `min(usefulLifeMonths, legalLifeMonths)`, and the system records and displays which one governed.

### 4.11 Adjustments

```
PrepaidItem      id · businessId · description · totalAmount
                 coverageStart · coverageEnd · periodCount
                 prepaidAccountId · expenseAccountId
                 sourceJournalEntryId · status

DeferredRevenueItem
                 -- mirror of PrepaidItem: liability → revenue

AdjustmentSchedule
                 id · businessId · itemType · itemId
                 periodNumber · periodStart · periodEnd · amount
                 status(SCHEDULED|POSTED) · journalEntryId?

Loan             id · businessId · lenderName · principal · interestRate
                 startDate · termMonths · repaymentFrequency
                 notesPayableAccountId · interestExpenseAccountId
                 interestPayableAccountId
LoanSchedule     id · businessId · loanId · periodNumber · dueDate
                 principalPortion · interestPortion · closingBalance
                 status · journalEntryId?
```

Same exception to A2 as §4.10, for the same reason: these are plans that generate entries, not derivations from entries.

### 4.12 Audit and integrity

```
AuditEvent
  id · businessId · sequence BIGINT          -- monotonic PER BUSINESS
  eventType · entityType · entityId · userId
  payload JSONB · occurredAt
  requestId? · correlationId?
  prevHash · hash
  UNIQUE(businessId, sequence)

VerificationRun
  id · businessId · runAt · trigger(SCHEDULED|MANUAL|POST_CLOSE)
  status(PASS|FAIL|WARN) · checkResults JSONB · durationMs
```

**`sequence` becomes per-business.** N-FOS uses a single global monotonic sequence by explicit decision. That does not partition across tenants and would leak activity volume between businesses. The gap-free property is preserved by computing `MAX(sequence)+1` for that business inside a serializable transaction — the same technique, scoped.

### 4.13 Complete model list

| Group              | Models                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Tenancy & identity | Business, User, BusinessMembership, Owner, RefreshToken, Session, Invitation                              |
| Chart & ledger     | Account, JournalEntry, JournalLine, FiscalPeriod, EntryNumberCounter                                      |
| Money              | MoneyAccount, Transfer, StatementImport, StatementLine, ReconciliationMatch, ReconciliationReport         |
| Sales              | Customer, Quote, QuoteLine, Invoice, InvoiceLine, Receipt, ReceiptAllocation, CreditNote                  |
| Purchases          | Vendor, Bill, BillLine, Payment, PaymentAllocation, DebitNote                                             |
| Inventory          | Product, ProductCategory, InventoryLayer, InventoryMovement, LayerConsumption, StockCount, StockCountLine |
| Assets             | Asset, AssetCategory, DepreciationSchedule                                                                |
| Adjustments        | PrepaidItem, DeferredRevenueItem, AdjustmentSchedule, Loan, LoanSchedule                                  |
| Close              | ClosePeriodRun, CloseChecklistItem                                                                        |
| Tax                | TaxCode, TaxRate, TaxReturnPeriod                                                                         |
| Platform           | Document, Tag, EntityTag, AuditEvent, VerificationRun, Notification, ImportBatch, ImportRow, ScheduledJob |

~55 models, against N-FOS's ~40. Roughly 25 carry forward with a `business_id` added; roughly 30 are new.

---

## 5. Accounting engine

### 5.1 Journal Posting Service

The single write gateway. Interface unchanged from N-FOS:

```
post(businessId, entry, ctx) → PostedEntry
reverse(businessId, entryId, reason, ctx) → PostedEntry
postWithinTransaction(tx, businessId, entry, ctx) → PostedEntry
reverseWithinTransaction(tx, businessId, entryId, reason, ctx) → PostedEntry
```

Validation before any write:

| Check | Rule                                                                            |
| ----- | ------------------------------------------------------------------------------- |
| V-01  | At least two lines                                                              |
| V-02  | Each line has exactly one non-zero side, non-negative                           |
| V-03  | Σ debits = Σ credits, exactly, to the paisa                                     |
| V-04  | Every account belongs to this business and is not archived                      |
| V-05  | The target fiscal period is `OPEN` (or `CLOSING` for adjusting/closing entries) |
| V-06  | Entry date falls within the resolved fiscal period                              |
| V-07  | Every dimension reference belongs to this business                              |
| V-08  | The entry type is permitted to touch the account types it touches               |

V-08 is new and closes Document 5 AUD-12: today only the equity rule constrains account type by entry type, so nothing prevents an expense-typed entry from crediting a revenue account.

Isolation is `SERIALIZABLE`, unchanged. Transactions are `READ COMMITTED` only for pure reads.

### 5.2 Balance Engine

```
getAccountBalance(businessId, accountId, asOf?) → Decimal
getAccountMovement(businessId, accountId, from, to) → {debit, credit, net}
getTrialBalance(businessId, asOf, adjusted) → TrialBalanceLine[]
getMoneyAccountBalance(businessId, moneyAccountId, asOf?) → Decimal
getBalancesByRole(businessId, roles[], asOf?) → Map<role, Decimal>
getBalancesByType(businessId, type, asOf?) → AccountBalance[]
```

**Every method takes `asOf`.** N-FOS's trial balance is current-moment only and its equity statement is since-inception only (Document 5 AUD-28). Point-in-time is the default expectation of every financial report; it cannot be an afterthought.

**Performance.** Balances aggregate `journal_lines` filtered by `business_id`, `account_id` and a joined `entry_date`. The composite index in §4.5 plus a covering index on `(business_id, account_id, journal_entry_id) INCLUDE (debit, credit)` handles this to well past the point where any small business would notice. Beyond that, §12.

### 5.3 Transaction Engine

Posting rules are **declarative data**, not procedural code — so they can be tested, audited, versioned and rendered to the user.

```
PostingRule {
  actionKey            'SELL_ON_CREDIT'
  label                'I sold something (they'll pay later)'
  appliesWhen          { businessType?, reportingBasis?, inventorySystem? }
  inputs               [customer, amount, revenueCategory, date, taxCode?]
  lines: [
    { role: 'ACCOUNTS_RECEIVABLE', side: 'DEBIT',  amount: 'total' },
    { account: 'input.revenueCategory', side: 'CREDIT', amount: 'subtotal' },
    { role: 'TAX_PAYABLE', side: 'CREDIT', amount: 'tax', when: 'tax > 0' }
  ]
  explanation          'You've earned this money, but it hasn't arrived yet...'
}
```

**Requirement TR-TXN-01.** The full catalogue from Document 1 §3 is implemented as rules. Each rule has a test asserting its exact debit and credit treatment against a hand-computed expectation.

**Requirement TR-TXN-02.** No rule references an account by code or name. Roles or user-selected accounts only.

**Requirement TR-TXN-03.** The plain-language confirmation (FR-32) is generated from the **posted entry**, not from the form input, so it cannot diverge from what was recorded.

**Requirement TR-TXN-04.** Actions producing more than one entry (the perpetual sale: revenue plus cost) post them in a single transaction, linked by `sourceType`/`sourceId`, and reverse together.

### 5.4 Inventory Engine

```
recordPurchase(businessId, productId, qty, unitCost, date, source) → Layer
recordSale(businessId, productId, qty, date, source) → {cogs, consumptions[]}
computePeriodicCogs(businessId, from, to) → CogsWorksheet
recordCount(businessId, countId) → {variance, adjustmentEntry}
getValuation(businessId, asOf) → ProductValuation[]
```

**Costing algorithms:**

| Method                  | Layer selection                                                       | Notes                     |
| ----------------------- | --------------------------------------------------------------------- | ------------------------- |
| FIFO                    | Oldest `acquiredAt` first                                             | Default                   |
| LIFO                    | Newest `acquiredAt` first                                             | IFRS warning at selection |
| Weighted average        | Single synthetic layer, recomputed on each purchase in perpetual mode | Moving average            |
| Specific identification | Layer chosen by serial number                                         | Serialized products only  |

**Requirement TR-INV-01.** Every consumption writes a `LayerConsumption` row. COGS is never a computed number without a traceable decomposition.

**Requirement TR-INV-02.** Layer selection runs inside the posting transaction under `SERIALIZABLE`, with the product's layers locked, so two concurrent sales cannot consume the same units.

**Requirement TR-INV-03.** `quantityRemaining` is a maintained column with a `CHECK` constraint keeping it within `[0, quantityIn]`. This is a second deliberate exception to A2 — layer state is not derivable in constant time from movements, and the check constraint makes drift impossible rather than merely detectable. A verification check independently re-derives it from `InventoryMovement` and `LayerConsumption`.

**Requirement TR-INV-04.** Periodic COGS returns a worksheet with every term — beginning inventory, purchases, purchase returns, purchase discounts, freight-in, goods available for sale, ending inventory, COGS — so FR-101's term-by-term display is a rendering of the engine's actual output, not a re-derivation in the UI.

### 5.5 Depreciation Engine

```
generateSchedule(asset) → DepreciationSchedule[]
postPeriod(businessId, periodEnd) → PostedEntry[]
recalculate(assetId, fromPeriod) → DepreciationSchedule[]
computeDisposal(assetId, proceeds, date) → DisposalPreview
```

| Method              | Per-period amount                                                                             |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Straight-line       | `(cost − salvage) / usefulLifeMonths`                                                         |
| Double declining    | `openingBookValue × (2 / usefulLifeMonths)`, final period trued up to land exactly on salvage |
| Units of production | `((cost − salvage) / totalExpectedUnits) × unitsThisPeriod`                                   |

**Requirement TR-DEP-03.** Disposal computes gain or loss as `proceeds − netBookValue` and builds the entry as: debit cash for proceeds, debit accumulated depreciation for its full balance, credit the asset at full cost, and credit gain or debit loss for the balancing amount. The direction is derived from what makes the entry balance — which is both correct and, per the source, the easiest way to think about it. The preview shows that reasoning.

### 5.6 Adjustment Engine

```
generatePrepaidSchedule(item) → AdjustmentSchedule[]
generateDeferredSchedule(item) → AdjustmentSchedule[]
generateLoanSchedule(loan) → LoanSchedule[]
proposeAdjustments(businessId, periodId) → ProposedAdjustment[]
postAdjustment(businessId, adjustmentId) → PostedEntry
```

**Requirement TR-ADJ-01.** `proposeAdjustments` returns every adjustment due for a period — prepaid releases, deferred recognition, accruals, depreciation, amortization, loan interest, inventory adjustment — each with its computed amount, the entry it would produce, and a one-sentence explanation of what would be wrong without it (FR-135). The close checklist renders this list; nothing posts without review.

**Requirement TR-ADJ-02.** Every entry produced by this engine carries `isAdjusting = true`.

### 5.7 Close Engine

```
startClose(businessId, periodId) → CloseRun
getChecklist(businessId, periodId) → ChecklistItem[]
postClosingEntries(businessId, periodId) → PostedEntry[]
lockPeriod(businessId, periodId, userId) → FiscalPeriod
reopenPeriod(businessId, periodId, userId, reason) → FiscalPeriod
```

Closing sequence, posted as one atomic set with `isClosing = true`. **Stated as explicit debits and credits — arrow notation is banned here**, because it reads as "closed into" in Document 1 and as "debit → credit" in engineering prose, and two of the four steps invert between those readings:

| Step                   | Debit                                | Credit                               |
| ---------------------- | ------------------------------------ | ------------------------------------ |
| 1. Close revenue       | Each revenue account, at its balance | Income Summary                       |
| 2. Close expenses      | Income Summary                       | Each expense account, at its balance |
| 3a. Result is a profit | Income Summary                       | Retained Earnings                    |
| 3b. Result is a loss   | Retained Earnings                    | Income Summary                       |
| 4. Close distributions | Retained Earnings                    | Each owner's Drawings account        |

This matches Document 1 §3.7 line for line, which is the authoritative statement.

**Requirement TR-CLO-01.** Post-close verification asserts: every temporary account is zero for the period; Income Summary is zero; the change in retained earnings equals net income less distributions, exactly (INV-09). Any failure blocks the lock and rolls back the closing entries.

**Note on Income Summary's account type.** It is typed `EQUITY` with `systemRole = INCOME_SUMMARY`, which places it outside the revenue/expense/drawings set that INV-15 sweeps. Its zero balance is therefore asserted **separately and explicitly** by this requirement, not incidentally by INV-15. A clearing account that quietly retains a balance is one of the few ways a close can look successful and be wrong.

**Requirement TR-CLO-02.** Reopening reverses the closing entries as a linked set, restores the period to `OPEN`, and records actor and reason in the audit trail.

### 5.8 Reporting Engine

Each report is a pure function of `(businessId, parameters)` over journal lines. No report reads a stored aggregate as authority (A2).

| Report                         | Derivation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trial Balance                  | Every account's balance as of the date, split into debit and credit columns by sign against normal balance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Balance Sheet                  | Asset, liability and equity balances as of the date, sectioned by `liquidityClass`, with contra accounts netted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Income Statement               | Revenue and expense movements over the range, sectioned by `expenseClass`, with COGS and gross profit as explicit subtotals                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Statement of Retained Earnings | Opening retained earnings, net income for the range, distributions, closing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Cash Flow (direct)             | Cash-affecting journal lines classified by the counter-account's `cashFlowClass`, grouped by receipt and payment category. **Compound entries** — a perpetual sale, a disposal with a gain, a receipt allocated across several invoices — have more than one non-cash counter-account, so "the counter-account" is undefined. The rule: the cash line's amount is apportioned across the entry's non-cash lines _pro rata by amount_, and each portion takes that line's account's `cashFlowClass`. Where an entry has a cash line and exactly one non-cash line the rule degenerates to the simple case. This must be specified in the engine, not left to the reader |
| Cash Flow (indirect)           | Net income, plus non-cash adjustments (depreciation, amortization, gains and losses), plus working-capital movements (AR, AP, inventory, prepaid, accrued, unearned)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Ratios                         | Computed from Balance Sheet and Income Statement outputs, never from raw ledger — so a ratio can never disagree with the statement it is supposed to summarize                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Aging                          | Open invoices or bills bucketed by days past due at the as-of date                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

**Requirement TR-RPT-01.** Both cash flow presentations must produce identical net change in cash. Asserted by test and by runtime verification.

**Requirement TR-RPT-02.** Ending cash on the Cash Flow Statement, cash on the Balance Sheet, and the sum of money-location balances must all be equal. Invariant INV-10.

**Requirement TR-RPT-03.** Cash-basis reporting is a **filter over accrual data**, not a separate ledger: revenue is included to the extent settled by a receipt within the period; expense to the extent settled by a payment. Every report states its basis (INV-18).

Four categories do not follow that rule and each needs an explicit treatment, because Document 6 §2.3 makes exact reproduction of historical cash-basis figures a rollback gate:

| Category                                                         | Cash-basis treatment                                                                                                                                                    |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Depreciation and amortization                                    | **Excluded entirely.** No cash ever moves.                                                                                                                              |
| Inventory purchases (perpetual)                                  | Expensed **when paid**, not when sold. COGS is an accrual-only concept; cash basis has no gross profit line and the report must say so rather than showing a wrong one. |
| Cash sales and cash expenses recorded without an invoice or bill | Included at their own date; they are already cash.                                                                                                                      |
| Owner contributions and draws, loan drawdowns and repayments     | Excluded from the Income Statement on both bases; they appear only on the Cash Flow Statement.                                                                          |

**Requirement TR-RPT-05.** Negative figures render in parentheses on every statement (Document 2 RS-11), and income tax expense occupies its own line before net income whether or not a tax module is enabled (RS-12).

**Requirement TR-RPT-04.** Every report figure carries a drill-through descriptor — the account set, date range and filters that produced it — so the client can request the underlying lines without re-deriving anything.

### 5.9 Verification Engine

Re-derives every invariant from Document 1 §4 using code deliberately not shared with production (A4).

| Check                                                | Invariant                                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Every entry balances                                 | INV-01                                                                                    |
| Assets = Liabilities + Equity                        | INV-02                                                                                    |
| System-wide debits = credits                         | INV-03 (**absent in N-FOS today** — `computeSystemWideTotals` exists and is never called) |
| Line shape valid                                     | INV-04                                                                                    |
| Minimum two lines                                    | INV-05                                                                                    |
| No mutated entries (audit cross-check)               | INV-06                                                                                    |
| Reversal linkage sound                               | INV-07                                                                                    |
| No orphan references                                 | —                                                                                         |
| Entry numbers valid and gap-free                     | —                                                                                         |
| Balances agree across two independent computations   | INV-08                                                                                    |
| Retained earnings roll-forward correct               | INV-09                                                                                    |
| Cash ties out across three sources                   | INV-10                                                                                    |
| Inventory value equals layer sum                     | INV-11                                                                                    |
| COGS equals posted COGS                              | INV-12                                                                                    |
| Asset book values correct; accumulated ≤ depreciable | INV-13                                                                                    |
| No postings in locked periods                        | INV-14                                                                                    |
| Temporary accounts zero after close                  | INV-15                                                                                    |
| No cross-tenant rows                                 | INV-16                                                                                    |
| Equity changes only through permitted paths          | INV-17                                                                                    |
| Report basis correctly applied                       | INV-18                                                                                    |

**Requirement TR-VER-01.** Runs nightly per business, on demand, and after every period close. Failures alert immediately and surface on the affected business's dashboard.

**Requirement TR-VER-02.** Every check must be provably able to fail. Each has a test that manufactures the corrupt state (under `session_replication_role = replica`) and asserts detection. N-FOS does this today and it is the right pattern.

**Requirement TR-VER-03.** The two-founder hard failure is removed. The equivalent new check is that active ownership percentages sum to 100.

---

## 6. Database integrity

### 6.1 Constraints

```sql
-- Line shape
CHECK (debit >= 0 AND credit >= 0)
CHECK ((debit = 0) <> (credit = 0))
-- Ownership
CHECK (ownership_percent > 0 AND ownership_percent <= 100)
-- Inventory
CHECK (quantity_remaining >= 0 AND quantity_remaining <= quantity_in)
-- Periods
CHECK (period_end >= period_start)
-- Assets
CHECK (salvage_value >= 0 AND salvage_value <= cost)
CHECK (useful_life_months > 0)
```

### 6.2 Triggers

| #    | Rule                                                                                                                         | Timing                         | Status vs. N-FOS                                                                                                                                                                                                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T-01 | Entry balances                                                                                                               | Deferred constraint, at COMMIT | Exists                                                                                                                                                                                                                                                                                                                         |
| T-02 | Entry has ≥ 2 lines                                                                                                          | Deferred constraint, at COMMIT | **New** — closes AUD-10, where a zero-line entry passes `0 = 0`                                                                                                                                                                                                                                                                |
| T-03 | Immutability of entries and lines                                                                                            | BEFORE UPDATE/DELETE           | Exists                                                                                                                                                                                                                                                                                                                         |
| T-04 | Audit event immutability                                                                                                     | BEFORE UPDATE/DELETE           | Exists                                                                                                                                                                                                                                                                                                                         |
| T-05 | Entry number assignment, gap-free per business                                                                               | BEFORE INSERT                  | Exists; scope to business                                                                                                                                                                                                                                                                                                      |
| T-06 | Invoice, bill, receipt, payment numbering                                                                                    | BEFORE INSERT                  | **Partly exists** — N-FOS has invoice and bill numbering triggers only; receipt and payment numbering are new                                                                                                                                                                                                                  |
| T-07 | **Fiscal period lock enforcement**                                                                                           | BEFORE INSERT on entries       | **New** — closes F-04                                                                                                                                                                                                                                                                                                          |
| T-08 | Tenant consistency: every line's `business_id` matches its entry's, and every referenced entity belongs to the same business | BEFORE INSERT on lines         | **New**                                                                                                                                                                                                                                                                                                                        |
| T-09 | Money location floor, **point-in-time**                                                                                      | Deferred constraint            | **Fixed** — N-FOS checks the current total with no date filter, so a backdated entry can drive a historical balance negative undetected (AUD-06)                                                                                                                                                                               |
| T-10 | Equity change rule: equity accounts touched only by permitted entry types                                                    | AFTER INSERT on lines          | Exists; generalize beyond the founder model                                                                                                                                                                                                                                                                                    |
| T-11 | Ownership percentages sum to 100                                                                                             | Deferred constraint on Owner   | **New**                                                                                                                                                                                                                                                                                                                        |
| T-12 | Audit sequence assignment, per business                                                                                      | BEFORE INSERT                  | **New as a trigger.** N-FOS computes the sequence in application code from the chain tip inside the write transaction — deliberately not a database sequence. Moving it into a trigger is a change, not a rescope; if the application-code approach is retained instead, this row is not a trigger at all and should be struck |

**Requirement TR-DB-01.** Every trigger raises with a distinct `ERRCODE`, and the application maps **by error code, never by message substring**. This closes Document 5 AUD-05, where mapping is by text matching against `error.message` and has never been verified against a live database — an unverified mapping means every integrity rejection may be degrading from a correct 422 to a 500. A test must assert the mapping for every trigger against a real PostgreSQL.

**Requirement TR-DB-02.** Triggers ship in versioned migrations with reviewed rollback SQL. **The staged-but-possibly-unapplied state of N-FOS's `triggers.sql` (AUD-02) must be resolved before any further work depends on trigger enforcement.** Verify against the live database; if unapplied, apply as a reviewed migration.

**Requirement TR-DB-03.** Deferred constraint triggers must be used wherever ordering within an entry could otherwise matter. T-09 in particular must be deferred, because N-FOS's non-deferred per-row money check makes intra-entry line ordering load-bearing (AUD-11).

### 6.3 Row-level security

```sql
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON journal_lines
  USING (business_id = current_setting('app.business_id')::uuid);
```

Applied to every business-scoped table.

**The Prisma caveat, stated plainly.** Prisma has no first-class RLS support. The pattern is: the application opens a transaction, issues `SET LOCAL app.business_id = $1` from the authenticated request context, and runs all queries inside it. This requires that **every** request path establishes tenant context before touching the database.

**Requirement TR-SEC-01.** A Fastify plugin sets tenant context at the start of every authenticated request. A repository-level guard throws if any query executes without it. Both layers are required — RLS is the authority (A5), the guard catches the case where a code path forgot to open a scoped transaction and would otherwise fail confusingly rather than safely.

**Requirement TR-SEC-02.** A test suite attempts cross-tenant access through every repository method and asserts zero rows returned. This is not optional and it is not a one-time exercise; it runs in CI.

**Requirement TR-SEC-03.** Migrations and administrative jobs run as a role with `BYPASSRLS`; the application role never has it.

---

## 7. API design

### 7.1 Conventions

- REST under `/api/v1`, resource-oriented, JSON.
- **Business scope in the path**: `/api/v1/businesses/{businessId}/...` for every business-scoped resource. Explicit beats implicit for a tenanted API.
- Zod schemas generate both runtime validation and the OpenAPI document.
- Money in and out as **decimal strings**, never JSON numbers.
- Cursor pagination on every list.
- Idempotency keys on every mutating endpoint that creates a financial record.
- Typed errors: `{ code, message, details, requestId }`.

### 7.2 Surface

| Group                                          | Endpoints                                                                                                                                                |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth                                           | signup, login, MFA, refresh, logout, password reset, email verification                                                                                  |
| Businesses                                     | CRUD, settings, members, invitations, owners                                                                                                             |
| Accounts                                       | full CRUD, hierarchy, roles, templates, archive                                                                                                          |
| Money accounts                                 | CRUD, balance, activity, transfer                                                                                                                        |
| Actions                                        | one endpoint per business action; `GET /actions` returns the catalogue with input schemas so the UI is data-driven                                       |
| Journal                                        | list, get, create (Accounting Mode), reverse, templates                                                                                                  |
| Ledger                                         | account ledger, T-account, trial balance                                                                                                                 |
| Customers / invoices / receipts / credit notes | full CRUD, allocation, statements, aging                                                                                                                 |
| Vendors / bills / payments / debit notes       | mirror                                                                                                                                                   |
| Products / inventory                           | CRUD, movements, layers, counts, valuation                                                                                                               |
| Assets                                         | CRUD, schedule, post depreciation, dispose                                                                                                               |
| Adjustments                                    | prepaid, deferred, accruals, loans, proposals                                                                                                            |
| Periods                                        | list, checklist, start close, post closing, lock, reopen                                                                                                 |
| Reports                                        | balance sheet, income statement, retained earnings, cash flow (direct/indirect), ratios, aging, valuation, asset schedule, verification, accountant pack |
| Import / export                                | batches, mapping, dry-run, commit, export                                                                                                                |
| Platform                                       | documents, tags, audit events, notifications, search                                                                                                     |

**Requirement TR-API-01.** Every report endpoint accepts `asOf` or `from`/`to`, plus `basis` (cash/accrual), and echoes all of them in the response.

**Requirement TR-API-02.** Every report response includes drill-through descriptors per figure (TR-RPT-04).

**Requirement TR-API-03.** The action catalogue is served by the API, so Simple Mode's forms are generated from server-defined input schemas. A new action becomes available without a client release.

---

## 8. Authentication and authorization

**Authentication.** Email and password with Argon2id; TOTP MFA, enforceable per business; JWT access tokens (15 min) held in memory client-side; opaque refresh tokens stored as SHA-256 hashes, rotated on use, with replay detection that revokes all sessions. All of this exists in N-FOS and is well built; only the identity model around it changes.

**Authorization.** Every request resolves `(userId, businessId) → role` from `BusinessMembership`, and every endpoint declares its required permission. Checks are server-side without exception; the client hides but never enforces.

| Permission                                              | OWNER | ADMIN | ACCOUNTANT | BOOKKEEPER | VIEWER |
| ------------------------------------------------------- | :---: | :---: | :--------: | :--------: | :----: |
| Record business actions                                 |   ✓   |   ✓   |     ✓      |     ✓      |        |
| Manage customers, vendors, products                     |   ✓   |   ✓   |     ✓      |     ✓      |        |
| Manage assets                                           |   ✓   |   ✓   |     ✓      |     ✓      |        |
| Post manual journal entries                             |   ✓   |   ✓   |     ✓      |            |        |
| Post adjusting entries                                  |   ✓   |   ✓   |     ✓      |            |        |
| Manage chart of accounts                                |   ✓   |   ✓   |     ✓      |            |        |
| Close and lock a period                                 |   ✓   |   ✓   |     ✓      |            |        |
| Reopen a locked period                                  |   ✓   |   ✓   |            |            |        |
| Change costing method                                   |   ✓   |   ✓   |            |            |        |
| Manage users and roles                                  |   ✓   |   ✓   |            |            |        |
| Business settings                                       |   ✓   |   ✓   |            |            |        |
| View records — invoices, bills, journal entries, ledger |   ✓   |   ✓   |     ✓      |     ✓      |   ✓    |
| View reports                                            |   ✓   |   ✓   |     ✓      |     ✓      |   ✓    |
| Delete business                                         |   ✓   |       |            |            |        |

**Requirement TR-AUTH-01.** N-FOS's `Founder` model is retired. It is simultaneously the identity, the auth principal, the equity holder and the actor FK on ~20 tables — the coupling that produced the two-founder assumption throughout the engine. Migration maps each founder to a `User` plus a `BusinessMembership(OWNER)` plus an `Owner` at 50%.

---

## 9. Background jobs

**N-FOS has no scheduler anywhere.** This is a hard blocker: depreciation posting, prepaid release, deferred recognition, loan interest accrual, scheduled verification, automated backup, and every reminder depend on it.

| Job                         | Cadence              | Purpose                                               |
| --------------------------- | -------------------- | ----------------------------------------------------- |
| Post scheduled depreciation | Daily                | Post due `DepreciationSchedule` rows                  |
| Post scheduled adjustments  | Daily                | Prepaid releases, deferred recognition, loan interest |
| Ledger verification         | Nightly per business | Run all invariants; alert on failure                  |
| Audit chain verification    | Nightly              | Walk and verify the hash chain                        |
| Encrypted backup            | Daily                | Backup with retention                                 |
| Overdue detection           | Daily                | AR/AP aging refresh, notifications                    |
| Recurring documents         | Daily                | Recurring invoices and bills                          |
| Close reminder              | Monthly              | Notify when a period is due to close                  |
| Report pre-computation      | On demand            | Long-running report materialization                   |

**Requirement TR-JOB-01.** Every job is idempotent and safe to re-run. A depreciation job that runs twice must post once.

**Requirement TR-JOB-02.** Jobs that post entries respect period locks (T-07) and fail loudly rather than skipping silently.

**Requirement TR-JOB-03.** Every job run is recorded with status, duration and outcome, and is visible to operators.

---

## 10. Events and realtime

The existing `InMemoryEventBus` interface is well designed — transport-agnostic, publish/subscribe with middleware, per-subscriber error isolation, published strictly post-commit inside a swallowed try/catch so a broken subscriber can never roll back committed money. **The interface stays; the transport is replaced** with Redis Streams so multiple API instances can serve.

**Requirement TR-EVT-01.** Events publish only after transaction commit. A rejected posting emits nothing.

**Requirement TR-EVT-02.** WebSocket payloads carry cache-invalidation signals only. Clients re-fetch over REST; no financial value is ever read from a socket payload. N-FOS enforces this explicitly and it is correct.

**Requirement TR-EVT-03.** Every event carries `businessId`; subscriptions are tenant-scoped.

---

## 11. File storage

S3-compatible object storage, keys prefixed `{businessId}/{yyyy}/{mm}/{uuid}{ext}`. Server-generated keys only — never a client-supplied filename in a path. Extension and MIME allowlist, size cap, checksum on upload, virus scanning, server-side encryption, signed time-limited download URLs.

**Requirement TR-FS-01.** Storage is tenant-partitioned. N-FOS uses one shared local directory with no partitioning and a single process-wide backup encryption key for all data.

---

## 12. Performance

| Operation                                      | Target (p95)                  |
| ---------------------------------------------- | ----------------------------- |
| Post a business action                         | < 300 ms                      |
| Load the dashboard                             | < 800 ms                      |
| Trial balance, 10k entries                     | < 1 s                         |
| Balance Sheet or Income Statement, 10k entries | < 1.5 s                       |
| Ledger page, 100k entries                      | < 500 ms                      |
| Report over 100k entries                       | < 5 s, or async with progress |

**Strategy, in order of preference:** correct indexes first (§4.5); then the covering index on journal lines; then per-period materialized balance snapshots at close, which are safe precisely because a closed period is immutable, and which remain a cache with a derivable authority under A2; then read replicas for reporting; then async generation with progress for anything still slow.

**Requirement TR-PERF-01.** No optimization may make a figure non-derivable. If a cache and the ledger disagree, the ledger wins and the cache is a bug — provable by the verification engine.

---

## 13. Testing strategy

### 13.1 Layers

| Layer            | Scope                                                                                   | Target                             |
| ---------------- | --------------------------------------------------------------------------------------- | ---------------------------------- |
| Unit             | Pure functions: costing, depreciation, ratios, allocation, rounding                     | 100% of financial calculation code |
| Contract         | Zod schemas, DTO mapping                                                                | Every contract                     |
| Repository       | Data access against a real PostgreSQL                                                   | Every repository                   |
| Trigger          | One dedicated file per trigger, with positive, negative, boundary and concurrency cases | Every trigger                      |
| Service          | Business rules with fake repositories                                                   | Every service                      |
| Atomicity        | Simulated mid-sequence failure per unit-of-work                                         | Every multi-write operation        |
| Integration      | Full API request through to database                                                    | Every endpoint                     |
| Invariant        | Verification engine driven to both pass and fail                                        | Every invariant                    |
| Scenario         | Multi-step narratives with hand-computed expected balances                              | Every business shape               |
| E2E              | Browser, full user journeys                                                             | Every critical path                |
| Tenant isolation | Cross-tenant access attempts                                                            | Every repository method            |

N-FOS's per-trigger test rule, its rollback test requirement and its seed verification requirement all carry forward unchanged. Its 1,004 existing tests are a genuine asset.

### 13.2 Accounting test scenarios

Each is a scripted narrative with hand-computed expected balances at every step, ending in a full verification pass.

| #    | Scenario                                                                                                                                                                                                                                                                     |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S-01 | Service business, full year: capital in, credit sales, collections, expenses, accruals, prepaid, close                                                                                                                                                                       |
| S-02 | Retail perpetual FIFO: purchases at changing costs, sales, returns, count with shrinkage, close                                                                                                                                                                              |
| S-03 | Retail perpetual LIFO: identical facts to S-02, asserting the _different_ COGS and ending inventory                                                                                                                                                                          |
| S-04 | Retail perpetual weighted average: identical facts, asserting the third set of figures                                                                                                                                                                                       |
| S-05 | Retail periodic: purchases, sales, period-end count, COGS worksheet term by term                                                                                                                                                                                             |
| S-06 | Fixed asset straight-line: purchase, monthly depreciation, disposal at a gain                                                                                                                                                                                                |
| S-07 | Fixed asset double declining: schedule with the final-period true-up, disposal at a loss                                                                                                                                                                                     |
| S-08 | Units of production: variable usage across periods                                                                                                                                                                                                                           |
| S-09 | Intangible: legal life 20 years, useful life 4, asserting the shorter governs                                                                                                                                                                                                |
| S-10 | Prepaid: quarterly rent paid in advance, released monthly                                                                                                                                                                                                                    |
| S-11 | Deferred revenue: annual retainer received, recognized monthly                                                                                                                                                                                                               |
| S-12 | Accruals: expense incurred and paid the following period, netting to zero                                                                                                                                                                                                    |
| S-13 | Loan: drawdown, monthly interest accrual, repayment, current/long-term split                                                                                                                                                                                                 |
| S-14 | Bad debt: invoice, partial payment, write-off                                                                                                                                                                                                                                |
| S-15 | Period close: adjustments, closing entries, lock, statement reproduction                                                                                                                                                                                                     |
| S-16 | Year-end: close, retained earnings roll-forward, new year opening                                                                                                                                                                                                            |
| S-17 | Cash vs. accrual: identical facts, both bases, differences itemized                                                                                                                                                                                                          |
| S-18 | Cash flow: direct and indirect, asserting identical net change                                                                                                                                                                                                               |
| S-19 | Correction: post, reverse with reason, verify balances restored and both entries visible                                                                                                                                                                                     |
| S-20 | Prior-period adjustment after a lock                                                                                                                                                                                                                                         |
| S-21 | Every ratio computed from S-02's final position, against hand-computed values                                                                                                                                                                                                |
| S-22 | Opening balance migration for a business with existing books                                                                                                                                                                                                                 |
| S-23 | Multi-owner: three owners at 50/30/20, contributions, draws, allocation                                                                                                                                                                                                      |
| S-24 | Concurrency: simultaneous sales of the last units of stock; simultaneous withdrawals against one money location                                                                                                                                                              |
| S-25 | Sales returns and credit notes: invoice, partial return with goods back into stock (perpetual), net sales and gross margin recomputed                                                                                                                                        |
| S-26 | Accrual migration: a fixture book of cash-basis invoices, bills, receipts and payments converted by the M3 backfill — asserting the three §14.3 validation gates, that no posted row was mutated, and that the cash-basis view reproduces every pre-migration figure exactly |

**S-24 matters specifically.** Document 5 records that the same-money-location concurrent double-withdrawal race — N-FOS's own Phase 1 acceptance criterion #3 — has never been directly tested. It must be, and the inventory equivalent must be too.

### 13.3 CI

Every push: lint, format, typecheck (**including tests** — N-FOS's Vitest does not type-check, and that gap once silently disabled `SERIALIZABLE` in the harness), migrate, **seed** (N-FOS's CI omits this while running database-gated suites, so those suites run against an empty database), unit, contract, service, repository, trigger, integration, invariant, scenario, tenant-isolation, E2E on critical paths, dependency audit, build.

Nightly: full scenario suite, stress tests, rollback verification, audit chain verification, backup restore drill. **All four of these exist as commands in N-FOS today and none is wired into CI.**

---

## 14. Migration from N-FOS

The order below is forced by dependency, not by preference.

### 14.1 M1 — Tenancy

Add `Business`, `User`, `BusinessMembership`, `Owner`. Add `business_id` to every table, backfilled with a single business row. Enable RLS with policies. Migrate the two founders to users, memberships and owners at 50% each. Replace `Founder` FKs with `User` FKs, preserving all historical attribution. Remove the two-founder assertion from the verification engine and replace it with the ownership-sums-to-100 check. Add tenant context middleware and the repository guard.

**Nothing else can start before this lands.**

### 14.2 M2 — Semantic account roles

Add `systemRole`, `liquidityClass`, `expenseClass`, `cashFlowClass`, `parentAccountId` to `Account`. Map every existing account to its role. Replace every hard-coded account code literal in services with role resolution. Add chart-of-accounts CRUD and templates. Retire the `OTHER` account type by reclassifying its accounts.

### 14.3 M3 — Accrual conversion

**The highest-risk migration in the plan.**

1. Add `journalEntryId` to `Invoice` and `Bill`.
2. Add posting rules: issuing an invoice debits AR and credits revenue; recording a bill credits AP and debits expense, inventory or asset.
3. Change the receipt rule: debit money location, credit AR. Change the payment rule: debit AP, credit money location.
4. Add `ReceiptAllocation` and `PaymentAllocation`; migrate existing one-to-one links.
5. **Backfill historical data — without mutating a single posted row.** For every existing invoice and bill, post a **new** entry dated to its issue date, debiting AR and crediting revenue (or crediting AP and debiting expense). For every existing receipt and payment entry, post a **reversal** and then a **replacement** entry that debits cash and credits AR (or debits AP and credits cash), both dated to the original's `entryDate`. Every entry produced carries `sourceType = 'ACCRUAL_MIGRATION'` and a shared batch identifier so the whole conversion is identifiable, auditable and reversible as a unit.

   **This is deliberately _not_ an in-place rewrite.** An earlier draft specified re-pointing the existing entries directly, which would have required disabling the immutability trigger — contradicting AC-063, INV-06, ER-04, FR-42, principle P6, GAC-04, and trigger T-03 all at once, immediately after Phase 0 had been spent establishing that those triggers are deployed. A migration is not exempt from the rule that makes the ledger trustworthy; if it were, the rule would not be worth having. Recorded as conflict C-12 in Document 1 §7.

   The cost of the compliant approach is a visible reversal-and-repost pair against every historical settlement. That is the correct outcome, not a regrettable one: it is an honest record that the basis of the books changed on a particular date, which is precisely what an accountant reviewing the conversion needs to see.

6. Add the cash-basis reporting filter so the previous behaviour remains available as a view.

**Validation gate.** After conversion: the trial balance must still balance; total revenue for every historical period must be unchanged under the cash-basis view; AR and AP balances must equal the independently computed due figures the existing application-side calculation produces. If any of those three fails, the migration rolls back.

### 14.4 M4 — Periods and close

Enforce period locking in a trigger. Build the close engine, checklist, closing entries and the Income Summary role. Backfill fiscal periods for all historical data as `LOCKED`.

### 14.5 M5 — Statements

Balance Sheet, Statement of Retained Earnings, and an Income Statement rebuilt on the new classification. Cross-statement tie-out verification.

### 14.6 M6 onward

Inventory, assets and depreciation, adjustment schedules, cash flow, ratios, tax module — each additive, each behind the foundation above.

---

## 15. Traceability

Every technical requirement traces upward:

```
Accounting concept (AC-nnn, Document 1)
  → Product requirement (FR-nn, Document 2)
    → Technical requirement (TR-xxx-nn, this document)
      → Database model (§4)
        → API endpoint (§7)
          → UI page (Document 2 §21)
            → Test (§13)
```

Document 4 carries this end to end for every significant concept. **A requirement without a test is not a requirement; it is an intention.**

---

## 16. Open technical decisions

Decisions that must be made before the phase that depends on them, recorded here so they are made deliberately rather than by default.

| #    | Decision                                                                                                                                                                                                                                           | Due before |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| D-01 | RLS via session variable versus repository-enforced scoping versus both. **Recommendation: both** — RLS as authority, guard as fail-fast.                                                                                                          | M1         |
| D-02 | ~~Does the accrual backfill rewrite history in place?~~ **Decided: no.** The backfill posts dated new entries and reversal-plus-replacement pairs, never mutating a posted row. Immutability is not suspendable for a migration. See §14.3 step 5. | _decided_  |
| D-03 | Weighted average in perpetual mode: moving average recomputed per purchase, or period average? **Recommendation: moving average**, since it is what perpetual means.                                                                               | Phase 2    |
| D-04 | Per-period materialized balance snapshots at close: build now or defer until measured need? **Recommendation: defer**, and measure.                                                                                                                | Phase 2    |
| D-05 | Multi-currency: functional currency per business only, or transaction currency with FX revaluation? **Recommendation: functional only for Phases 1–2**, decide at Phase 3.                                                                         | Phase 3    |
| D-06 | Report PDF rendering: headless Chromium versus a PDF library. **Recommendation: Chromium**, so print output and screen output share one template.                                                                                                  | MVP        |
| D-07 | Does Simple Mode ever expose an account picker, or only categories? **Recommendation: categories only**, with the underlying account visible on hover in the explanation layer.                                                                    | MVP        |

---

**End of Document 3.**

---

## Verification pass

This document was reviewed adversarially against the source book and against the other five documents before release. Corrections made are recorded in Document 1 §8 — they include three accounting errors that would have produced wrong books (the periodic COGS closing entry, the periodic COGS formula, and an inverted retained-earnings identity that would have caused a correct period close to be rejected), two source deviations now stated rather than silently followed, and four identifier-namespace collisions resolved. Anything a later reader finds that is still wrong should be added there, not fixed silently.
