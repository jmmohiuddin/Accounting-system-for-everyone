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

/**
 * ── BR-10 CHANGED MEANING (FR-70, 2026-08-17). READ THIS. ──────────────
 *
 * BR-10 used to be "an invoice is due 15 days after it is issued", full
 * stop, and this constant WAS that rule. It is not any more.
 *
 * BR-10 is now "an invoice is due after the party's agreed payment terms",
 * and the terms live on the party — `clients.payment_term_days`,
 * `vendors.payment_term_days` (migration 20260817160000). This constant is
 * no longer a rule at all: it is the FALLBACK for a caller that has no
 * party to ask, and its value is 15 only because that is the column's
 * default, which is in turn 15 so that new invoices go on behaving exactly
 * as existing ones do.
 *
 * The renaming is deliberate and is the point. `INVOICE_TERM_DAYS` read as
 * "the term for an invoice"; a constant by that name sitting next to a
 * per-party column is how someone concludes the column is advisory. If you
 * are reaching for this value while holding a client or a vendor, you want
 * THEIR `paymentTermDays`, not this.
 */
export const DEFAULT_INVOICE_TERM_DAYS = 15;

/**
 * The due date for a document issued on `issueDate` under `termDays`.
 *
 * `termDays` is required rather than defaulted, so that every call site has
 * to say where its terms came from. A default here would let a caller that
 * simply forgot to load the party silently produce Net 15 invoices for a
 * customer on Net 30, and the resulting invoice is indistinguishable from a
 * correct one — it is a plausible date, on a real invoice, sent to a real
 * customer.
 *
 * A term of 0 is legitimate ("due on receipt") and yields the issue date.
 * The arithmetic is unchanged from the fixed-15 version, deliberately: the
 * same `getTime()` addition, so an invoice at 15 days produces the exact
 * date it always did.
 */
export function computeDueDate(issueDate: Date, termDays: number): Date {
  return new Date(issueDate.getTime() + termDays * MS_PER_DAY);
}
