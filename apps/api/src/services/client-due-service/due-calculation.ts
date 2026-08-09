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

/** BR-15/RV-08: flat 5%, no other tax model (founder decision 2026-07-23). */
export const VAT_RATE = new Prisma.Decimal('0.05');

/** BR-10: standard invoice terms, 15 days from issue. */
export const INVOICE_TERM_DAYS = 15;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function computeDueDate(issueDate: Date): Date {
  return new Date(issueDate.getTime() + INVOICE_TERM_DAYS * MS_PER_DAY);
}

export function computeSubtotal(lines: { amount: string | number }[]): Prisma.Decimal {
  return computeLineTotal(lines);
}

/** Zero when exempt (a founder-supplied reason is validated at the
 * service layer, not here — this is pure arithmetic only). */
export function computeVatAmount(subtotal: Prisma.Decimal, vatExempt: boolean): Prisma.Decimal {
  if (vatExempt) return new Prisma.Decimal(0);
  return subtotal.times(VAT_RATE).toDecimalPlaces(2);
}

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
