import { Prisma } from '@prisma/client';
import type { Invoice, Receipt } from '@prisma/client';
import {
  bucketForDate,
  buildAgingBuckets as buildSharedAgingBuckets,
  computeDue,
  computeLineTotal,
} from '../due-tracking/due-calculation.js';
import type { AgingBucket, AgingBucketLabel } from '../due-tracking/types.js';
import type { InvoiceDue } from './types.js';

/**
 * FR-210 — NOW FULLY CLOSED, and there is no tax arithmetic in this file at
 * all.
 *
 * The history, because the endpoint only makes sense against it. This file
 * once declared `export const VAT_RATE = new Prisma.Decimal('0.05')` and
 * applied it, so Bangladesh's 5% was baked into every invoice the system
 * had ever posted. A first step made the rate an ARGUMENT and moved the
 * value to `src/config/tax-policy.ts` — real progress, and honestly
 * described at the time as only half the job, because the core still
 * REACHED OUT for a rate instead of being HANDED an amount.
 *
 * M22 finished it. `services/tax-service/**` computes the tax,
 * `routes/client-due.ts` asks it, and `createInvoice` receives an amount.
 * With that, `computeTaxAmount` and `computeVatAmount` lost their last
 * callers and were DELETED rather than left exported — a jurisdiction-
 * neutral tax helper sitting unused in the accounting core is still tax
 * arithmetic in the accounting core, and the next person to need a tax
 * figure would reach for it instead of the module. `config/tax-policy.ts`
 * is deleted for the same reason.
 *
 * No posted amount moved across any of it. The rate is still 5% and the
 * arithmetic is still `subtotal × rate` rounded to the paisa;
 * `test/services/client-due-service/tax-rate-boundary.test.ts` reimplements
 * the ORIGINAL baked-in rule and requires the posted journal lines to match
 * it line for line, through both refactors, on every rounding corner.
 *
 * Taking the rate per call (rather than per process) is also what unblocks
 * per-line tax, FR-71: two lines on one invoice can now be charged at two
 * rates without this module learning anything about either.
 */

/**
 * Re-exported, not redefined. `computeDueDate` moved to the shared
 * `due-tracking` module when FR-70 gave BILLS payment terms too: the
 * arithmetic is identical for an invoice and a bill, and a vendor service
 * importing it from `client-due-service` would be an invitation to
 * "fix" the dependency by copying the function — which is how two
 * due-date rules start disagreeing.
 */
export { computeDueDate, DEFAULT_INVOICE_TERM_DAYS } from '../due-tracking/due-calculation.js';

export function computeSubtotal(lines: { amount: string | number }[]): Prisma.Decimal {
  return computeLineTotal(lines);
}

// `computeTaxAmount` and `computeVatAmount` stood here and are GONE (M22).
// Their last caller was `client-due.service.ts`, which no longer computes
// tax at all — `services/tax-service/bangladesh-vat.ts` owns that
// arithmetic now, down to the same `times(rate).toDecimalPlaces(2)`.
// Deleting rather than deprecating is deliberate: an unused, perfectly
// reasonable-looking tax helper in the accounting core is what the next
// person reaches for instead of the module, and FR-210 would quietly
// reopen. See this file's header.

/** The Client-shaped wrapper around the shared, domain-agnostic
 * computeDue — VAT is added into totalAmount here (Vendor Due has no
 * VAT at all, so this addition step is exactly what stays Client-only;
 * everything past that point is the shared calculation). */
export function computeInvoiceDue(invoice: Invoice, receipts: Receipt[], asOf: Date): InvoiceDue {
  const totalAmount = invoice.subtotal.plus(invoice.vatAmount);
  const totalReceived = receipts.reduce(
    (sum, receipt) => sum.plus(receipt.amount),
    new Prisma.Decimal(0),
  );
  const due = computeDue(totalAmount, totalReceived, invoice.dueDate, asOf);

  // Payment % (founder decision 2026-08-09) -- a plain display figure, not
  // stored anywhere. totalAmount is always > 0 (every invoice line is
  // validated > 0 at creation), so no zero-division guard is needed; the
  // overpayment guard in recordReceipt means totalReceived can never
  // exceed totalAmount, so this never needs clamping either.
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

/** Splits one receipt's gross amount into its revenue and VAT portions,
 * proportional to the invoice's own subtotal/VAT ratio -- the same
 * "scale by a factor, round to 2dp" discipline
 * services/reconciliation-service/correction.ts already established for
 * proportional money splits in this codebase. A VAT-exempt invoice (or
 * one with a zero VAT amount) always returns a zero VAT portion. Vendor
 * Due has no equivalent — bills carry no VAT (founder decision
 * 2026-07-23) — so this stays Client-only, unlike the due/aging math
 * below it. */
export function splitReceiptAmount(
  receiptAmount: Prisma.Decimal,
  invoice: Invoice,
): { revenuePortion: Prisma.Decimal; vatPortion: Prisma.Decimal } {
  if (invoice.vatAmount.isZero()) {
    return { revenuePortion: receiptAmount, vatPortion: new Prisma.Decimal(0) };
  }
  const totalAmount = invoice.subtotal.plus(invoice.vatAmount);
  const vatPortion = receiptAmount
    .times(invoice.vatAmount)
    .dividedBy(totalAmount)
    .toDecimalPlaces(2);
  const revenuePortion = receiptAmount.minus(vatPortion);
  return { revenuePortion, vatPortion };
}

export function bucketForInvoice(due: InvoiceDue, asOf: Date): AgingBucketLabel {
  return bucketForDate(due.invoice.dueDate, asOf);
}

export function buildAgingBuckets(dues: InvoiceDue[], asOf: Date): AgingBucket[] {
  return buildSharedAgingBuckets(
    dues.map((due) => ({ outstandingAmount: due.outstandingAmount, dueDate: due.invoice.dueDate })),
    asOf,
  );
}
