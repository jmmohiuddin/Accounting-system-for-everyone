import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  amountsPerPeriod,
  splitOverPeriods,
} from '../../../src/services/adjustment-service/rounding.js';

/**
 * F-43/F-44's division, tested against hand-computed figures. No database
 * — the split is exact-decimal arithmetic over two inputs, exactly like
 * the Equity Engine's own rounding suite.
 *
 * The property that actually matters, and the one every case below
 * re-checks, is the one from the module's correctness proof: the periods
 * must sum to EXACTLY the total. A schedule that sums to 999.99 leaves a
 * paisa of a prepaid asset stranded on the balance sheet forever.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

describe('splitOverPeriods (F-43 / F-44)', () => {
  it('divides evenly when it divides evenly — 1200.00 over 12 is 100.00 each, no residual', () => {
    const split = splitOverPeriods('1200.00', 12);

    expect(split.perPeriod.toFixed(2)).toBe('100.00');
    expect(split.finalPeriod.toFixed(2)).toBe('100.00');
    expect(split.residual.toFixed(2)).toBe('0.00');
  });

  // The case the whole module exists for. 1000.00 / 3 = 333.333... which
  // is not a payable amount of money in any currency. Hand-computed:
  //   T = 100000 paisa, N = 3
  //   q = floor(100000 / 3) = 33333 paisa = 333.33
  //   r = 100000 - (33333 * 3) = 100000 - 99999 = 1 paisa = 0.01
  // so the schedule is 333.33, 333.33, 333.34 — and the LAST period
  // carries the residual, deliberately, because it is the one that must
  // close the prepaid asset to exactly zero.
  it('floors each period and puts the whole residual in the LAST one — 1000.00 over 3', () => {
    const split = splitOverPeriods('1000.00', 3);

    expect(split.perPeriod.toFixed(2)).toBe('333.33');
    expect(split.residual.toFixed(2)).toBe('0.01');
    expect(split.finalPeriod.toFixed(2)).toBe('333.34');

    const amounts = amountsPerPeriod('1000.00', 3);
    expect(amounts.map((a) => a.toFixed(2))).toEqual(['333.33', '333.33', '333.34']);

    const sum = amounts.reduce((total, amount) => total.plus(amount), d('0'));
    expect(sum.toFixed(2)).toBe('1000.00');
    expect(sum.equals(d('1000.00'))).toBe(true);
  });

  it('never leaves a residual as large as one paisa per period — 100.00 over 7', () => {
    // T = 10000 paisa, N = 7. q = floor(10000/7) = 1428 paisa = 14.28.
    // r = 10000 - 9996 = 4 paisa = 0.04, which is < 7 paisa as the proof
    // requires, so the last period is 14.32.
    const split = splitOverPeriods('100.00', 7);

    expect(split.perPeriod.toFixed(2)).toBe('14.28');
    expect(split.residual.toFixed(2)).toBe('0.04');
    expect(split.finalPeriod.toFixed(2)).toBe('14.32');
    expect(split.residual.lessThan(d('0.07'))).toBe(true);
  });

  it('a one-period schedule is the whole amount, with nothing left over', () => {
    const amounts = amountsPerPeriod('7.77', 1);
    expect(amounts.map((a) => a.toFixed(2))).toEqual(['7.77']);
  });

  it('sums to the total exactly for every amount/period combination in a wide sweep', () => {
    // The proof says this holds for every integer T and every N >= 1. A
    // sweep is not what makes it true, but it is what would catch a
    // regression in the implementation of it.
    for (let paisa = 1; paisa <= 400; paisa += 7) {
      const total = d(paisa.toString()).dividedBy(100).toDecimalPlaces(2);
      for (let periods = 1; periods <= 13; periods += 1) {
        const amounts = amountsPerPeriod(total, periods);
        expect(amounts).toHaveLength(periods);

        const sum = amounts.reduce((running, amount) => running.plus(amount), d('0'));
        expect(sum.toFixed(2)).toBe(total.toFixed(2));

        // No period is ever negative, and every period except the last is
        // identical — the residual is placed, never spread.
        for (const amount of amounts) {
          expect(amount.isNegative()).toBe(false);
        }
        for (let i = 0; i < periods - 1; i += 1) {
          expect(amounts[i]!.equals(amounts[0]!)).toBe(true);
        }
      }
    }
  });

  /**
   * Each rejected value asserted on the guard's own message, including the
   * value it received.
   *
   * A bare `.toThrow()` here passes on any throw at all — including a
   * `RangeError` or a `TypeError` raised by the division further down, which
   * is exactly what would happen if this guard were removed. That failure
   * mode is indistinguishable from the guard working, and this function
   * splits money across periods, so a silently-absent guard produces wrong
   * amounts rather than a crash.
   */
  it.each([
    ['zero periods', 0],
    ['a negative count', -3],
    ['a fractional count', 2.5],
  ])('rejects %s as a period count, naming the value it got', (_label, periodCount) => {
    expect(() => splitOverPeriods('100.00', periodCount)).toThrow(
      new RegExp(`periodCount must be a positive integer; received ${periodCount}`),
    );
  });
});
