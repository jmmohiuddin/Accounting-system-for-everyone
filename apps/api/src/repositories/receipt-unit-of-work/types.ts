import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { ReceiptAllocationRepository } from '../receipt-allocation-repository/types.js';
import type { ReceiptRepository } from '../receipt-repository/types.js';

/** Everything a Receipt recording needs, all scoped to the SAME open
 * database transaction -- extends JournalWriteContext (not a separate,
 * parallel shape) so the exact same postWithinTransaction() call Journal
 * Posting Service already exposes for its own composed writes (reverse's
 * original + linked allocation reversal) works unmodified here too. */
export interface ReceiptWriteContext extends JournalWriteContext {
  receiptRepository: ReceiptRepository;
  /** Added with the accrual conversion (FR-73). A receipt that settles
   * SEVERAL invoices writes one allocation row per invoice, and those rows
   * are the ONLY record of how the entry's single "credit Accounts
   * Receivable" line was apportioned -- so they belong in the same
   * transaction as the receipt and the entry, never a follow-up write that
   * could leave a posted receipt with no record of what it paid. */
  receiptAllocationRepository: ReceiptAllocationRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for exactly one composed
 * atomic write: "post the journal entry a receipt represents, and create
 * that receipt row referencing it" (founder decision 2026-07-23 -- "one
 * action must create the receipt, post the journal, link
 * journal_entry_id... do not split these into separate workflows").
 *
 * Deliberately NOT an extension of JournalUnitOfWork itself, and
 * deliberately not folded into it -- JournalUnitOfWork's own file
 * documents that it exists "for Journal Posting Service['s] two [callers]"
 * (post/reverse) and nothing else; broadening its scope to know about
 * Receipts would make a shared, heavily-tested piece of core ledger
 * infrastructure aware of a Phase 2 business module. Same "new, narrowly
 * scoped unit of work per genuinely new atomic-write shape" precedent as
 * the original extraction itself (Phase 1B) -- not a new pattern being
 * invented, the SAME one applied once more.
 */
export interface ReceiptUnitOfWork {
  runSerializable<T>(fn: (ctx: ReceiptWriteContext) => Promise<T>): Promise<T>;
}
