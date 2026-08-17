import { Prisma } from '@prisma/client';
import type { BillWithPayments } from '../../repositories/bill-repository/types.js';
import { computeDue } from '../due-tracking/due-calculation.js';
import type { BillDue } from './types.js';

/**
 * How much of a bill is still owed, once a bill can be settled by several
 * payments and one payment can settle several bills (FR-82).
 *
 * The payables twin of client-due-service/settlement.ts. It used to say
 * here that credit notes were receivables-only and that "nothing reduces
 * what is owed to a supplier except paying it" — FR-87 ended that, and the
 * sentence is replaced rather than removed because it described a real gap
 * that lasted a long time and shaped the code around it.
 *
 * The outstanding figure here IS this bill's share of the Accounts Payable
 * balance:
 *
 *   totalAmount   = the AP credit posted when the bill was recorded, LESS
 *                   any vendor credit notes (each of which debited AP)
 *   totalPaid     = the AP debits posted by payments
 *   outstanding   = what is left sitting in Accounts Payable
 *
 * Credit notes reduce the TOTAL rather than counting as "paid" — the same
 * framing, and the same reason, as the receivables side: a credited bill
 * was never paid, it stopped being owed. Reporting it as `totalPaid` would
 * inflate cash spent on every report that reads this figure.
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
/** FR-87 — everything credited off this bill without cash: purchase
 * returns and vendor discounts. Each one debited Accounts Payable, so each
 * one reduces what is owed. Dated by `noteDate`, the business date, so an
 * as-at report excludes a note issued after it — same rule as receipts and
 * payments. */
export function computeTotalCredited(bill: BillWithPayments, asOf?: Date): Prisma.Decimal {
  return bill.vendorCreditNotes
    .filter((note) => onOrBefore(note.noteDate, asOf))
    .reduce((sum, note) => sum.plus(note.amount), zero());
}

export function computeBillSettlement(
  bill: BillWithPayments,
  asOf: Date,
  options: { settledUpTo?: Date } = {},
): BillDue {
  // `settledUpTo` is separate from `asOf` for the reason spelled out on the
  // receivables twin: `asOf` decides overdue, `settledUpTo` decides which
  // settlements had happened. A live read wants the first without the
  // second; an as-at report passes the same date for both.
  const totalAmount = bill.subtotal.minus(computeTotalCredited(bill, options.settledUpTo));
  const due = computeDue(
    totalAmount,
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
