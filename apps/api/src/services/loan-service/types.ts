import type { Loan, LoanSchedule } from '@prisma/client';
import type { CurrentLongTermSplit } from './schedule.js';

export type { CurrentLongTermSplit };

export interface CreateLoanInput {
  lenderName: string;
  principal: string;
  /** Annual nominal rate as a decimal fraction (0.12 = 12% p.a.), as a
   * decimal STRING -- never a JavaScript number. A rate multiplies money,
   * so it inherits money's rules (Architecture §31). */
  interestRate: string;
  /** The day the money arrived. Period 1 falls due one month later. */
  startDate: Date;
  termMonths: number;
  /** Which Money Location the drawdown landed in -- not stored on the Loan
   * row itself; it already lives on the drawdown entry's own line, like
   * every other domain row in this codebase that never duplicates a fact
   * journal_lines already carries. */
  moneyAccountId: string;
  createdByFounderId: string;
}

/** A loan and its full plan -- the only shape `createLoan` and `getLoan`
 * return, because a loan without its schedule is not a state this system
 * ever has. */
export interface LoanWithSchedule {
  loan: Loan;
  schedule: LoanSchedule[];
}

export interface LoanListFilter {
  includeArchived?: boolean;
}

export interface AccrueInterestResult {
  /** The one schedule row this call acted on: POSTED when its interest was
   * accrued, SKIPPED when the period's interest works out to exactly 0.00
   * and there is no entry to post. `null` means every period up to
   * `periodEnd` had already been settled -- the idempotent no-op
   * (TR-JOB-01), never an error. */
  accrued: LoanSchedule | null;
  /** Periods still awaiting accrual at or before `periodEnd` once this
   * call is done. A job runs until this reaches zero; it is the field to
   * loop on, not `accrued`, because a SKIPPED period makes progress
   * without posting anything. */
  remaining: number;
}

export interface RecordRepaymentInput {
  loanId: string;
  /** Principal repaid -- '0.00' for an interest-only payment. */
  principalAmount: string;
  /** Accrued interest paid -- '0.00' for a principal-only payment. */
  interestAmount: string;
  moneyAccountId: string;
  /** Defaults to today. */
  entryDate?: Date;
  note?: string;
  createdByFounderId: string;
}

/**
 * Loan register (FR-134, module M14, Roadmap Phase 4.10).
 *
 * Pulled forward from Phase 10 for one reason, and it is the reason the
 * whole module exists: a term loan's next twelve months of principal is a
 * CURRENT liability and the remainder is LONG-TERM (AC-154, FR-151), and
 * the Balance Sheet in Phase 5 cannot present a loan correctly without
 * `getCurrentLongTermSplit`.
 *
 * The four posting rules it owns (Document 1 §3.1/§3.2, exact):
 *
 *   I took out a loan (drawdown)   Dr Money location    Cr Notes Payable
 *   Interest accrued this period   Dr Interest Expense  Cr Interest Payable
 *   I repaid loan principal        Dr Notes Payable     Cr Money location
 *   I paid accrued interest        Dr Interest Payable  Cr Money location
 *
 * Note what is NOT in that table: repaying principal touches no expense
 * account and no equity account. Assets and liabilities both fall by the
 * same amount and equity does not move at all (Document 1 §3.2, INV-17) --
 * the interest is the cost of the loan, the principal repayment is not.
 */
export interface LoanService {
  /** Atomic: posts the drawdown entry, creates the Loan row referencing
   * it, and writes the entire repayment schedule -- one transaction. */
  createLoan(input: CreateLoanInput): Promise<LoanWithSchedule>;
  listLoans(filter?: LoanListFilter): Promise<Loan[]>;
  /** Throws NotFoundError when no such Loan exists. */
  getLoan(id: string): Promise<LoanWithSchedule>;
  archiveLoan(id: string): Promise<void>;
  /**
   * Posts ONE period's straight-line interest accrual (F-45, AC-089) --
   * the earliest period due at or before `periodEnd` that has not accrued
   * yet, as an adjusting entry (TR-ADJ-02).
   *
   * Idempotent by construction (TR-JOB-01): a schedule row that already
   * carries a `journalEntryId` can never post again, so a job that runs
   * twice, or retries after a timeout it never saw the result of, cannot
   * double-charge interest.
   */
  accrueInterest(loanId: string, periodEnd: Date): Promise<AccrueInterestResult>;
  /**
   * F-42 / AC-154 -- the function the Balance Sheet calls. Reads the
   * schedule, never the ledger: the split is a statement about what the
   * CONTRACT requires in the next twelve months, which no amount of
   * posting history can answer (Notes Payable is one account shared by
   * every loan).
   */
  getCurrentLongTermSplit(loanId: string, asOfDate: Date): Promise<CurrentLongTermSplit>;
  /** Posts a repayment, splitting principal from interest across the two
   * separate posting rules that make it up. */
  recordRepayment(
    input: RecordRepaymentInput,
  ): Promise<{ entryId: string; referenceNumber: string }>;
}
