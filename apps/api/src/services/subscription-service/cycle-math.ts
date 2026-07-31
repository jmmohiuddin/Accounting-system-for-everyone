import type { RecurringCycle } from '@prisma/client';

const CYCLE_MONTHS: Record<RecurringCycle, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  YEARLY: 12,
};

/**
 * Advances a calendar date by a subscription cycle, clamping to the
 * target month's own last day rather than rolling over into the
 * following month (e.g. Jan 31 + 1 month = Feb 28, never Mar 3). Pure,
 * UTC-based date arithmetic — no I/O, no financial computation — so it
 * gets its own direct unit tests, the same "pure function module, tested
 * in isolation" discipline as due-tracking's computeDue/bucketForDate.
 *
 * Deliberately advances from the subscription's OWN `nextRenewalDate`,
 * never from "today" — a renewal recorded a few days late must not drag
 * the subscription's anniversary date forward (see SubscriptionService's
 * own `markRenewed`).
 */
export function addCycle(date: Date, cycle: RecurringCycle): Date {
  const months = CYCLE_MONTHS[cycle];
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();

  const targetMonthIndex = month + months;
  // Day 0 of the month AFTER the target month is the target month's own
  // last day (a well-known JS Date idiom).
  const lastDayOfTargetMonth = new Date(Date.UTC(year, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return new Date(Date.UTC(year, targetMonthIndex, clampedDay));
}
