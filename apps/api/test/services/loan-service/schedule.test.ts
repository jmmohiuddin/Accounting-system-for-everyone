import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  addMonthsUtc,
  generateSchedule,
  splitCurrentLongTerm,
} from '../../../src/services/loan-service/schedule.js';
import { ValidationError } from '../../../src/errors/AppError.js';

const { Decimal } = Prisma;

function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sum(values: Prisma.Decimal[]): Prisma.Decimal {
  return values.reduce((total, value) => total.plus(value), new Decimal(0));
}

/**
 * The loan schedule's arithmetic, tested with no database at all -- the
 * same reasoning as close-service/closing-entries.pure.test.ts: this is
 * exact-decimal arithmetic over its inputs, so it deserves to be provable
 * on its own rather than only through a service that also touches a ledger.
 */
describe('generateSchedule (F-45)', () => {
  describe('a term that divides evenly', () => {
    // 240,000.00 at 12% p.a. over 24 months.
    //   Total interest = 240000 x 0.12 x 24/12 = 57,600.00
    //   Per period      = 57600 / 24            =  2,400.00
    //   Principal       = 240000 / 24           = 10,000.00
    const schedule = generateSchedule({
      principal: '240000.00',
      interestRate: '0.12',
      startDate: utc('2026-01-15'),
      termMonths: 24,
    });

    it('gives every period an identical portion, with no residual anywhere', () => {
      expect(schedule).toHaveLength(24);
      for (const period of schedule) {
        expect(period.principalPortion.toFixed(2)).toBe('10000.00');
        expect(period.interestPortion.toFixed(2)).toBe('2400.00');
      }
    });

    it('sums to the principal and to the total interest exactly', () => {
      expect(sum(schedule.map((p) => p.principalPortion)).toFixed(2)).toBe('240000.00');
      expect(sum(schedule.map((p) => p.interestPortion)).toFixed(2)).toBe('57600.00');
    });

    it('closes at exactly 0.00', () => {
      expect(schedule.at(-1)!.closingBalance.toFixed(2)).toBe('0.00');
    });
  });

  describe('a term that does NOT divide evenly (the case the rounding proof exists for)', () => {
    // 500,000.00 at 9% p.a. over 18 months -- deliberately chosen so that
    // NEITHER the principal nor an even-looking division comes out exact.
    //   Total interest      = 500000 x 0.09 x 18/12 = 67,500.00
    //   Interest per period = 67500 / 18            =  3,750.00 (exact)
    //   Principal per period = floor2(500000 / 18)  = 27,777.77
    //     (500000 / 18 = 27,777.7777... -> floored)
    //   17 ordinary periods  = 17 x 27,777.77       = 472,222.09
    //   Final period         = 500000 - 472,222.09  = 27,777.91
    //   Residual absorbed    = 27,777.91 - 27,777.77 =      0.14
    const schedule = generateSchedule({
      principal: '500000.00',
      interestRate: '0.09',
      startDate: utc('2026-01-31'),
      termMonths: 18,
    });

    it('floors every ordinary period to the paisa', () => {
      for (const period of schedule.slice(0, 17)) {
        expect(period.principalPortion.toFixed(2)).toBe('27777.77');
      }
    });

    it('places the entire residual in the final period, and nowhere else', () => {
      const final = schedule.at(-1)!;
      expect(final.principalPortion.toFixed(2)).toBe('27777.91');
      // Proof step 3: 0 <= residual < 0.01 * n. Here 0.14 < 0.18.
      const residual = final.principalPortion.minus('27777.77');
      expect(residual.toFixed(2)).toBe('0.14');
      expect(residual.greaterThanOrEqualTo(0)).toBe(true);
      expect(residual.lessThan(new Decimal('0.01').times(18))).toBe(true);
    });

    it('sums the principal portions to EXACTLY the loan principal', () => {
      expect(sum(schedule.map((p) => p.principalPortion)).toFixed(2)).toBe('500000.00');
    });

    it("closes the final period's balance at exactly 0.00", () => {
      expect(schedule.at(-1)!.closingBalance.toFixed(2)).toBe('0.00');
    });

    it('carries the closing balance down correctly at every step', () => {
      let outstanding = new Decimal('500000.00');
      for (const period of schedule) {
        outstanding = outstanding.minus(period.principalPortion);
        expect(period.closingBalance.toFixed(2)).toBe(outstanding.toFixed(2));
      }
      // Spot-checks against hand arithmetic.
      expect(schedule[0]!.closingBalance.toFixed(2)).toBe('472222.23');
      expect(schedule[10]!.closingBalance.toFixed(2)).toBe('194444.53');
      expect(schedule[16]!.closingBalance.toFixed(2)).toBe('27777.91');
    });

    it('never schedules a zero or negative principal portion (proof step 4)', () => {
      for (const period of schedule) {
        expect(period.principalPortion.greaterThan(0)).toBe(true);
      }
      // The final period is always the LARGEST, never a negative correction.
      const final = schedule.at(-1)!;
      for (const period of schedule.slice(0, -1)) {
        expect(final.principalPortion.greaterThanOrEqualTo(period.principalPortion)).toBe(true);
      }
    });
  });

  it('sums exactly for a spread of awkward principal/term combinations', () => {
    const cases: { principal: string; termMonths: number; interestRate: string }[] = [
      { principal: '100000.00', termMonths: 7, interestRate: '0.10' },
      { principal: '1.00', termMonths: 3, interestRate: '0.055' },
      { principal: '99999.99', termMonths: 13, interestRate: '0.1725' },
      { principal: '333333.33', termMonths: 60, interestRate: '0.0999' },
      { principal: '7.77', termMonths: 11, interestRate: '0.20' },
    ];

    for (const testCase of cases) {
      const schedule = generateSchedule({ ...testCase, startDate: utc('2026-03-31') });
      const principalTotal = sum(schedule.map((p) => p.principalPortion));
      const interestTotal = sum(schedule.map((p) => p.interestPortion));

      expect(principalTotal.toFixed(2)).toBe(new Decimal(testCase.principal).toFixed(2));
      expect(schedule.at(-1)!.closingBalance.toFixed(2)).toBe('0.00');
      // The interest total is itself floor2(P x r x n / 12), so this
      // re-derives it independently of how the periods were built.
      expect(interestTotal.toFixed(2)).toBe(
        new Decimal(testCase.principal)
          .times(testCase.interestRate)
          .times(testCase.termMonths)
          .dividedBy(12)
          .toDecimalPlaces(2, Decimal.ROUND_FLOOR)
          .toFixed(2),
      );
    }
  });

  it('gives every period 0.00 interest on an interest-free loan', () => {
    const schedule = generateSchedule({
      principal: '12000.00',
      interestRate: '0',
      startDate: utc('2026-01-01'),
      termMonths: 12,
    });
    for (const period of schedule) {
      expect(period.interestPortion.toFixed(2)).toBe('0.00');
    }
    expect(sum(schedule.map((p) => p.principalPortion)).toFixed(2)).toBe('12000.00');
  });

  it('gives the whole principal to the final period when it is smaller than one paisa per period', () => {
    // 0.05 over 12 months: floor2(0.05/12) = 0.00, so the ordinary periods
    // schedule nothing and the final one takes everything. Still sums
    // exactly, still closes at 0.00 -- proof step 4's edge case.
    const schedule = generateSchedule({
      principal: '0.05',
      interestRate: '0.10',
      startDate: utc('2026-01-01'),
      termMonths: 12,
    });
    for (const period of schedule.slice(0, 11)) {
      expect(period.principalPortion.toFixed(2)).toBe('0.00');
    }
    expect(schedule.at(-1)!.principalPortion.toFixed(2)).toBe('0.05');
    expect(schedule.at(-1)!.closingBalance.toFixed(2)).toBe('0.00');
  });

  it('rejects terms that cannot produce a schedule', () => {
    const base = { principal: '1000.00', interestRate: '0.10', startDate: utc('2026-01-01') };
    expect(() => generateSchedule({ ...base, termMonths: 0 })).toThrow(ValidationError);
    expect(() => generateSchedule({ ...base, termMonths: 1.5 })).toThrow(ValidationError);
    expect(() => generateSchedule({ ...base, principal: '0.00', termMonths: 12 })).toThrow(
      ValidationError,
    );
    expect(() => generateSchedule({ ...base, interestRate: '-0.01', termMonths: 12 })).toThrow(
      ValidationError,
    );
  });
});

