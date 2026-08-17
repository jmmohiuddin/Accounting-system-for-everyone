import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/errors/AppError.js';
import {
  generateSchedule,
  resolveTerm,
  type ScheduledDepreciation,
} from '../../../src/services/depreciation-service/schedule.js';

/**
 * The depreciation arithmetic (TRD §5.5, FR-112, FR-113), tested against
 * HAND-COMPUTED figures written in as literals — R-06 applied to a
 * schedule rather than to an entry.
 *
 * Every expected number in this file was worked out with a calculator from
 * the formula in §5.5 and is reproduced in a comment above the assertion.
 * That matters more here than almost anywhere else in the codebase: a
 * depreciation schedule is 60 or 240 rows of plausible-looking money, and
 * a wrong one is indistinguishable from a right one at a glance.
 */

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Every figure of one row as fixed-2dp strings — `Prisma.Decimal` is an
 * object and `toEqual` on two of them compares internal representation, so
 * an assertion could pass or fail for reasons unrelated to the number. */
function row(r: ScheduledDepreciation) {
  return {
    period: r.periodNumber,
    start: day(r.periodStart),
    end: day(r.periodEnd),
    opening: r.openingBookValue.toFixed(2),
    depreciation: r.depreciationAmount.toFixed(2),
    accumulated: r.accumulatedDepreciation.toFixed(2),
    closing: r.closingBookValue.toFixed(2),
  };
}

const JAN_2026 = new Date(Date.UTC(2026, 0, 1));

describe('resolveTerm (TR-DEP-02)', () => {
  it('no legal life at all is governed by the useful life', () => {
    expect(resolveTerm(60)).toEqual({ months: 60, governingLife: 'USEFUL' });
    expect(resolveTerm(60, null)).toEqual({ months: 60, governingLife: 'USEFUL' });
  });

  it('the SHORTER of the two governs, and says which', () => {
    expect(resolveTerm(240, 120)).toEqual({ months: 120, governingLife: 'LEGAL' });
    expect(resolveTerm(120, 240)).toEqual({ months: 120, governingLife: 'USEFUL' });
  });

  it('equal lives report EQUAL rather than arbitrarily picking one', () => {
    // Picking a side would state a fact the system does not have: when the
    // two are the same, neither governed over the other.
    expect(resolveTerm(120, 120)).toEqual({ months: 120, governingLife: 'EQUAL' });
  });
});

describe('generateSchedule — straight line', () => {
  it('divides evenly and lands exactly on zero', () => {
    const schedule = generateSchedule({
      cost: '60000.00',
      salvageValue: '0.00',
      usefulLifeMonths: 60,
      inServiceDate: new Date(Date.UTC(2026, 0, 15)),
      method: 'STRAIGHT_LINE',
    });

    // HAND-COMPUTED. (60,000.00 − 0.00) / 60 = 1,000.00 exactly, every
    // month. Book value walks 60,000 → 59,000 → … → 0.
    expect(schedule).toHaveLength(60);
    expect(row(schedule[0]!)).toEqual({
      period: 1,
      // Period 1 starts the day the asset ENTERED SERVICE, not the 1st —
      // the asset was not in service on the 1st, and a row claiming
      // otherwise would be a false statement printed on a schedule.
      start: '2026-01-15',
      end: '2026-01-31',
      opening: '60000.00',
      depreciation: '1000.00',
      accumulated: '1000.00',
      closing: '59000.00',
    });
    expect(row(schedule[1]!)).toEqual({
      period: 2,
      start: '2026-02-01',
      end: '2026-02-28',
      opening: '59000.00',
      depreciation: '1000.00',
      accumulated: '2000.00',
      closing: '58000.00',
    });
    expect(row(schedule[59]!)).toEqual({
      period: 60,
      start: '2030-12-01',
      end: '2030-12-31',
      opening: '1000.00',
      depreciation: '1000.00',
      accumulated: '60000.00',
      closing: '0.00',
    });
  });

  it('a residue that will not divide is absorbed ENTIRELY by the final period', () => {
    const schedule = generateSchedule({
      cost: '10000.00',
      salvageValue: '1000.00',
      usefulLifeMonths: 7,
      inServiceDate: JAN_2026,
      method: 'STRAIGHT_LINE',
    });

    // HAND-COMPUTED.
    //   depreciable cost = 10,000.00 − 1,000.00 = 9,000.00
    //   9,000.00 / 7     = 1,285.714285… → FLOOR to 1,285.71
    //   periods 1..6     = 1,285.71 each = 7,714.26
    //   period 7         = 9,000.00 − 7,714.26 = 1,285.74
    //
    // The final period is the LARGEST, never negative, and the sum is
    // exactly 9,000.00. That is what flooring buys: half-up would allocate
    // MORE than the exact share to each ordinary period, and over a long
    // life the final correction can go negative.
    expect(schedule.map((r) => r.depreciationAmount.toFixed(2))).toEqual([
      '1285.71',
      '1285.71',
      '1285.71',
      '1285.71',
      '1285.71',
      '1285.71',
      '1285.74',
    ]);
    expect(schedule[6]!.accumulatedDepreciation.toFixed(2)).toBe('9000.00');
    // Closing book value equals salvage EXACTLY, by subtraction rather than
    // by two calculations agreeing.
    expect(schedule[6]!.closingBookValue.toFixed(2)).toBe('1000.00');
  });
});

