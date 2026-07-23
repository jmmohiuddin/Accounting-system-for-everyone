import { Prisma } from '@prisma/client';
import type {
  AgingBucket,
  AgingBucketLabel,
  AgingEntry,
  DueComputation,
  DueStatus,
} from './types.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Sums a set of lines' amounts — identical shape for an InvoiceLine and
 * a BillLine (both are just `{amount}`), so this is shared rather than
 * duplicated per module. Pure, no DB access. */
export function computeLineTotal(
  lines: { amount: string | number | Prisma.Decimal }[],
): Prisma.Decimal {
  return lines.reduce(
    (sum, line) => sum.plus(new Prisma.Decimal(line.amount)),
    new Prisma.Decimal(0),
  );
}

/** Pure, domain-agnostic due/status/overdue computation. Client Due and
 * Vendor Due each compute their own `totalAmount` (Client Due adds VAT;
 * Vendor Due has no VAT at all, founder decision 2026-07-23) and their
 * own `totalPaid` (sum of Receipts or Payments), then call this once —
 * the actual status/overdue logic lives in exactly one place. `asOf` is
 * injected rather than read from `new Date()` internally so overdue/
 * aging are exercised deterministically in tests. */
export function computeDue(
  totalAmount: Prisma.Decimal,
  totalPaid: Prisma.Decimal,
  dueDate: Date,
  asOf: Date,
): DueComputation {
  const outstandingAmount = totalAmount.minus(totalPaid);

  let status: DueStatus;
  if (outstandingAmount.lessThanOrEqualTo(0)) {
    status = 'PAID';
  } else if (totalPaid.greaterThan(0)) {
    status = 'PARTIALLY_PAID';
  } else {
    status = 'UNPAID';
  }

  const overdue = outstandingAmount.greaterThan(0) && asOf.getTime() > dueDate.getTime();

  return { totalAmount, totalPaid, outstandingAmount, status, overdue };
}

/** Standard AR/AP aging: CURRENT for anything not yet past its due date,
 * then 1-30/31-60/61-90/90+ days past due. */
export function bucketForDate(dueDate: Date, asOf: Date): AgingBucketLabel {
  const daysPastDue = Math.floor((asOf.getTime() - dueDate.getTime()) / MS_PER_DAY);
  if (daysPastDue <= 0) return 'CURRENT';
  if (daysPastDue <= 30) return '1-30';
  if (daysPastDue <= 60) return '31-60';
  if (daysPastDue <= 90) return '61-90';
  return '90+';
}

/** Only outstanding entries (outstandingAmount > 0) ever appear in a
 * bucket — a fully paid Invoice or Bill contributes nothing to aging. */
export function buildAgingBuckets<T extends AgingEntry>(entries: T[], asOf: Date): AgingBucket[] {
  const labels: AgingBucketLabel[] = ['CURRENT', '1-30', '31-60', '61-90', '90+'];
  const totals = new Map<AgingBucketLabel, Prisma.Decimal>(
    labels.map((label) => [label, new Prisma.Decimal(0)]),
  );

  for (const entry of entries) {
    if (entry.outstandingAmount.lessThanOrEqualTo(0)) continue;
    const label = bucketForDate(entry.dueDate, asOf);
    totals.set(label, totals.get(label)!.plus(entry.outstandingAmount));
  }

  return labels.map((label) => ({ label, amount: totals.get(label)! }));
}