describe('addMonthsUtc (due dates)', () => {
  it('clamps to the last day of a shorter month instead of rolling over', () => {
    expect(iso(addMonthsUtc(utc('2026-01-31'), 1))).toBe('2026-02-28');
    expect(iso(addMonthsUtc(utc('2026-01-31'), 3))).toBe('2026-04-30');
    expect(iso(addMonthsUtc(utc('2024-01-31'), 1))).toBe('2024-02-29');
  });

  it('does not drift: every due date comes from the START date, not the previous one', () => {
    const schedule = generateSchedule({
      principal: '30000.00',
      interestRate: '0.12',
      startDate: utc('2026-01-31'),
      termMonths: 4,
    });
    // Month-on-month from the previous due date would give 28 Feb, 28 Mar,
    // 28 Apr, 28 May -- permanently losing the 31st after the first clamp.
    expect(schedule.map((p) => iso(p.dueDate))).toEqual([
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
  });

  it('crosses a year boundary', () => {
    expect(iso(addMonthsUtc(utc('2026-11-30'), 3))).toBe('2027-02-28');
    expect(iso(addMonthsUtc(utc('2026-06-30'), 12))).toBe('2027-06-30');
  });
});

describe('splitCurrentLongTerm (F-42, AC-154)', () => {
  // The same 500,000.00 / 9% / 18-month loan starting 31 Jan 2026 used
  // above, so every figure below is checkable against that schedule:
  // 17 periods of 27,777.77 and a final of 27,777.91, due on the last day
  // of each month from 28 Feb 2026 through 31 Jul 2027.
  const schedule = generateSchedule({
    principal: '500000.00',
    interestRate: '0.09',
    startDate: utc('2026-01-31'),
    termMonths: 18,
  });

  function splitAt(dateOnly: string) {
    const { currentPortion, longTermPortion } = splitCurrentLongTerm(schedule, utc(dateOnly));
    return {
      current: currentPortion.toFixed(2),
      longTerm: longTermPortion.toFixed(2),
      total: currentPortion.plus(longTermPortion).toFixed(2),
    };
  }

  it('at drawdown, splits the first twelve repayments out as current', () => {
    // Horizon 31 Jan 2027 -> periods 1..12 (28 Feb 2026 .. 31 Jan 2027).
    //   current  = 12 x 27,777.77 = 333,333.24
    //   longTerm = 5 x 27,777.77 + 27,777.91 = 166,666.76
    expect(splitAt('2026-01-31')).toEqual({
      current: '333333.24',
      longTerm: '166666.76',
      total: '500000.00',
    });
  });

  it('mid-life, both portions are non-zero and sum to the outstanding principal', () => {
    // As of 30 Jun 2026, periods 1..5 have fallen due. Horizon 30 Jun 2027
    // -> periods 6..17 current (12 x 27,777.77), period 18 long-term.
    expect(splitAt('2026-06-30')).toEqual({
      current: '333333.24',
      longTerm: '27777.91',
      total: '361111.15',
    });
    // The total must be the closing balance of the last period already due
    // (period 5) -- the two views of "outstanding principal" agreeing.
    expect(schedule[4]!.closingBalance.toFixed(2)).toBe('361111.15');
  });

  it('once the whole remaining term fits inside twelve months, long-term is exactly 0.00', () => {
    // As of 31 Dec 2026, periods 1..11 have fallen due and the last
    // repayment (31 Jul 2027) is inside the horizon (31 Dec 2027).
    expect(splitAt('2026-12-31')).toEqual({
      current: '194444.53',
      longTerm: '0.00',
      total: '194444.53',
    });
    expect(schedule[10]!.closingBalance.toFixed(2)).toBe('194444.53');
  });

  it('counts a repayment falling exactly on the twelve-month horizon as CURRENT', () => {
    // As of 31 Jul 2026 the horizon is 31 Jul 2027 -- period 18's own due
    // date. Inclusive, so nothing is long-term.
    expect(splitAt('2026-07-31')).toEqual({
      current: '333333.38',
      longTerm: '0.00',
      total: '333333.38',
    });
    expect(schedule[5]!.closingBalance.toFixed(2)).toBe('333333.38');
  });

  it('treats a repayment due exactly ON the reporting date as no longer outstanding', () => {
    // 28 Feb 2026 is period 1's due date: it drops out of the total.
    const onDueDate = splitAt('2026-02-28');
    expect(onDueDate.total).toBe('472222.23');
    expect(schedule[0]!.closingBalance.toFixed(2)).toBe('472222.23');
    // One day earlier it is still outstanding.
    const dayBefore = splitAt('2026-02-27');
    expect(dayBefore.total).toBe('500000.00');
    // The CURRENT portion is unchanged across the two dates -- both windows
    // hold exactly twelve ordinary repayments, because the horizon rolls
    // forward with the reporting date. The repayment that fell due comes
    // out of the LONG-TERM half, which is the correct behaviour and not an
    // obvious one: a month passing moves one period from long-term into
    // current at the same time as one leaves current entirely.
    expect(dayBefore.current).toBe(onDueDate.current);
    expect(new Decimal(dayBefore.longTerm).minus(onDueDate.longTerm).toFixed(2)).toBe('27777.77');
  });

  it('reports nothing at all once the loan has run its course', () => {
    expect(splitAt('2027-07-31')).toEqual({
      current: '0.00',
      longTerm: '0.00',
      total: '0.00',
    });
  });

  it('always partitions the outstanding principal, at every due date in the loan', () => {
    // The invariant the Balance Sheet depends on, checked at all 18 due
    // dates plus drawdown: current + longTerm is the outstanding principal
    // at that date, exactly -- never a paisa more or less.
    let outstanding = new Decimal('500000.00');
    const { currentPortion, longTermPortion } = splitCurrentLongTerm(schedule, utc('2026-01-31'));
    expect(currentPortion.plus(longTermPortion).toFixed(2)).toBe(outstanding.toFixed(2));

    for (const period of schedule) {
      outstanding = outstanding.minus(period.principalPortion);
      const split = splitCurrentLongTerm(schedule, period.dueDate);
      expect(split.currentPortion.plus(split.longTermPortion).toFixed(2)).toBe(
        outstanding.toFixed(2),
      );
      expect(split.currentPortion.plus(split.longTermPortion).toFixed(2)).toBe(
        period.closingBalance.toFixed(2),
      );
    }
  });
});