describe('generateSchedule — double declining (§5.5, FR-113 true-up)', () => {
  /**
   * THE canonical case, computed by hand, every row.
   *
   *   cost 10,000.00, salvage 1,000.00, 12 months
   *   rate = 2 / 12 = 0.16666…, applied to the DECLINING book value
   *   (never to depreciable cost — salvage does not enter the ordinary
   *   periods at all under this method, which is the part most often got
   *   wrong)
   *
   *   p1  10,000.00 × 1/6 = 1,666.6667 → 1,666.66   closing 8,333.34
   *   p2   8,333.34 × 1/6 = 1,388.89   → 1,388.89   closing 6,944.45
   *   p3   6,944.45 × 1/6 = 1,157.4083 → 1,157.40   closing 5,787.05
   *   p4   5,787.05 × 1/6 =   964.5083 →   964.50   closing 4,822.55
   *   p5   4,822.55 × 1/6 =   803.7583 →   803.75   closing 4,018.80
   *   p6   4,018.80 × 1/6 =   669.80   →   669.80   closing 3,349.00
   *   p7   3,349.00 × 1/6 =   558.1667 →   558.16   closing 2,790.84
   *   p8   2,790.84 × 1/6 =   465.14   →   465.14   closing 2,325.70
   *   p9   2,325.70 × 1/6 =   387.6167 →   387.61   closing 1,938.09
   *   p10  1,938.09 × 1/6 =   323.015  →   323.01   closing 1,615.08
   *   p11  1,615.08 × 1/6 =   269.18   →   269.18   closing 1,345.90
   *   p12  TRUE-UP: 1,345.90 − 1,000.00 = 345.90    closing 1,000.00
   *
   * Pure DDB is asymptotic — `opening × 2/n` never reaches zero — so
   * without the final-period true-up the book value would approach salvage
   * and never arrive. 345.90 is not what the formula gives for period 12
   * (that would be 224.31); it is what makes the closing value land on
   * salvage EXACTLY.
   */
  const schedule = generateSchedule({
    cost: '10000.00',
    salvageValue: '1000.00',
    usefulLifeMonths: 12,
    inServiceDate: JAN_2026,
    method: 'DOUBLE_DECLINING',
  });

  it('every ordinary period is opening book value × 2/n, floored to the paisa', () => {
    expect(schedule.map((r) => r.depreciationAmount.toFixed(2))).toEqual([
      '1666.66',
      '1388.89',
      '1157.40',
      '964.50',
      '803.75',
      '669.80',
      '558.16',
      '465.14',
      '387.61',
      '323.01',
      '269.18',
      '345.90',
    ]);
  });

  it('the FINAL period is trued up so closing book value equals salvage exactly', () => {
    const final = schedule[11]!;
    expect(final.openingBookValue.toFixed(2)).toBe('1345.90');
    // 1,345.90 − 1,000.00 = 345.90, which is MORE than the formula's own
    // 1,345.90 × 1/6 = 224.31. The excess is the true-up.
    expect(final.depreciationAmount.toFixed(2)).toBe('345.90');
    expect(final.closingBookValue.toFixed(2)).toBe('1000.00');
    expect(final.accumulatedDepreciation.toFixed(2)).toBe('9000.00');
  });

  it('front-loads: the first month takes more than four times the last ordinary one', () => {
    // The property that distinguishes this method from straight line, and
    // therefore the property a reader would notice was missing if the
    // implementation had quietly fallen back.
    expect(schedule[0]!.depreciationAmount.greaterThan(schedule[10]!.depreciationAmount)).toBe(
      true,
    );
    expect(
      schedule[0]!.depreciationAmount.dividedBy(schedule[10]!.depreciationAmount).greaterThan(4),
    ).toBe(true);
  });

  it('TR-DEP-01: the ceiling clamps the moment salvage is reached, and every later period is zero', () => {
    // cost 1,000.00, salvage 900.00, 12 months. Depreciable cost is only
    // 100.00, but the DDB formula wants 1,000.00 × 1/6 = 166.66 in the
    // first month alone — MORE than there is room for.
    const clamped = generateSchedule({
      cost: '1000.00',
      salvageValue: '900.00',
      usefulLifeMonths: 12,
      inServiceDate: JAN_2026,
      method: 'DOUBLE_DECLINING',
    });

    // HAND-COMPUTED. Period 1 takes the whole 100.00 of room and no more;
    // periods 2..12 have nothing left and take 0.00 each. Accumulated
    // depreciation stops at exactly `cost − salvage`, which is the ceiling
    // INV-13 verifies — enforced here BY CONSTRUCTION, not checked
    // afterwards.
    expect(clamped[0]!.depreciationAmount.toFixed(2)).toBe('100.00');
    expect(clamped[0]!.closingBookValue.toFixed(2)).toBe('900.00');
    expect(clamped.slice(1).every((r) => r.depreciationAmount.isZero())).toBe(true);
    expect(clamped[11]!.accumulatedDepreciation.toFixed(2)).toBe('100.00');
    expect(clamped[11]!.closingBookValue.toFixed(2)).toBe('900.00');
  });
});

