import type { MoneyAccountType, Prisma } from '@prisma/client';

export interface MoneyAccountBalance {
  moneyAccountId: string;
  name: string;
  type: MoneyAccountType;
  balance: Prisma.Decimal;
}

export interface FounderEquityBalance {
  founderId: string;
  founderName: string;
  capitalBalance: Prisma.Decimal;
  profitShareBalance: Prisma.Decimal;
  /** Capital + Profit Share (Architecture §6.2, "What I Actually Own").
   * No Loan Balance component yet — Founder Loan is modeled purely through
   * journal entries in Phase 1A (no dedicated loan-balance table exists),
   * so this will extend to net out an outstanding loan once that flow is
   * exercised, not before. */
  totalEquity: Prisma.Decimal;
}

export interface TrialBalanceTotals {
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  balanced: boolean;
}

/**
 * Single production source for every balance in the system (Architecture
 * §31: no stored balance column anywhere). Every service, API route, and
 * UI screen reads balances only through this — never re-derives one
 * independently.
 */
export interface BalanceEngine {
  getMoneyAccountBalance(moneyAccountId: string): Promise<Prisma.Decimal>;
  /** Same computation as `getMoneyAccountBalance`, restricted to journal
   * entries dated on or before `asOfDate` — the "book balance as of
   * period end" the Bank Reconciliation Engine (Architecture §12) checks
   * a statement's closing balance against. Never a second balance
   * implementation: both methods bottom out in the same
   * `aggregateDebitCredit` primitive, just with a different date filter. */
  getMoneyAccountBalanceAsOf(moneyAccountId: string, asOfDate: Date): Promise<Prisma.Decimal>;
  getAllMoneyAccountBalances(): Promise<MoneyAccountBalance[]>;
  getTotalLiquidBalance(): Promise<Prisma.Decimal>;
  getAccountBalance(accountId: string): Promise<Prisma.Decimal>;
  /** Same sign convention as `getAccountBalance` (positive when the account
   * sits in its own normal-balance direction), but scoped to only the
   * journal lines whose entry date falls within `[startDate, endDate]`
   * (inclusive both ends) instead of since-inception. Built for the
   * Profit & Loss Report (Architecture §26), which needs a period's
   * Revenue/Expense movement, not a running balance — no other caller
   * needs this yet, so it isn't retrofitted onto every account query. */
  getAccountMovementForPeriod(
    accountId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<Prisma.Decimal>;
  getFounderEquity(founderId: string): Promise<FounderEquityBalance>;
  getAllFounderEquity(): Promise<FounderEquityBalance[]>;
  getTrialBalanceTotals(): Promise<TrialBalanceTotals>;
}
