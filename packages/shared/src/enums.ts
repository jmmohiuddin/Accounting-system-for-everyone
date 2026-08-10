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

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE' | 'OTHER';

export type EquitySubtype = 'CAPITAL' | 'PROFIT_SHARE';

export type MoneyAccountType = 'BANK' | 'WALLET' | 'CASH';

export type JournalEntryType =
  | 'REVENUE'
  | 'EXPENSE'
  | 'CAPITAL_CONTRIBUTION'
  | 'CAPITAL_RETURN'
  | 'PROFIT_ALLOCATION'
  | 'LOSS_ALLOCATION'
  | 'PROFIT_WITHDRAWAL'
  | 'FORMAL_EQUITY_ADJUSTMENT'
  | 'TRANSFER'
  | 'ASSET_CONVERSION'
  | 'ASSET_DISPOSAL'
  | 'FOUNDER_LOAN'
  | 'FOUNDER_LOAN_REPAYMENT'
  | 'OPENING_BALANCE'
  | 'REVERSAL';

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

export type AssetCategory = 'EQUIPMENT' | 'FURNITURE' | 'ELECTRONICS' | 'VEHICLE' | 'OTHER';

export type AssetStatus = 'IN_USE' | 'IDLE' | 'SOLD' | 'DISPOSED';

export type RecurringCycle = 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export type DealStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

/** Budget (Architecture §16, founder decision 2026-08-10). Fixed 90%/100%
 * thresholds, not a configurable Policy -- a nudge, never a block (EX-07). */
export type BudgetStatus = 'OK' | 'WARNING' | 'EXCEEDED';