describe('generateSchedule — units of production', () => {
  it('is the per-unit rate times the units planned for the period', () => {
    const schedule = generateSchedule({
      cost: '50000.00',
      salvageValue: '5000.00',
      usefulLifeMonths: 6,
      inServiceDate: JAN_2026,
      method: 'UNITS_OF_PRODUCTION',
      totalExpectedUnits: '90000',
    });

    // HAND-COMPUTED.
    //   depreciable cost = 50,000.00 − 5,000.00 = 45,000.00
    //   per unit         = 45,000.00 / 90,000 = 0.50
    //   planned units    = 90,000 / 6 = 15,000 a month
    //   per period       = 0.50 × 15,000 = 7,500.00
    expect(schedule).toHaveLength(6);
    expect(schedule.map((r) => r.depreciationAmount.toFixed(2))).toEqual([
      '7500.00',
      '7500.00',
      '7500.00',
      '7500.00',
      '7500.00',
      '7500.00',
    ]);
    // The units the amount was derived FROM are recorded on the row. Without
    // them the figure states a number it cannot justify.
    expect(schedule.map((r) => r.unitsThisPeriod?.toString())).toEqual([
      '15000',
      '15000',
      '15000',
      '15000',
      '15000',
      '15000',
    ]);
    expect(schedule[5]!.closingBookValue.toFixed(2)).toBe('5000.00');
  });

  it('the per-unit RATE is not rounded before it is multiplied', () => {
    // 10,000.00 over 3,000 units is 3.33333… per unit. Rounding the rate to
    // 3.33 first and then multiplying by 1,000 units gives 3,330.00 —
    // 3.33 short of the 3,333.33 the specification's formula produces, and
    // the error grows with the unit count.
    const schedule = generateSchedule({
      cost: '10000.00',
      salvageValue: '0.00',
      usefulLifeMonths: 3,
      inServiceDate: JAN_2026,
      method: 'UNITS_OF_PRODUCTION',
      totalExpectedUnits: '3000',
    });

    expect(schedule[0]!.depreciationAmount.toFixed(2)).toBe('3333.33');
    expect(schedule[1]!.depreciationAmount.toFixed(2)).toBe('3333.33');
    // The final period absorbs the residue: 10,000.00 − 6,666.66 = 3,333.34.
    expect(schedule[2]!.depreciationAmount.toFixed(2)).toBe('3333.34');
    expect(schedule[2]!.closingBookValue.toFixed(2)).toBe('0.00');
  });

  it('rejects a method that divides by a unit count it has not got', () => {
    expect(() =>
      generateSchedule({
        cost: '1000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 12,
        inServiceDate: JAN_2026,
        method: 'UNITS_OF_PRODUCTION',
      }),
    ).toThrow(ValidationError);
  });
});

