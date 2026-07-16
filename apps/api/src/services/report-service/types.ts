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
}
