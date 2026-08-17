/**
 * Plain string-literal mirrors of the Prisma-generated enums that cross
 * the API boundary in a DTO. Deliberately NOT `import type { X } from
 * '@prisma/client'` here: `@prisma/client` is a backend-only, generated,
 * database-tied package — pulling it into a browser bundle (apps/web)
 * would be the wrong dependency direction and unnecessary weight. Each
 * union below is hand-kept identical to its `schema.prisma` source; a
 * Prisma enum value is structurally a string literal from this exact set,
 * so a real Prisma-typed value is always assignable to these types with
 * zero runtime conversion. If a migration ever adds/removes/renames an
 * enum member, this file's typecheck failure in apps/api is what to fix
 * first (see `api-contracts/` — every enum-typed DTO field imports from
 * here) — see NIMIKH-FOS-ARCHITECTURE.md §2.4 / §7 for what each value means.
 */

/** Five, and there is no sixth. A previous `'OTHER'` member held gains,
 * other income and the P&L clearing account; it was removed by migration
 * 20260817110000 (TRD §4.3) because it also decided whether the period
 * close swept an account, and the Income Statement and the close answered
 * that question differently. Gains and other income are `'REVENUE'`; the
 * clearing account is `'EQUITY'`. */
export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export type EquitySubtype = 'CAPITAL' | 'PROFIT_SHARE';

/** Balance Sheet section (AC-150/AC-151). */
export type LiquidityClass = 'CURRENT' | 'NON_CURRENT';

/** Income Statement section (AC-159/AC-161). Named for the statement rather
 * than for expenses, because it classifies revenue accounts too. */
export type IncomeStatementClass = 'OPERATING' | 'NON_OPERATING';

/** Cash Flow Statement section (AC-167d–f). */
export type CashFlowClass = 'OPERATING' | 'INVESTING' | 'FINANCING';

/** Semantic account role (AC-039). The engine addresses accounts by ROLE,
 * never by code, which is what lets a business renumber its whole chart. */
export type AccountRole =
  | 'CASH'
  | 'BANK'
  | 'MOBILE_WALLET'
  | 'ACCOUNTS_RECEIVABLE'
  | 'INVENTORY'
  | 'PREPAID_EXPENSE'
  | 'ACCRUED_REVENUE'
  | 'FIXED_ASSET'
  | 'ACCUMULATED_DEPRECIATION'
  | 'INTANGIBLE_ASSET'
  | 'ACCUMULATED_AMORTIZATION'
  | 'TAX_RECEIVABLE'
  | 'ACCOUNTS_PAYABLE'
  | 'ACCRUED_LIABILITY'
  | 'UNEARNED_REVENUE'
  | 'NOTES_PAYABLE'
  | 'INTEREST_PAYABLE'
  | 'TAX_PAYABLE'
  | 'OWNER_CAPITAL'
  | 'OWNER_DRAWINGS'
  | 'RETAINED_EARNINGS'
  | 'INCOME_SUMMARY'
  | 'OPENING_BALANCE_SUSPENSE'
  | 'SALES_REVENUE'
  | 'SALES_RETURNS'
  | 'SALES_DISCOUNTS'
  | 'OTHER_INCOME'
  | 'INTEREST_INCOME'
  | 'GAIN_ON_DISPOSAL'
  | 'COST_OF_GOODS_SOLD'
  | 'PURCHASES'
  | 'PURCHASE_RETURNS'
  | 'PURCHASE_DISCOUNTS'
  | 'FREIGHT_IN'
  | 'INVENTORY_SHRINKAGE'
  | 'DEPRECIATION_EXPENSE'
  | 'AMORTIZATION_EXPENSE'
  | 'BAD_DEBT_EXPENSE'
  | 'INTEREST_EXPENSE'
  | 'LOSS_ON_DISPOSAL'
  | 'OFFICE_EXPENSE'
  | 'DUE_FROM_OWNERS';

export type MoneyAccountType = 'BANK' | 'WALLET' | 'CASH';

export type JournalEntryType =
  | 'REVENUE'
  | 'EXPENSE'
  | 'CAPITAL_CONTRIBUTION'
  | 'CAPITAL_RETURN'
  | 'PROFIT_WITHDRAWAL'
  | 'FORMAL_EQUITY_ADJUSTMENT'
  | 'TRANSFER'
  | 'ASSET_CONVERSION'
  | 'ASSET_DISPOSAL'
  | 'FOUNDER_LOAN'
  | 'FOUNDER_LOAN_REPAYMENT'
  | 'OPENING_BALANCE'
  | 'REVERSAL'
  /** The hand-written multi-line entry (FR-40) — the one posting path whose
   * lines the caller chooses rather than a fixed shape the engine controls. */
  | 'MANUAL_JOURNAL';

export type ReconciliationStatus = 'IN_PROGRESS' | 'COMPLETED';

export type ReconciliationMatchType =
  | 'MATCHED'
  | 'AMBIGUOUS'
  | 'WRONG_AMOUNT'
  | 'WRONG_DATE'
  | 'DUPLICATE_CANDIDATE'
  | 'STATEMENT_ANOMALY'
  | 'UNKNOWN'
  | 'OUTSTANDING';

export type ReconciliationResolution =
  | 'PENDING'
  | 'CONFIRMED'
  | 'CORRECTED'
  | 'REVERSED'
  | 'KEPT'
  | 'CLASSIFIED'
  | 'CARRIED_FORWARD'
  | 'INVESTIGATED'
  | 'IGNORED';

/** `AssetCategory` WAS an enum here, with five tangible members. It is now
 * a TABLE — FR-112 requires editable per-category default useful lives and
 * an enum member cannot carry one — so what replaced it is the
 * `AssetCategoryDto` interface in `dto/asset-register.ts`. */

/** Tangible assets depreciate; intangibles amortize (FR-120). The two
 * differ in which three accounts they post through and in almost nothing
 * else, which is why this is a discriminator on one type rather than two
 * parallel ones. */
export type AssetClass = 'TANGIBLE' | 'INTANGIBLE';

/** TRD §5.5 — exactly three methods, plus NONE, which is not "unset" but
 * the deliberate statement that this asset does not depreciate. */
export type DepreciationMethod =
  'STRAIGHT_LINE' | 'DOUBLE_DECLINING' | 'UNITS_OF_PRODUCTION' | 'NONE';

/** TR-DEP-02 / FR-121: which of an intangible's two lives set the
 * amortization term. `EQUAL` is its own value because when the two match,
 * naming one of them would state a fact the system does not have. */
export type GoverningLife = 'USEFUL' | 'LEGAL' | 'EQUAL';

/** WAS `IN_USE | IDLE | SOLD | DISPOSED`, which conflated an OPERATIONAL
 * fact with an ACCOUNTING one and so had no way to say "fully depreciated
 * but still on the shelf". This is the accounting lifecycle; the
 * operational half moved to `AssetDto.inUse`. */
export type AssetStatus = 'ACTIVE' | 'FULLY_DEPRECIATED' | 'DISPOSED';

/** The posting state of one schedule row — depreciation, amortization,
 * prepaid release, loan interest. Mirrors Prisma's `AdjustmentStatus`. */
export type SchedulePostingStatus = 'SCHEDULED' | 'POSTED' | 'SKIPPED';

export type RecurringCycle = 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export type DealStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

/** Budget (Architecture §16, founder decision 2026-08-10). Fixed 90%/100%
 * thresholds, not a configurable Policy -- a nudge, never a block (EX-07). */
export type BudgetStatus = 'OK' | 'WARNING' | 'EXCEEDED';
