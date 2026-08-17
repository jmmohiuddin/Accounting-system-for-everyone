import type { Prisma } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { amountsPerPeriod } from './rounding.js';

export interface PlannedPeriod {
  /** 1-based, matching AdjustmentSchedule.periodNumber. */
  periodNumber: number;
  periodStart: Date;
  /** Inclusive. The date on which this slice becomes DUE -- an adjustment
   * is due once the period it covers has ELAPSED, never at its start. */
  periodEnd: Date;
  amount: Prisma.Decimal;
}

/** A coverage window is stored as `@db.Date`, so every date in this module
 * is handled at UTC midnight and every calculation is UTC. Using local-time
 * Date arithmetic here would shift a period boundary by a day for any
 * founder east or west of UTC, which for a period-end adjustment is the
 * difference between landing in this month's statements and next month's. */
function utcDate(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, day));
}

function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const monthIndex = date.getUTCMonth();
  const day = date.getUTCDate();

  // Clamp to the target month's last day: one month after 31 January is
  // 28/29 February, not 2/3 March. JavaScript's Date rolls over silently,
  // which would push every subsequent period boundary a few days later
  // and eventually off by a whole month.
  const lastDayOfTargetMonth = new Date(Date.UTC(year, monthIndex + months + 1, 0)).getUTCDate();
  return utcDate(year, monthIndex + months, Math.min(day, lastDayOfTargetMonth));
}

function addDaysUtc(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function sameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * How many whole calendar months a coverage window spans, or null if it is
 * not a whole number of them.
 *
 * The test is deliberately exact rather than approximate: a window covers
 * M whole months precisely when advancing its start by M months lands on
 * the day AFTER its (inclusive) end. 1 Jan -> 31 Mar passes with M = 3,
 * because 1 Jan + 3 months = 1 Apr = 31 Mar + 1 day. 1 Jan -> 30 Mar fails
 * for every M, which is the correct answer for it.
 */
function wholeMonthsCovered(coverageStart: Date, coverageEnd: Date): number | null {
  const dayAfterEnd = addDaysUtc(coverageEnd, 1);
  const months =
    (dayAfterEnd.getUTCFullYear() - coverageStart.getUTCFullYear()) * 12 +
    (dayAfterEnd.getUTCMonth() - coverageStart.getUTCMonth());
  if (months < 1) return null;
  return sameUtcDay(addMonthsUtc(coverageStart, months), dayAfterEnd) ? months : null;
}

/**
 * Turns an item's coverage window plus its period count into the exact
 * AdjustmentSchedule rows it should produce (F-43 for a prepaid release,
 * F-44 for deferred revenue recognition -- identical arithmetic, see
 * rounding.ts).
 *
 * V1 shape, stated plainly because it is a real constraint on what can be
 * scheduled: periods are equal spans of WHOLE CALENDAR MONTHS. The
 * coverage window must therefore span a whole number of months, and that
 * number must divide evenly by `periodCount`. This is what both scenarios
 * the module was built against need -- a quarter's rent released across
 * three months, an annual retainer recognized across twelve -- and it is
 * what makes every `periodEnd` a real month end, which is where a period's
 * statements are actually cut. A day-proportioned split would be the
 * alternative; it produces boundaries like "31 Jan to 1 Mar", which no
 * statement is ever drawn at, so it is rejected rather than approximated.
 *
 * The last period's end is pinned to `coverageEnd` itself rather than
 * computed, so the plan always covers exactly the window the founder
 * stated, with no drift and no gap.
 *
 * Pure: no database access, no clock. The amounts come from
 * `amountsPerPeriod`, whose proof guarantees they sum to `totalAmount`
 * exactly.
 */
export function planPeriods(input: {
  totalAmount: Prisma.Decimal | string | number;
  coverageStart: Date;
  coverageEnd: Date;
  periodCount: number;
}): PlannedPeriod[] {
  const { coverageStart, coverageEnd, periodCount } = input;

  if (!Number.isInteger(periodCount) || periodCount < 1) {
    throw new ValidationError('A schedule must cover at least one period');
  }
  if (coverageEnd.getTime() < coverageStart.getTime()) {
    throw new ValidationError('Coverage cannot end before it starts');
  }

  const totalMonths = wholeMonthsCovered(coverageStart, coverageEnd);
  if (totalMonths === null) {
    throw new ValidationError(
      `Coverage from ${formatUtcDate(coverageStart)} to ${formatUtcDate(coverageEnd)} is not a ` +
        'whole number of calendar months. A release schedule is cut at month ends, so its ' +
        'coverage must run from a day of one month to the day before the same day of a later ' +
        'month (e.g. 2026-01-01 to 2026-03-31).',
    );
  }
  if (totalMonths % periodCount !== 0) {
    throw new ValidationError(
      `Coverage spans ${totalMonths} month(s), which does not divide evenly into ${periodCount} ` +
        'period(s). Every period of a schedule must be the same length.',
    );
  }

  const monthsPerPeriod = totalMonths / periodCount;
  const amounts = amountsPerPeriod(input.totalAmount, periodCount);

  return amounts.map((amount, index) => {
    const periodStart = addMonthsUtc(coverageStart, index * monthsPerPeriod);
    const periodEnd =
      index === periodCount - 1
        ? coverageEnd
        : addDaysUtc(addMonthsUtc(coverageStart, (index + 1) * monthsPerPeriod), -1);
    return { periodNumber: index + 1, periodStart, periodEnd, amount };
  });
}
