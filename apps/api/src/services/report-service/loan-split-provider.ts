import { Prisma } from '@prisma/client';
import { loanService } from '../loan-service/loan.service.js';
import type { LoanService } from '../loan-service/types.js';
import type { LoanCurrentLongTermSplit, LoanSplitProvider } from './types.js';

/**
 * Bridges the Loan Register to the Balance Sheet (FR-151, AC-154).
 *
 * The Balance Sheet must present the next twelve months of a term loan's
 * principal as a CURRENT liability and the remainder as long-term. It cannot
 * derive that itself: `NOTES_PAYABLE` is one GL account shared by every
 * loan, so per-loan outstanding principal is not recoverable from postings.
 * The register's repayment schedule is the only place the split exists.
 *
 * ── The division of authority, which is the point ───────────────────────
 *
 * This provider returns **only the split**. The report takes the loan TOTAL
 * from the ledger and derives long-term by subtraction
 * (`longTerm = ledgerTotal − currentPortion`). That is deliberate and it is
 * what keeps the statement honest: if the register and the ledger ever
 * disagree, the Balance Sheet still shows what the ledger holds, and the
 * disagreement shows up as a strange-looking split rather than as a total
 * that no account backs. A register bug can misclassify; it can never
 * invent money.
 *
 * ── Returning null rather than zero ─────────────────────────────────────
 *
 * If the register cannot answer, this returns `null`, and the report says so
 * on the statement. It must never return a zero current portion, because a
 * zero is indistinguishable from "this loan has nothing due within twelve
 * months" — and reporting that when it is unknown understates current
 * liabilities and overstates the current ratio, which is precisely the
 * misstatement FR-151 exists to prevent.
 */
export class LoanRegisterSplitProvider implements LoanSplitProvider {
  constructor(private readonly loans: LoanService = loanService) {}

  async getLoanSplit(asOf: Date): Promise<LoanCurrentLongTermSplit | null> {
    let openLoans;
    try {
      openLoans = await this.loans.listLoans();
    } catch {
      // The register is unreachable. `null` makes the report say the split
      // is unknown; swallowing this into a zero would make it lie quietly.
      return null;
    }

    // No loans is a KNOWN split of nothing, not an unknown one — answer it
    // rather than making the statement carry an "unavailable" note about
    // loans the business does not have.
    if (openLoans.length === 0) {
      return { currentPortion: new Prisma.Decimal(0), longTermPortion: new Prisma.Decimal(0) };
    }

    let current = new Prisma.Decimal(0);
    let longTerm = new Prisma.Decimal(0);

    for (const loan of openLoans) {
      const split = await this.loans.getCurrentLongTermSplit(loan.id, asOf);
      current = current.plus(split.currentPortion);
      longTerm = longTerm.plus(split.longTermPortion);
    }

    return { currentPortion: current, longTermPortion: longTerm };
  }
}

export const loanRegisterSplitProvider = new LoanRegisterSplitProvider();
