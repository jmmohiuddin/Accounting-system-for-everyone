import { Prisma } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';

const { Decimal } = Prisma;

/** The contract terms the schedule is generated from -- a structural
 * subset of the `Loan` row, so a Loan can be passed straight in, and so
 * this module can be tested without one existing. */
export interface LoanTerms {
  principal: Prisma.Decimal | string | number;
  /** Annual nominal rate as a decimal fraction (0.12 = 12% p.a.). */
  interestRate: Prisma.Decimal | string | number;
  startDate: Date;
  termMonths: number;
}

/** One planned period. Exactly the shape of a `LoanSchedule` row, minus
 * the ids and the posting state the repository owns. */
export interface ScheduledPeriod {
  periodNumber: number;
  dueDate: Date;
  principalPortion: Prisma.Decimal;
  interestPortion: Prisma.Decimal;
  /** Principal still outstanding AFTER this period's payment. */
  closingBalance: Prisma.Decimal;
}

/** The two halves of AC-154's split, at one reporting date. */
export interface CurrentLongTermSplit {
  currentPortion: Prisma.Decimal;
  longTermPortion: Prisma.Decimal;
}

/** The minimum a row needs to be split -- so the split can be tested
 * against generated periods without a database, and run against real
 * `LoanSchedule` rows unchanged. */
export interface SplittablePeriod {
  dueDate: Date;
  principalPortion: Prisma.Decimal;
}

/**
 * Adds whole months to a UTC date, clamping to the last day of the target
 * month: 31 Jan + 1 month is 28 Feb (29 Feb in a leap year), not 3 March.
 *
 * Written out rather than done with `setUTCMonth`, which silently rolls
 * over -- `new Date(Date.UTC(2026, 0, 31)).setUTCMonth(1)` gives 3 March
 * 2026, and a repayment schedule that skips February is wrong in a way
 * nobody reads a due-date column closely enough to notice.
 *
 * Always called with the loan's ORIGINAL start date and an absolute
 * period number, never iteratively from the previous due date. That
 * distinction matters for exactly the same reason: a loan drawn on 31
 * January would clamp to 28 February, and then month-on-month from there
 * would give 28 March, 28 April... permanently losing the 31st. From the
 * start date each time it is 31 Jan, 28 Feb, 31 Mar, 30 Apr -- the dates
 * a lender's own amortization table would show.
 */
export function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  // Day 0 of the month AFTER the target month is the target month's last day.
  const lastDayOfTargetMonth = new Date(Date.UTC(year, month + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + months, Math.min(day, lastDayOfTargetMonth)));
}

/** Midnight UTC on the same calendar day. Every date column in this
 * schema is `@db.Date`, which Prisma returns as midnight UTC; a reporting
 * date arriving from a caller as "now" would otherwise compare later than
 * a due date on the very same day. */
export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Generates the complete repayment and interest-accrual plan for a loan:
 * one row per month of the term, equal principal amortization, and
 * straight-line interest (F-45).
 *
 * ── The two formulas ────────────────────────────────────────────────────
 *
 *   Total interest    = principal x annual rate x (term months / 12)
 *                       -- simple interest over the life of the loan.
 *   Per-period interest (F-45) = total interest / term in periods.
 *
 * Straight-line, not an effective-interest amortization: F-45 says so in
 * as many words, and AC-089's requirement is that interest accrues over
 * the life of the loan rather than all at repayment, which straight-line
 * satisfies. An effective-interest schedule would charge more interest
 * early and less late; if that is ever wanted it is a different formula
 * with a different number, not a rounding change to this one.
 *
 * ── Rounding: correctness proof ─────────────────────────────────────────
 *
 * Let P be the principal, n the term in months, I the total interest.
 * P and I are exact multiples of 0.01 (NUMERIC(18,2) -- Architecture
 * AR-07: money is never a fraction of a paisa), P > 0, n >= 1.
 *
 *   p = floor2(P / n)   is each ordinary period's principal portion
 *   i = floor2(I / n)   is each ordinary period's interest portion
 *
 * Periods 1..n-1 take p and i. Period n takes what is left:
 *
 *   principal_n = P - (n-1)p        interest_n = I - (n-1)i
 *
 * 1. THE PRINCIPAL SUMS EXACTLY TO P. Sum = (n-1)p + (P - (n-1)p) = P.
 *    The final period is a SUBTRACTION of exact decimals, never a third
 *    rounding -- which is the whole point. There is no step at which a
 *    rounded number is compared against an unrounded one and the
 *    difference discarded.
 *
 * 2. THE FINAL CLOSING BALANCE IS EXACTLY 0.00. closingBalance_k is
 *    defined as P minus every principal portion up to and including k, so
 *    closingBalance_n = P - P = 0. It is zero by construction, not zero
 *    because the arithmetic happened to come out even.
 *
 * 3. THE RESIDUAL IS NON-NEGATIVE AND SMALLER THAN ONE PAISA PER PERIOD.
 *    Flooring gives P/n - 0.01 < p <= P/n, so np <= P and np > P - 0.01n:
 *
 *        0 <= P - np < 0.01 * n
 *
 *    P - np is exactly the residual the final period absorbs on top of an
 *    ordinary period's p. Every quantity is a multiple of 0.01, so the
 *    residual is one of {0.00, 0.01, ..., 0.01(n-1)}.
 *
 * 4. NO PERIOD IS EVER ZERO OR NEGATIVE. From (3), principal_n = P - (n-1)p
 *    = p + (P - np) >= p > 0 whenever p > 0. (p is 0 only for a principal
 *    smaller than n paisa, where the final period correctly takes the
 *    entire principal and every earlier period takes nothing.) The final
 *    period is therefore always the LARGEST, never a negative correction
 *    -- a schedule can never instruct a repayment of negative principal.
 *
 * 5. THE SAME PROOF COVERS INTEREST, with I for P and i for p. I >= 0
 *    (a rate is never negative), and I = 0 for an interest-free loan makes
 *    every interest portion 0.00, which the accrual step treats as a
 *    period with nothing to post rather than as an error.
 *
 * Why FLOOR and not round-half-up: flooring means no ordinary period is
 * ever scheduled above its exact contractual share, and the entire
 * difference lands in ONE named place. Half-up would scatter sub-paisa
 * corrections unpredictably across the schedule and still need a residual
 * period, so it buys nothing and costs the reader the ability to check any
 * ordinary period with a calculator.
 *
 * Why the LAST period and not the first: the closing balance must reach
 * exactly zero at the END of the schedule, and the current-vs-long-term
 * split (F-42) reads these rows at reporting dates all the way through the
 * loan's life. Concentrating the residual at the end leaves every earlier
 * period equal to the plain floor2(P/n) a lender's own table would show.
 */
