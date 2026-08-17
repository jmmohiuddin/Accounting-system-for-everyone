import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/errors/AppError.js';
import { planPeriods } from '../../../src/services/adjustment-service/schedule-planner.js';

/**
 * The period boundaries an item's coverage window produces. Pure — no
 * database, no clock.
 *
 * Every date here is UTC midnight, matching the `@db.Date` columns these
 * values end up in; a test written in local time would pass or fail
 * depending on where it ran, which for period boundaries is the difference
 * between an adjustment landing in this month's statements or next
 * month's.
 */

function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function asStrings(periods: ReturnType<typeof planPeriods>) {
  return periods.map((p) => ({
    periodNumber: p.periodNumber,
    periodStart: p.periodStart.toISOString().slice(0, 10),
    periodEnd: p.periodEnd.toISOString().slice(0, 10),
    amount: p.amount.toFixed(2),
  }));
}

describe('planPeriods', () => {
  // Document 3 S-10's shape: a quarter's rent paid up front, released
  // month by month. Hand-computed: 30000.00 / 3 = 10000.00 exactly, and
  // each period ends on a real month end.
  it('splits a quarter into three calendar months', () => {
    const periods = planPeriods({
      totalAmount: '30000.00',
      coverageStart: utc('2026-01-01'),
      coverageEnd: utc('2026-03-31'),
      periodCount: 3,
    });

    expect(asStrings(periods)).toEqual([
      { periodNumber: 1, periodStart: '2026-01-01', periodEnd: '2026-01-31', amount: '10000.00' },
      { periodNumber: 2, periodStart: '2026-02-01', periodEnd: '2026-02-28', amount: '10000.00' },
      { periodNumber: 3, periodStart: '2026-03-01', periodEnd: '2026-03-31', amount: '10000.00' },
    ]);
  });

  // Document 3 S-11's shape: an annual retainer recognized monthly. 2026
  // is not a leap year, so February ends on the 28th and the plan has to
  // say so rather than assuming 30-day months.
  it('splits a year into twelve calendar months, with real month ends', () => {
    const periods = planPeriods({
      totalAmount: '120000.00',
      coverageStart: utc('2026-01-01'),
      coverageEnd: utc('2026-12-31'),
      periodCount: 12,
    });

    expect(periods).toHaveLength(12);
    expect(asStrings(periods)[0]).toEqual({
      periodNumber: 1,
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      amount: '10000.00',
    });
    expect(asStrings(periods)[1]!.periodEnd).toBe('2026-02-28');
    expect(asStrings(periods)[3]!.periodEnd).toBe('2026-04-30');
    expect(asStrings(periods)[11]).toEqual({
      periodNumber: 12,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      amount: '10000.00',
    });
  });

  it('carries the rounding residual into the last period — 1000.00 over 3 months', () => {
    const periods = planPeriods({
      totalAmount: '1000.00',
      coverageStart: utc('2026-01-01'),
      coverageEnd: utc('2026-03-31'),
      periodCount: 3,
    });

    expect(asStrings(periods).map((p) => p.amount)).toEqual(['333.33', '333.33', '333.34']);
  });

  it('handles a mid-month coverage window and clamps to short months', () => {
    // 30 January + 1 month is 28 February, not 2 March. JavaScript's Date
    // rolls over silently; if the planner did too, this schedule's second
    // period would start on 2 March and every later boundary would drift.
    const periods = planPeriods({
      totalAmount: '300.00',
      coverageStart: utc('2026-01-30'),
      coverageEnd: utc('2026-04-29'),
      periodCount: 3,
    });

    expect(asStrings(periods)).toEqual([
      { periodNumber: 1, periodStart: '2026-01-30', periodEnd: '2026-02-27', amount: '100.00' },
      { periodNumber: 2, periodStart: '2026-02-28', periodEnd: '2026-03-29', amount: '100.00' },
      { periodNumber: 3, periodStart: '2026-03-30', periodEnd: '2026-04-29', amount: '100.00' },
    ]);
  });

  it('rejects a month-end start whose window is not a whole number of months', () => {
    // 31 January to 30 April is genuinely ambiguous — "three months" only
    // if you accept that a month ending on the 30th matches a month
    // starting on the 31st. The planner refuses to guess and says so,
    // rather than silently picking one reading of it.
    expect(() =>
      planPeriods({
        totalAmount: '300.00',
        coverageStart: utc('2026-01-31'),
        coverageEnd: utc('2026-04-30'),
        periodCount: 3,
      }),
    ).toThrow(ValidationError);
  });

  it('supports multi-month periods — a year recognized quarterly', () => {
    const periods = planPeriods({
      totalAmount: '4000.00',
      coverageStart: utc('2026-01-01'),
      coverageEnd: utc('2026-12-31'),
      periodCount: 4,
    });

    expect(asStrings(periods)).toEqual([
      { periodNumber: 1, periodStart: '2026-01-01', periodEnd: '2026-03-31', amount: '1000.00' },
      { periodNumber: 2, periodStart: '2026-04-01', periodEnd: '2026-06-30', amount: '1000.00' },
      { periodNumber: 3, periodStart: '2026-07-01', periodEnd: '2026-09-30', amount: '1000.00' },
      { periodNumber: 4, periodStart: '2026-10-01', periodEnd: '2026-12-31', amount: '1000.00' },
    ]);
  });

  it('always covers exactly the stated window, start to end, with no gap', () => {
    const periods = planPeriods({
      totalAmount: '600.00',
      coverageStart: utc('2026-05-01'),
      coverageEnd: utc('2026-10-31'),
      periodCount: 6,
    });

    expect(periods[0]!.periodStart.toISOString()).toBe(utc('2026-05-01').toISOString());
    expect(periods.at(-1)!.periodEnd.toISOString()).toBe(utc('2026-10-31').toISOString());
    // Consecutive: each period starts the day after the previous ended.
    for (let i = 1; i < periods.length; i += 1) {
      const gap = periods[i]!.periodStart.getTime() - periods[i - 1]!.periodEnd.getTime();
      expect(gap).toBe(24 * 60 * 60 * 1000);
    }
  });

  it('rejects a coverage window that is not a whole number of calendar months', () => {
    expect(() =>
      planPeriods({
        totalAmount: '300.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-15'),
        periodCount: 3,
      }),
    ).toThrow(ValidationError);
  });

  it('rejects a month count that does not divide evenly into the period count', () => {
    expect(() =>
      planPeriods({
        totalAmount: '300.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 2,
      }),
    ).toThrow(ValidationError);
  });

  it('rejects coverage that ends before it starts', () => {
    expect(() =>
      planPeriods({
        totalAmount: '300.00',
        coverageStart: utc('2026-03-31'),
        coverageEnd: utc('2026-01-01'),
        periodCount: 3,
      }),
    ).toThrow(ValidationError);
  });
});
