import type { AccountType, JournalEntryType, Prisma } from '@prisma/client';

export interface TrialBalanceLine {
  accountCode: string;
  accountName: string;
  type: AccountType;
  /** Exactly one of these is non-zero, per the account's normal balance
   * side — never both, matching standard trial-balance presentation. */
  debitBalance: Prisma.Decimal;
  creditBalance: Prisma.Decimal;
}

export interface TrialBalanceReport {
  asOf: Date;
  lines: TrialBalanceLine[];
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  balanced: boolean;
}

export interface FounderEquityStatementLine {
  date: Date;
  referenceNumber: string;
  entryType: JournalEntryType;
  /** Signed — this line's own contribution to the running balance. */
  amount: Prisma.Decimal;
  runningBalance: Prisma.Decimal;
}

export interface FounderEquityStatement {
  founderId: string;
  founderName: string;
  capitalEntries: FounderEquityStatementLine[];
  profitShareEntries: FounderEquityStatementLine[];
  closingCapital: Prisma.Decimal;
  closingProfitShare: Prisma.Decimal;
}

export interface ProfitAndLossLine {
  accountCode: string;
  accountName: string;
  /** Signed, in the account's own normal-balance direction for this
   * period — positive in the ordinary case, negative only if the account
   * sat in an abnormal position for this specific period (e.g. a
   * reversal outweighing new activity). Never pre-absoluted, so a
   * negative line is an honest number, not a hidden one. */
  amount: Prisma.Decimal;
}

/**
 * Architecture §26 / founder decisions (2026-07-27):
 * - Computed directly from REVENUE/EXPENSE/OTHER account movements for
 *   the period — never from Profit Share balances, `3900 P&L Summary
 *   (Clearing)`, or the (currently unwired) Profit/Loss Allocation
 *   sweep. `3900` is unconditionally excluded from every section.
 * - OTHER-type accounts (e.g. `7100 Gain on Asset Disposal`, `7300
 *   Interest Income`) are their own two sections below Operating Profit,
 *   never folded into Revenue/Expense. An OTHER account is bucketed into
 *   Other Income or Other Expense by its OWN sign for THIS period (same
 *   "abnormal but valid position" convention `getTrialBalance` already
 *   uses) — there is no hardcoded income-vs-expense account list, so a
 *   future OTHER account is classified correctly with zero code changes.
 */
export interface ProfitAndLossReport {
  startDate: Date;
  endDate: Date;
  revenueLines: ProfitAndLossLine[];
  totalRevenue: Prisma.Decimal;
  expenseLines: ProfitAndLossLine[];
  totalExpense: Prisma.Decimal;
  operatingProfit: Prisma.Decimal;
  otherIncomeLines: ProfitAndLossLine[];
  totalOtherIncome: Prisma.Decimal;
  otherExpenseLines: ProfitAndLossLine[];
  totalOtherExpense: Prisma.Decimal;
  /** Operating Profit + Other Income − Other Expense. */
  netProfit: Prisma.Decimal;
}

/**
 * Tax/VAT Tracking (Architecture M14, founder decision 2026-08-10): V1
 * minimal scope is this one read-only report — no tax-provision tracker,
 * no VAT remittance workflow, no multi-rate engine. `vatCollected` is the
 * `2300 VAT Payable` account's period movement (same
 * `getAccountMovementForPeriod` primitive the P&L Report already uses);
 * `vatPayableBalance` is that account's current since-inception balance
 * (same `getAccountBalance` primitive the Trial Balance already uses).
 * Both are the account's own normal (credit) direction — positive is the
 * ordinary case.
 */
export interface VatSummaryReport {
  startDate: Date;
  endDate: Date;
  vatCollected: Prisma.Decimal;
  vatPayableBalance: Prisma.Decimal;
}

/**
 * Built entirely on Balance Engine's live totals plus Journal Query
 * Service's line-level history — never a second, independently-maintained
 * report figure (Architecture §31: reports are always live derivations,
 * never their own source of truth).
 *
 * Scope note: `getTrialBalance` reports current balances only (no
 * point-in-time `asOf` slicing yet — that needs Balance Engine to grow a
 * dated variant first, deferred rather than duplicated here).
 * `getFounderEquityStatement` covers full since-inception history (no
 * partial-period opening/closing yet, same reasoning) — both are honest,
 * real reductions in scope for Phase 1A, not silent approximations.
 */
export interface ReportService {
  getTrialBalance(): Promise<TrialBalanceReport>;
  getFounderEquityStatement(founderId: string): Promise<FounderEquityStatement>;
  getProfitAndLoss(startDate: Date, endDate: Date): Promise<ProfitAndLossReport>;
  getVatSummary(startDate: Date, endDate: Date): Promise<VatSummaryReport>;
}
