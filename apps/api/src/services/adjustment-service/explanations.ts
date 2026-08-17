import type { Prisma } from '@prisma/client';

/**
 * FR-135. Every proposed adjustment carries one plain-language sentence
 * saying what would be WRONG about the period's statements without it.
 *
 * Deliberately not a description of the entry. "Debit Rent Expense, credit
 * Prepayments" tells a reader who already understands adjusting entries
 * something they could have worked out; it tells everyone else nothing.
 * The sentence a founder can actually act on is the one that names the
 * misstatement — which number on which statement is wrong, in which
 * direction, and by how much — because that is what makes approving or
 * rejecting the proposal a real decision rather than a rubber stamp.
 *
 * Kept as pure string-building functions with no database access, so the
 * exact wording is directly unit-testable (see explanations.test.ts) and
 * so the service's own logic never has prose interleaved into it.
 */

/** Money inside a sentence is written the same way it is written
 * everywhere else at this system's boundary: exactly two decimal places,
 * never a locale-formatted float (Architecture §31). */
function money(amount: Prisma.Decimal): string {
  return amount.toFixed(2);
}

/** `@db.Date` values are UTC midnight — see schedule-planner.ts's note on
 * why every date in this module is handled in UTC. */
function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function prepaidReleaseExplanation(input: {
  amount: Prisma.Decimal;
  periodStart: Date;
  periodEnd: Date;
  prepaidAccountName: string;
  expenseAccountName: string;
}): string {
  return (
    `Without this entry the balance sheet still shows ${money(input.amount)} sitting in ` +
    `${input.prepaidAccountName} as something the business has yet to receive, even though ` +
    `${day(input.periodStart)} to ${day(input.periodEnd)} has already been used up — so assets ` +
    `are overstated by ${money(input.amount)} and profit is overstated by the same amount, ` +
    `because ${input.expenseAccountName} is missing a cost this period genuinely incurred.`
  );
}

export function deferredRevenueExplanation(input: {
  amount: Prisma.Decimal;
  periodStart: Date;
  periodEnd: Date;
  deferredAccountName: string;
  revenueAccountName: string;
}): string {
  return (
    `Without this entry the balance sheet still shows ${money(input.amount)} in ` +
    `${input.deferredAccountName} as money the business owes the customer, even though ` +
    `${day(input.periodStart)} to ${day(input.periodEnd)} has already been delivered — so ` +
    `liabilities are overstated by ${money(input.amount)} and both ${input.revenueAccountName} ` +
    `and profit are understated by the same amount.`
  );
}
