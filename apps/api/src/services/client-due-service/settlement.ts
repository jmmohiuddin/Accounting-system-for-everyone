import { Prisma } from '@prisma/client';
import type { InvoiceWithReceipts } from '../../repositories/invoice-repository/types.js';
import { computeDue } from '../due-tracking/due-calculation.js';
import type { InvoiceDue } from './types.js';

/**
 * How much of an invoice is still owed, once an invoice can be settled by
 * more than one receipt, a receipt can settle more than one invoice
 * (FR-73), and a credit note can wipe part of it out with no cash at all
 * (FR-74, FR-77).
 *
 * This exists alongside `due-calculation.ts`'s `computeInvoiceDue`, which
 * still owns the simple, receipts-only arithmetic and its own test suite,
 * rather than replacing it: this module answers the SAME question over a
 * strictly larger set of inputs, and it is the one the service uses
 * everywhere, so a single invoice can never report two different
 * outstanding balances depending on which read produced it.
 *
 * ── Why the outstanding figure here IS the invoice's AR balance ─────────
 *
 * That is the whole point. Every number below has an exact counterpart in
 * the ledger after the accrual conversion:
 *
 *   totalAmount     = the gross AR debit posted at issue, LESS any credit
 *                     notes (each of which credited AR)
 *   totalReceived   = the AR credits posted by receipts
 *   outstanding     = what is left sitting in Accounts Receivable
 *
 * Credit notes reduce the TOTAL rather than counting as "paid", which is
 * the honest framing: a written-off invoice was never received, it stopped
 * being owed. Reporting it as `totalReceived` would inflate cash collected
 * on every report that reads this figure.
 */

function zero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

/**
 * Cash actually received against this invoice.
 *
 * The two summations do not overlap, and the rule that keeps them from
 * double-counting is the one schema.prisma states for the allocation
 * tables: a receipt WITH allocation rows is described entirely by those
 * rows; a receipt WITHOUT them falls back to its one-to-one `invoiceId`
 * for its full amount. So:
 *
 *   - `invoice.receipts` contributes only the receipts filed against this
 *     invoice that carry no allocations at all;
 *   - `invoice.receiptAllocations` contributes every allocation pointing
 *     at this invoice — including allocations belonging to a receipt whose
 *     own `invoiceId` names a DIFFERENT invoice, which is exactly the case
 *     the one-to-one column could never express.
 *
 * A receipt filed against this invoice that also allocates to it is
 * therefore counted once, through the second sum.
 */
export function computeTotalReceived(invoice: InvoiceWithReceipts): Prisma.Decimal {
  const unallocated = invoice.receipts
    .filter((receipt) => receipt.allocations.length === 0)
    .reduce((sum, receipt) => sum.plus(receipt.amount), zero());

  return invoice.receiptAllocations.reduce(
    (sum, allocation) => sum.plus(allocation.amountApplied),
    unallocated,
  );
}

/** Everything credited off this invoice without cash: bad-debt write-offs,
 * sales returns, sales discounts. Each one posted a credit to Accounts
 * Receivable, so each one reduces what is owed. */
export function computeTotalCredited(invoice: InvoiceWithReceipts): Prisma.Decimal {
  return invoice.creditNotes.reduce((sum, note) => sum.plus(note.amount), zero());
}

/**
 * The invoice's live due state, allocation- and credit-note-aware.
 *
 * `totalAmount` is subtotal + VAT LESS credit notes, so it always equals
 * what the client still owes in principle — and `outstandingAmount` always
 * equals this invoice's share of the Accounts Receivable balance. Status
 * falls out of the shared, domain-agnostic `computeDue`, the same one
 * Vendor Due uses, so PAID/PARTIALLY_PAID/UNPAID and the overdue rule
 * (DU-03) are decided in exactly one place for the whole system.
 */
export function computeInvoiceSettlement(invoice: InvoiceWithReceipts, asOf: Date): InvoiceDue {
  const grossAmount = invoice.subtotal.plus(invoice.vatAmount);
  const totalAmount = grossAmount.minus(computeTotalCredited(invoice));
  const totalReceived = computeTotalReceived(invoice);

  const due = computeDue(totalAmount, totalReceived, invoice.dueDate, asOf);

  // Payment % (founder decision 2026-08-09) — a plain display figure,
  // never stored. Guarded against a zero denominator, which a fully
  // written-off invoice genuinely produces (totalAmount nets to zero)
  // even though a freshly issued one never can.
  const paymentPercentage = due.totalAmount.isZero()
    ? 0
    : due.totalPaid.dividedBy(due.totalAmount).times(100).toDecimalPlaces(1).toNumber();

  return {
    invoice,
    totalAmount: due.totalAmount,
    totalReceived: due.totalPaid,
    outstandingAmount: due.outstandingAmount,
    status: due.status,
    overdue: due.overdue,
    paymentPercentage,
  };
}
