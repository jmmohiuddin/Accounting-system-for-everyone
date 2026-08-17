import type { BillRepository } from '../bill-repository/types.js';
import type { JournalWriteContext } from '../journal-unit-of-work/types.js';

/** Everything RECORDING a bill needs, all scoped to the SAME open database
 * transaction. Mirrors InvoiceWriteContext exactly. */
export interface BillWriteContext extends JournalWriteContext {
  billRepository: BillRepository;
}

/**
 * The accrual conversion's payables half (AC-086, AC-110) -- the exact
 * mirror of InvoiceUnitOfWork.
 *
 * Before it, a bill was a subledger record that never touched the ledger:
 * the expense was recognized when CASH left, and `2100 Accounts Payable`
 * carried a permanently zero balance. Recording a bill now posts -- debit
 * the expense category, credit Accounts Payable -- and the bill row records
 * the entry that did it. A bill must never exist without its recording
 * entry, nor the entry without its bill.
 */
export interface BillUnitOfWork {
  runSerializable<T>(fn: (ctx: BillWriteContext) => Promise<T>): Promise<T>;
}
