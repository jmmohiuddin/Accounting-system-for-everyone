import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { LoanRepository } from '../loan-repository/types.js';
import type { LoanScheduleRepository } from '../loan-schedule-repository/types.js';

/** Everything a Loan write needs, all scoped to the SAME open database
 * transaction -- extends JournalWriteContext (not a separate, parallel
 * shape) so the exact same postWithinTransaction() call Journal Posting
 * Service already exposes for its own composed writes works unmodified
 * here too. Mirrors AssetWriteContext exactly. */
export interface LoanWriteContext extends JournalWriteContext {
  loanRepository: LoanRepository;
  loanScheduleRepository: LoanScheduleRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for the TWO composed atomic
 * writes a Loan needs:
 *
 *  - drawdown (FR-134): post the entry that put the money in the bank,
 *    create the Loan row referencing it, and write the entire
 *    LoanSchedule -- one transaction. A loan whose money arrived but
 *    whose schedule was never written would understate the current
 *    portion of liabilities at every reporting date afterwards (AC-154),
 *    and nothing would flag it, because the ledger itself would balance
 *    perfectly.
 *
 *  - interest accrual (AC-089): post the period's Interest Expense /
 *    Interest Payable entry and link the schedule row to it. These must
 *    commit together or TR-JOB-01's never-post-twice guarantee is only as
 *    good as the gap between two transactions.
 *
 * Deliberately its own file, NOT generalized with AssetUnitOfWork or any
 * other (founder decision 2026-07-23, still standing: "Keep repositories,
 * CRUD services and UnitOfWork separate").
 *
 * Repayment is NOT here, and that is the point: a repayment writes to the
 * ledger and to nothing else, so it goes through the ordinary
 * `journalPostingService.post()` path with its own transaction. There is
 * no second write to be atomic with.
 */
export interface LoanUnitOfWork {
  runSerializable<T>(fn: (ctx: LoanWriteContext) => Promise<T>): Promise<T>;
}