export function generateSchedule(loan: LoanTerms): ScheduledPeriod[] {
  const principal = new Decimal(loan.principal);
  const rate = new Decimal(loan.interestRate);
  const periods = loan.termMonths;

  if (!Number.isInteger(periods) || periods < 1) {
    throw new ValidationError('A loan term must be a whole number of months, at least 1');
  }
  if (!principal.greaterThan(0)) {
    throw new ValidationError('A loan principal must be greater than zero');
  }
  if (rate.isNegative()) {
    throw new ValidationError('A loan interest rate cannot be negative');
  }

  const totalInterest = principal
    .times(rate)
    .times(periods)
    .dividedBy(12)
    .toDecimalPlaces(2, Decimal.ROUND_FLOOR);

  const principalPerPeriod = principal.dividedBy(periods).toDecimalPlaces(2, Decimal.ROUND_FLOOR);
  const interestPerPeriod = totalInterest
    .dividedBy(periods)
    .toDecimalPlaces(2, Decimal.ROUND_FLOOR);

  const rows: ScheduledPeriod[] = [];
  let outstanding = principal;

  for (let periodNumber = 1; periodNumber <= periods; periodNumber += 1) {
    const isFinalPeriod = periodNumber === periods;

    // The final period takes whatever is still outstanding -- which IS
    // P - (n-1)p, computed by subtraction rather than re-derived, so
    // proof step 1 holds by construction rather than by agreement between
    // two independent calculations.
    const principalPortion = isFinalPeriod ? outstanding : principalPerPeriod;
    const interestPortion = isFinalPeriod
      ? totalInterest.minus(interestPerPeriod.times(periods - 1))
      : interestPerPeriod;

    outstanding = outstanding.minus(principalPortion);

    rows.push({
      periodNumber,
      dueDate: addMonthsUtc(loan.startDate, periodNumber),
      principalPortion,
      interestPortion,
      closingBalance: outstanding,
    });
  }

  return rows;
}

/**
 * F-42 / AC-154: the current portion of a term loan is the principal
 * scheduled for repayment within twelve months of the reporting date; the
 * remainder is long-term.
 *
 * This is the function the Balance Sheet calls, and it is the reason the
 * loan register had to ship before the Balance Sheet rather than after it
 * (Document 6 §2.1a). Without it every term loan presents wholly as
 * long-term: current liabilities understated, current ratio overstated,
 * and nothing in the statement telling the reader.
 *
 * Which rows count:
 *
 *   dueDate <= asOfDate               already fallen due -- not outstanding.
 *   asOfDate < dueDate <= +12 months  CURRENT.
 *   dueDate > +12 months              LONG-TERM.
 *
 * The first line is the definition of `closingBalance`, read the other way
 * round: a row's closing balance is the principal still outstanding after
 * that period's payment, so the outstanding principal at any date is the
 * sum of the portions not yet due. `currentPortion + longTermPortion`
 * therefore equals the outstanding principal at that date exactly -- every
 * row is in exactly one of the three buckets, and the arithmetic is
 * addition of exact decimals with no rounding anywhere.
 *
 * The twelve-month horizon is INCLUSIVE of its end date and the reporting
 * date is EXCLUSIVE, which is the only combination that keeps the two
 * buckets a partition: a repayment due exactly twelve months out is due
 * within the next twelve months, and one due on the reporting date itself
 * is not still outstanding on it.
 */
export function splitCurrentLongTerm(
  rows: SplittablePeriod[],
  asOfDate: Date,
): CurrentLongTermSplit {
  const asOf = startOfUtcDay(asOfDate);
  const horizon = addMonthsUtc(asOf, 12);

  let currentPortion = new Decimal(0);
  let longTermPortion = new Decimal(0);

  for (const row of rows) {
    const dueDate = startOfUtcDay(row.dueDate);
    if (dueDate <= asOf) continue;
    if (dueDate <= horizon) {
      currentPortion = currentPortion.plus(row.principalPortion);
    } else {
      longTermPortion = longTermPortion.plus(row.principalPortion);
    }
  }

  return { currentPortion, longTermPortion };
}
