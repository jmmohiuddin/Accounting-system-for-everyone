import { Prisma } from '@prisma/client';
import type { Bill, Payment } from '@prisma/client';
import {
  bucketForDate,
  buildAgingBuckets as buildSharedAgingBuckets,
  computeDue,
  computeLineTotal,
} from '../due-tracking/due-calculation.js';
import type { AgingBucket, AgingBucketLabel } from '../due-tracking/types.js';
import type { BillDue } from './types.js';

/** Thin, symmetric with client-due-service/due-calculation.ts, but with
 * no VAT step — a Bill's totalAmount is simply its subtotal (Architecture
 * has no VAT rule for vendor bills; founder decision 2026-07-23 confirmed
 * no tax model of any kind for Vendor Due). Everything past that point
 * is the shared due-tracking calculation. */

export function computeSubtotal(lines: { amount: string | number }[]): Prisma.Decimal {
  return computeLineTotal(lines);
}

export function computeBillDue(bill: Bill, payments: Payment[], asOf: Date): BillDue {
  const totalPaid = payments.reduce(
    (sum, payment) => sum.plus(payment.amount),
    new Prisma.Decimal(0),
  );
  const due = computeDue(bill.subtotal, totalPaid, bill.dueDate, asOf);

  return {
    bill,
    totalAmount: due.totalAmount,
    totalPaid: due.totalPaid,
    outstandingAmount: due.outstandingAmount,
    status: due.status,
    overdue: due.overdue,
  };
}

export function bucketForBill(due: BillDue, asOf: Date): AgingBucketLabel {
  return bucketForDate(due.bill.dueDate, asOf);
}

export function buildAgingBuckets(dues: BillDue[], asOf: Date): AgingBucket[] {
  return buildSharedAgingBuckets(
    dues.map((due) => ({ outstandingAmount: due.outstandingAmount, dueDate: due.bill.dueDate })),
    asOf,
  );
}
