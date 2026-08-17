import { Prisma } from '@prisma/client';
import type { BillWithPayments } from '../../repositories/bill-repository/types.js';
import { computeDue } from '../due-tracking/due-calculation.js';
import type { BillDue } from './types.js';

/**
 * How much of a bill is still owed, once a bill can be settled by several
 * payments and one payment can settle several bills (FR-82).
 *
 * The payables twin of client-due-service/settlement.ts, minus the credit
 * notes, which are receivables-only in this build — nothing reduces what is
 * owed to a supplier except paying it.
 *
 * The outstanding figure here IS this bill's share of the Accounts Payable
 * balance: `subtotal` was the AP credit posted when the bill was recorded,
 * and every payment posts an AP debit.
 */

function zero(): Prisma.Decimal {
  return new Prisma.Decimal(0);
}

/**
 * Cash actually paid against this bill. The two summations cannot overlap,
 * by the rule schema.prisma states for the allocation tables: a payment
 * WITH allocation rows is described entirely by those rows; a payment
 * WITHOUT them falls back to its one-to-one `billId` for its full amount.
 * `bill.paymentAllocations` therefore also picks up allocations belonging
 * to a payment filed against a DIFFERENT bill — the case the one-to-one
 * column could never express.
 */
export function computeTotalPaid(bill: BillWithPayments, asOf?: Date): Prisma.Decimal {
  const unallocated = bill.payments
    .filter((payment) => payment.allocations.length === 0)
    .filter((payment) => onOrBefore(payment.paidDate, asOf))
    .reduce((sum, payment) => sum.plus(payment.amount), zero());

  return (
    bill.paymentAllocations
      // An allocation's own date is its PAYMENT's `paidDate`; `createdAt` is
      // when the row was written, which is a different question.
      .filter((allocation) => onOrBefore(allocation.payment.paidDate, asOf))
      .reduce((sum, allocation) => sum.plus(allocation.amountApplied), unallocated)
  );
}

/** See the receivables twin in client-due-service/settlement.ts. Undefined
 * means "no as-at date given" and admits everything. */
function onOrBefore(date: Date, asOf: Date | undefined): boolean {
  return asOf === undefined || date.getTime() <= asOf.getTime();
}

/** The bill's live due state, allocation-aware. Status and the overdue rule
 * (DU-03) come from the shared, domain-agnostic `computeDue` that Client
 * Due also uses, so they are decided in exactly one place. */
export function computeBillSettlement(
  bill: BillWithPayments,
  asOf: Date,
  options: { settledUpTo?: Date } = {},
): BillDue {
  // `settledUpTo` is separate from `asOf` for the reason spelled out on the
  // receivables twin: `asOf` decides overdue, `settledUpTo` decides which
  // settlements had happened. A live read wants the first without the
  // second; an as-at report passes the same date for both.
  const due = computeDue(
    bill.subtotal,
    computeTotalPaid(bill, options.settledUpTo),
    bill.dueDate,
    asOf,
  );

  return {
    bill,
    totalAmount: due.totalAmount,
    totalPaid: due.totalPaid,
    outstandingAmount: due.outstandingAmount,
    status: due.status,
    overdue: due.overdue,
  };
}