describe('generateSchedule — NONE', () => {
  it('produces no rows at all', () => {
    // Not an empty schedule with zero amounts — NO schedule. An asset with
    // no rows posts nothing, forever, which is exactly right for land and
    // for an asset acquired before this module existed.
    expect(
      generateSchedule({
        cost: '1000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 12,
        inServiceDate: JAN_2026,
        method: 'NONE',
      }),
    ).toEqual([]);
  });
});

describe('generateSchedule — intangibles (TR-DEP-02)', () => {
  it('amortizes over the SHORTER life and stamps which one governed on every row', () => {
    const schedule = generateSchedule({
      cost: '12000.00',
      salvageValue: '0.00',
      usefulLifeMonths: 120,
      legalLifeMonths: 60,
      inServiceDate: JAN_2026,
      method: 'STRAIGHT_LINE',
    });

    // HAND-COMPUTED. The legal life is shorter, so the term is 60 months
    // and 12,000.00 / 60 = 200.00 a month — not the 100.00 a 120-month
    // useful life would have given.
    expect(schedule).toHaveLength(60);
    expect(schedule[0]!.depreciationAmount.toFixed(2)).toBe('200.00');
    expect(schedule.every((r) => r.governingLife === 'LEGAL')).toBe(true);
    expect(schedule[59]!.closingBookValue.toFixed(2)).toBe('0.00');
  });

  it('a longer legal life leaves the useful life governing', () => {
    const schedule = generateSchedule({
      cost: '12000.00',
      salvageValue: '0.00',
      usefulLifeMonths: 60,
      legalLifeMonths: 120,
      inServiceDate: JAN_2026,
      method: 'STRAIGHT_LINE',
    });

    expect(schedule).toHaveLength(60);
    expect(schedule[0]!.governingLife).toBe('USEFUL');
  });
});

describe('generateSchedule — the invariants that hold for every method', () => {
  const cases = [
    {
      label: 'straight line, awkward figures',
      terms: {
        cost: '7777.77',
        salvageValue: '333.33',
        usefulLifeMonths: 13,
        method: 'STRAIGHT_LINE' as const,
      },
    },
    {
      label: 'double declining, awkward figures',
      terms: {
        cost: '7777.77',
        salvageValue: '333.33',
        usefulLifeMonths: 13,
        method: 'DOUBLE_DECLINING' as const,
      },
    },
    {
      label: 'units of production, awkward figures',
      terms: {
        cost: '7777.77',
        salvageValue: '333.33',
        usefulLifeMonths: 13,
        method: 'UNITS_OF_PRODUCTION' as const,
        totalExpectedUnits: '4321',
      },
    },
    {
      label: 'salvage equal to cost — nothing to depreciate at all',
      terms: {
        cost: '5000.00',
        salvageValue: '5000.00',
        usefulLifeMonths: 12,
        method: 'STRAIGHT_LINE' as const,
      },
    },
    {
      label: 'a single-month life',
      terms: {
        cost: '999.99',
        salvageValue: '0.00',
        usefulLifeMonths: 1,
        method: 'DOUBLE_DECLINING' as const,
      },
    },
  ];

  for (const { label, terms } of cases) {
    describe(label, () => {
      const schedule = generateSchedule({ ...terms, inServiceDate: JAN_2026 });
      const cost = new Prisma.Decimal(terms.cost);
      const salvage = new Prisma.Decimal(terms.salvageValue);

      it('never depreciates more than cost − salvage (TR-DEP-01 / INV-13)', () => {
        const total = schedule.reduce(
          (sum, r) => sum.plus(r.depreciationAmount),
          new Prisma.Decimal(0),
        );
        expect(total.greaterThan(cost.minus(salvage))).toBe(false);
      });

      it('lands EXACTLY on salvage', () => {
        expect(schedule[schedule.length - 1]!.closingBookValue.toFixed(2)).toBe(salvage.toFixed(2));
      });

      it('never depreciates a negative amount', () => {
        expect(schedule.every((r) => !r.depreciationAmount.isNegative())).toBe(true);
      });

      it('each row closes at opening minus depreciation, with no gaps between rows', () => {
        // The identity the database CHECK constraint also enforces, checked
        // here so a generator bug fails in a readable place rather than as a
        // constraint violation three layers down.
        let expectedOpening = cost;
        for (const r of schedule) {
          expect(r.openingBookValue.toFixed(2)).toBe(expectedOpening.toFixed(2));
          expect(r.closingBookValue.toFixed(2)).toBe(
            r.openingBookValue.minus(r.depreciationAmount).toFixed(2),
          );
          expectedOpening = r.closingBookValue;
        }
      });

      it('accumulated depreciation is the running sum, row by row', () => {
        let running = new Prisma.Decimal(0);
        for (const r of schedule) {
          running = running.plus(r.depreciationAmount);
          expect(r.accumulatedDepreciation.toFixed(2)).toBe(running.toFixed(2));
        }
      });

      it('periods are consecutive calendar months with no skips', () => {
        for (let i = 0; i < schedule.length; i += 1) {
          expect(schedule[i]!.periodNumber).toBe(i + 1);
          const end = schedule[i]!.periodEnd;
          // Day 0 of the next month IS this month's last day, so a correct
          // period end is always the last day of its own month.
          const lastDayOfThatMonth = new Date(
            Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0),
          );
          expect(day(end)).toBe(day(lastDayOfThatMonth));
        }
      });
    });
  }
});

