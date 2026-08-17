import type { InvoiceRepository } from '../invoice-repository/types.js';
import type { JournalWriteContext } from '../journal-unit-of-work/types.js';

/** Everything ISSUING an invoice needs, all scoped to the SAME open
 * database transaction -- extends JournalWriteContext for the same reason
 * ReceiptWriteContext does, so JournalPostingService.postWithinTransaction
 * works here unmodified. */
export interface InvoiceWriteContext extends JournalWriteContext {
  invoiceRepository: InvoiceRepository;
}

/**
 * The accrual conversion's receivables half (C-05, AC-085, AC-104).
 *
 * Before it, an invoice was a subledger record that never touched the
 * ledger: revenue was recognized when CASH arrived, and `1200 Accounts
 * Receivable` carried a permanently zero balance. Issuing an invoice now
 * posts -- debit Accounts Receivable, credit revenue per line, credit
 * TAX_PAYABLE for the VAT portion -- and the invoice row records the entry
 * that did it.
 *
 * Which makes this exactly the same atomic-write shape Receipt already
 * had, and it needs the same guarantee: an invoice must never exist
 * without its issuing entry, and an issuing entry must never exist without
 * its invoice. One `runSerializable`, both writes, one commit.
 *
 * Its own file rather than a widening of ReceiptUnitOfWork, following the
 * standing precedent recorded there and in PaymentUnitOfWork: a new,
 * narrowly scoped unit of work per genuinely new atomic-write shape. Not a
 * new pattern -- the same one applied once more.
 */
export interface InvoiceUnitOfWork {
  runSerializable<T>(fn: (ctx: InvoiceWriteContext) => Promise<T>): Promise<T>;
}
