import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

export interface PeriodSplit {
  /** What every period except the last receives -- the amount floored to
   * the paisa. Identical for all of them by construction, never rounded
   * independently period by period. */
  perPeriod: Prisma.Decimal;
  /** `perPeriod` plus the whole residual. Always >= perPeriod, and always
   * less than perPeriod + periodCount paisa (see the proof below). */
  finalPeriod: Prisma.Decimal;
  /** Always >= 0 and strictly less than `periodCount` paisa. Deliberately
   * placed in the LAST period rather than spread or dropped -- see below. */
  residual: Prisma.Decimal;
}

/**
 * F-43 (prepaid release per period) and F-44 (deferred revenue recognition
 * per period) are the same arithmetic: `amount / periods covered`. This is
 * the one place that division happens, for both.
 *
 * Same discipline every division of money in this codebase follows (see
 * also loan-service/schedule.ts): every share is rounded DOWN (floored) to
 * the nearest paisa, and the residual that leaves over is placed somewhere
 * DELIBERATE rather than allowed to float. Here it goes into the LAST
 * period, and the reason is specific to what a schedule is for: the last
 * release is the one that must close the prepaid asset (or the
 * unearned-revenue liability) to EXACTLY zero.
 * A residual placed anywhere else, or spread a paisa at a time, would
 * leave the register and the ledger disagreeing right up until the final
 * period and then disagreeing permanently by whatever was dropped.
 *
 * Correctness proof (why the periods always sum to exactly the total, and
 * why the residual is always non-negative and smaller than one period):
 *
 *   `total` is stored as NUMERIC(18,2) and is therefore an exact multiple
 *   of 0.01 (Architecture AR-07: currency, never a fraction of a paisa).
 *   Write T for the total measured in whole paisa, so T is an integer, and
 *   let N = periodCount, an integer >= 1.
 *
 *   perPeriod = floor(T / N) paisa. Call it q. By the division algorithm
 *   there is exactly one pair (q, r) with
 *
 *       T = q*N + r      and      0 <= r < N
 *
 *   so residual r is non-negative and strictly less than N paisa -- i.e.
 *   never as much as one extra paisa per period, which is the tightest
 *   bound this shape of split can have.
 *
 *   The schedule is q for each of periods 1..N-1 and (q + r) for period N.
 *   Its sum is
 *
 *       (N-1)*q + (q + r) = N*q + r = T
 *
 *   exactly, with no rounding step applied after the fact -- the equality
 *   is the division algorithm itself, not an approximation. Because
 *   ROUND_FLOOR is applied to a non-negative amount, q is also >= 0, so no
 *   period is ever negative and no period ever exceeds
 *   q + N paisa. Amounts here are always positive (both callers reject a
 *   non-positive total before reaching this function), so the "floor vs.
 *   toward-zero" distinction that matters for the Equity Engine's loss
 *   case cannot arise: for a positive T the two agree.
 *
 *   Worked example, the one this codebase tests: 1000.00 over 3 periods.
 *   T = 100000 paisa, N = 3, q = floor(100000/3) = 33333 paisa = 333.33,
 *   r = 100000 - 99999 = 1 paisa = 0.01. Schedule: 333.33, 333.33, 333.34.
 *   Sum = 1000.00, exactly, and the third release is the one that empties
 *   the account.
 *
 * A pure function with no database access, exactly like the Equity
 * Engine's splitter, so it is fully unit-testable on its own.
 */
export function splitOverPeriods(
  totalAmount: Prisma.Decimal | string | number,
  periodCount: number,
): PeriodSplit {
  if (!Number.isInteger(periodCount) || periodCount < 1) {
    throw new Error(`periodCount must be a positive integer; received ${periodCount}`);
  }

  const total = totalAmount instanceof Decimal ? totalAmount : new Decimal(totalAmount);
  const perPeriod = total.dividedBy(periodCount).toDecimalPlaces(2, Decimal.ROUND_FLOOR);
  const residual = total.minus(perPeriod.times(periodCount));

  return { perPeriod, finalPeriod: perPeriod.plus(residual), residual };
}

/**
 * The same split expanded into one amount per period, in period order --
 * the shape a schedule generator actually writes. Guaranteed by the proof
 * above to sum to `totalAmount` exactly.
 */
export function amountsPerPeriod(
  totalAmount: Prisma.Decimal | string | number,
  periodCount: number,
): Prisma.Decimal[] {
  const { perPeriod, finalPeriod } = splitOverPeriods(totalAmount, periodCount);
  return Array.from({ length: periodCount }, (_, index) =>
    index === periodCount - 1 ? finalPeriod : perPeriod,
  );
}