describe('generateSchedule — the guards', () => {
  it('rejects a cost of zero', () => {
    expect(() =>
      generateSchedule({
        cost: '0.00',
        salvageValue: '0.00',
        usefulLifeMonths: 12,
        inServiceDate: JAN_2026,
        method: 'STRAIGHT_LINE',
      }),
    ).toThrow(ValidationError);
  });

  it('rejects a salvage value above cost — depreciable cost would be negative', () => {
    expect(() =>
      generateSchedule({
        cost: '1000.00',
        salvageValue: '2000.00',
        usefulLifeMonths: 12,
        inServiceDate: JAN_2026,
        method: 'STRAIGHT_LINE',
      }),
    ).toThrow(ValidationError);
  });

  it('rejects a life of zero months — the straight-line formula divides by it', () => {
    expect(() =>
      generateSchedule({
        cost: '1000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 0,
        inServiceDate: JAN_2026,
        method: 'STRAIGHT_LINE',
      }),
    ).toThrow(ValidationError);
  });

  it('rejects a fractional life — the schedule is month-granular by construction', () => {
    expect(() =>
      generateSchedule({
        cost: '1000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 12.5,
        inServiceDate: JAN_2026,
        method: 'STRAIGHT_LINE',
      }),
    ).toThrow(ValidationError);
  });
});

describe('generateSchedule — month arithmetic', () => {
  it('an asset in service on the 31st does not skip February', () => {
    // `setUTCMonth` rolls 31 Jan + 1 month over to 3 March, and a schedule
    // that skips February is wrong in a way nobody reads a date column
    // closely enough to notice. Period ends are computed from the ORIGINAL
    // in-service date and an absolute period number, never iteratively.
    const schedule = generateSchedule({
      cost: '400.00',
      salvageValue: '0.00',
      usefulLifeMonths: 4,
      inServiceDate: new Date(Date.UTC(2026, 0, 31)),
      method: 'STRAIGHT_LINE',
    });

    expect(schedule.map((r) => day(r.periodEnd))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  it('a leap February gets its 29th', () => {
    const schedule = generateSchedule({
      cost: '200.00',
      salvageValue: '0.00',
      usefulLifeMonths: 2,
      inServiceDate: new Date(Date.UTC(2028, 0, 10)),
      method: 'STRAIGHT_LINE',
    });

    expect(day(schedule[1]!.periodEnd)).toBe('2028-02-29');
  });
});
