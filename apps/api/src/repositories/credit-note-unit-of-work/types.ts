import type { CreditNoteRepository } from '../credit-note-repository/types.js';
import type { JournalWriteContext } from '../journal-unit-of-work/types.js';

/** Everything issuing a credit note needs, all scoped to the SAME open
 * database transaction. */
export interface CreditNoteWriteContext extends JournalWriteContext {
  creditNoteRepository: CreditNoteRepository;
}

/**
 * Bad debt write-offs and sales credits (FR-74, FR-77, AC-105a, AC-109).
 *
 * `CreditNote.journalEntryId` is mandatory and unique -- a credit note
 * ALWAYS posts (debit Bad Debt Expense / Sales Returns / Sales Discounts,
 * credit Accounts Receivable), exactly the discipline Receipt already
 * carries -- so the row and its entry commit together or not at all. A
 * write-off row with no entry would silently reduce what a customer owes
 * without ever reducing the receivable in the ledger, which is the precise
 * failure the accrual conversion exists to end.
 */
export interface CreditNoteUnitOfWork {
  runSerializable<T>(fn: (ctx: CreditNoteWriteContext) => Promise<T>): Promise<T>;
}
