import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { PaymentAllocationRepository } from '../payment-allocation-repository/types.js';
import type { PaymentRepository } from '../payment-repository/types.js';

/** Everything a Payment recording needs, all scoped to the SAME open
 * database transaction -- extends JournalWriteContext (not a separate,
 * parallel shape) so the exact same postWithinTransaction() call Journal
 * Posting Service already exposes for its own composed writes works
 * unmodified here too. Mirrors ReceiptWriteContext exactly. */
export interface PaymentWriteContext extends JournalWriteContext {
  paymentRepository: PaymentRepository;
  /** Added with the accrual conversion (FR-82) -- the payables twin of
   * ReceiptWriteContext.receiptAllocationRepository, and for the identical
   * reason: the allocation rows are the only record of how one payment's
   * single "debit Accounts Payable" line was apportioned across several
   * bills, so they commit with the payment or not at all. */
  paymentAllocationRepository: PaymentAllocationRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for exactly one composed
 * atomic write: "post the journal entry a payment represents, and
 * create that payment row referencing it" (founder decision
 * 2026-07-23 -- identical requirement to Receipt's own atomicity:
 * "Recording a payment must atomically: create the Payment, post the
 * Journal, link journal_entry_id").
 *
 * Deliberately its own file, NOT generalized with ReceiptUnitOfWork or
 * folded into JournalUnitOfWork (founder decision 2026-07-23: "Keep
 * repositories, CRUD services and UnitOfWork separate" -- only due
 * calculation, aging calculation, the status badge, and the dashboard
 * widget are genuinely shared infrastructure between Client Due and
 * Vendor Due). Same "new, narrowly scoped unit of work per genuinely
 * new atomic-write shape" precedent as ReceiptUnitOfWork's own
 * extraction.
 */
export interface PaymentUnitOfWork {
  runSerializable<T>(fn: (ctx: PaymentWriteContext) => Promise<T>): Promise<T>;
}
