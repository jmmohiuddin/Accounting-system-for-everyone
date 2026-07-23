import { Prisma } from '@prisma/client';
import type { Invoice, Receipt } from '@prisma/client';
import type { AgingBucket, AgingBucketLabel, InvoiceDue, InvoiceDueStatus } from './types.js';

/** BR-15/RV-08: flat 5%, no other tax model (founder decision 2026-07-23). */
export const VAT_RATE = new Prisma.Decimal('0.05');

/** BR-10: standard invoice terms, 15 days from issue. */
export const INVOICE_TERM_DAYS = 15;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function computeDueDate(issueDate: Date): Date {
  return new Date(issueDate.getTime() + INVOICE_TERM_DAYS * MS_PER_DAY);
}

export function computeSubtotal(lines: { amount: string | number }[]): Prisma.Decimal {
  return lines.reduce(
    (sum, line) => sum.plus(new Prisma.Decimal(line.amount)),
    new Prisma.Decimal(0),
  );
}

/** Zero when exempt (a founder-supplied reason is validated at the
 * service layer, not here — this is pure arithmetic only). */
export function computeVatAmount(subtotal: Prisma.Decimal, vatExempt: boolean): Prisma.Decimal {
  if (vatExempt) return new Prisma.Decimal(0);
  return subtotal.times(VAT_RATE).toDecimalPlaces(2);
}

/** Pure, testable in isolation (mirrors matching-engine.ts/correction.ts's
 * own "no DB access, plain data in/out" discipline for the highest-risk
 * business logic). `asOf` is injected rather than read from `new Date()`
 * internally so overdue/aging are exercised deterministically in tests. */
export function computeInvoiceDue(invoice: Invoice, receipts: Receipt[], asOf: Date): InvoiceDue {
  const totalAmount = invoice.subtotal.plus(invoice.vatAmount);
  const totalReceived = receipts.reduce(
    (sum, receipt) => sum.plus(receipt.amount),
    new Prisma.Decimal(0),
  );
  const outstandingAmount = totalAmount.minus(totalReceived);

  let status: InvoiceDueStatus;
  if (outstandingAmount.lessThanOrEqualTo(0)) {
    status = 'PAID';
  } else if (totalReceived.greaterThan(0)) {
    status = 'PARTIALLY_PAID';
  } else {
    status = 'UNPAID';
  }

  const overdue = outstandingAmount.greaterThan(0) && asOf.getTime() > invoice.dueDate.getTime();

  return { invoice, totalAmount, totalReceived, outstandingAmount, status, overdue };
}

/** Splits one receipt's gross amount into its revenue and VAT portions,
 * proportional to the invoice's own subtotal/VAT ratio -- the same
 * "scale by a factor, round to 2dp" discipline
 * services/reconciliation-service/correction.ts already established for
 * proportional money splits in this codebase. A VAT-exempt invoice (or
 * one with a zero VAT amount) always returns a zero VAT portion. */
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

/** Standard AR aging: CURRENT for anything not yet past its due date,
 * then 1-30/31-60/61-90/90+ days past due. Only outstanding invoices
 * (outstandingAmount > 0) ever appear here — a fully paid invoice
 * contributes nothing to aging or Client Due. */
export function bucketForInvoice(due: InvoiceDue, asOf: Date): AgingBucketLabel {
  const daysPastDue = Math.floor((asOf.getTime() - due.invoice.dueDate.getTime()) / MS_PER_DAY);
  if (daysPastDue <= 0) return 'CURRENT';
  if (daysPastDue <= 30) return '1-30';
  if (daysPastDue <= 60) return '31-60';
  if (daysPastDue <= 90) return '61-90';
  return '90+';
}

export function buildAgingBuckets(dues: InvoiceDue[], asOf: Date): AgingBucket[] {
  const labels: AgingBucketLabel[] = ['CURRENT', '1-30', '31-60', '61-90', '90+'];
  const totals = new Map<AgingBucketLabel, Prisma.Decimal>(
    labels.map((label) => [label, new Prisma.Decimal(0)]),
  );

  for (const due of dues) {
    if (due.outstandingAmount.lessThanOrEqualTo(0)) continue;
    const label = bucketForInvoice(due, asOf);
    totals.set(label, totals.get(label)!.plus(due.outstandingAmount));
  }

  return labels.map((label) => ({ label, amount: totals.get(label)! }));
}
