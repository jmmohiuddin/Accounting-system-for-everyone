import { describe, expect, it } from 'vitest';
import {
  FISCAL_YEAR_START_MONTH,
  buildPeriodGrid,
  fiscalYearBounds,
  fiscalYearOf,
} from '../../../src/services/close-service/fiscal-year.js';

/**
 * The fiscal calendar, against hand-written dates.
 *
 * No database, no service, no fixture — `fiscal-year.ts` is pure arithmetic
 * and every boundary below is written out in full rather than computed by the
 * same expressions under test. A grid generator checked with
 * `expect(slot.periodEnd).toEqual(endOfMonth(slot.periodStart))` proves only
 * that the code agrees with itself.
 *
 * This matters more than its size suggests: contiguity — that no day of a
 * fiscal year falls outside every period of its grid — is the ONE property
 * the database cannot enforce (it is a statement about a row and its
 * neighbour), so it rests entirely on this function. That is what the
 * "covers the year with no gap" assertions below are for.
 */

const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

describe('the statutory year', () => {
  it('starts in July', () => {
    expect(FISCAL_YEAR_START_MONTH).toBe(7);
  });

  it('runs 1 July to 30 June, labelled by the year it STARTS in', () => {
    expect(fiscalYearBounds(2026)).toEqual({ start: day('2026-07-01'), end: day('2027-06-30') });
    expect(fiscalYearBounds(2030)).toEqual({ start: day('2030-07-01'), end: day('2031-06-30') });
  });

  it('places a date on either side of the July boundary in the right year', () => {
    // The three dates that decide the rule: the last day of a fiscal year,
    // the first day of the next, and one deep in the calendar-year half that
    // belongs to the PREVIOUS fiscal year.
    expect(fiscalYearOf(day('2027-06-30'))).toBe(2026);
    expect(fiscalYearOf(day('2027-07-01'))).toBe(2027);
    expect(fiscalYearOf(day('2027-01-15'))).toBe(2026);
    expect(fiscalYearOf(day('2026-12-31'))).toBe(2026);
  });

  it('agrees with itself: the bounds of the year a date is in contain that date', () => {
    for (const iso of ['2026-07-01', '2026-11-09', '2027-02-28', '2027-06-30']) {
      const { start, end } = fiscalYearBounds(fiscalYearOf(day(iso)));
      expect(start.getTime()).toBeLessThanOrEqual(day(iso).getTime());
      expect(end.getTime()).toBeGreaterThanOrEqual(day(iso).getTime());
    }
  });
});

describe('buildPeriodGrid', () => {
  it('builds the twelve months of 2026–27, written out in full', () => {
    // Every boundary spelled out, including the three the arithmetic could
    // plausibly get wrong: December→January (the calendar-year rollover),
    // February 2027 (28 days, not a leap year), and June (30, not 31).
    expect(buildPeriodGrid(2026, 'MONTH')).toEqual([
      { periodStart: day('2026-07-01'), periodEnd: day('2026-07-31') },
      { periodStart: day('2026-08-01'), periodEnd: day('2026-08-31') },
      { periodStart: day('2026-09-01'), periodEnd: day('2026-09-30') },
      { periodStart: day('2026-10-01'), periodEnd: day('2026-10-31') },
      { periodStart: day('2026-11-01'), periodEnd: day('2026-11-30') },
      { periodStart: day('2026-12-01'), periodEnd: day('2026-12-31') },
      { periodStart: day('2027-01-01'), periodEnd: day('2027-01-31') },
      { periodStart: day('2027-02-01'), periodEnd: day('2027-02-28') },
      { periodStart: day('2027-03-01'), periodEnd: day('2027-03-31') },
      { periodStart: day('2027-04-01'), periodEnd: day('2027-04-30') },
      { periodStart: day('2027-05-01'), periodEnd: day('2027-05-31') },
      { periodStart: day('2027-06-01'), periodEnd: day('2027-06-30') },
    ]);
  });

  it('gives February 29 days in a leap year, without a leap-year rule', () => {
    // 2028 is a leap year; the fiscal year that CONTAINS February 2028 is
    // 2027–28, which is the off-by-one this asserts as much as the leap day.
    const february = buildPeriodGrid(2027, 'MONTH')[7];
    expect(february).toEqual({ periodStart: day('2028-02-01'), periodEnd: day('2028-02-29') });
  });

  it('builds four quarters, the first starting in July', () => {
    expect(buildPeriodGrid(2026, 'QUARTER')).toEqual([
      { periodStart: day('2026-07-01'), periodEnd: day('2026-09-30') },
      { periodStart: day('2026-10-01'), periodEnd: day('2026-12-31') },
      { periodStart: day('2027-01-01'), periodEnd: day('2027-03-31') },
      { periodStart: day('2027-04-01'), periodEnd: day('2027-06-30') },
    ]);
  });

  it('builds a YEAR grid of exactly one period, spanning the whole year', () => {
    expect(buildPeriodGrid(2026, 'YEAR')).toEqual([
      { periodStart: day('2026-07-01'), periodEnd: day('2027-06-30') },
    ]);
  });

  it.each(['MONTH', 'QUARTER', 'YEAR'] as const)(
    'covers %s fiscal year 2026–27 end to end, with no gap and no overlap',
    (periodType) => {
      const grid = buildPeriodGrid(2026, periodType);
      const { start, end } = fiscalYearBounds(2026);

      expect(grid[0]!.periodStart).toEqual(start);
      expect(grid.at(-1)!.periodEnd).toEqual(end);

      // The property the database cannot check. Each period must start EXACTLY
      // one day after the previous one ended — a day later leaves a date in no
      // period at all (which Trigger 10 silently admits, so nothing downstream
      // would ever report it), and a day earlier is an overlap.
      const oneDay = 24 * 60 * 60 * 1000;
      for (let i = 1; i < grid.length; i += 1) {
        expect(grid[i]!.periodStart.getTime() - grid[i - 1]!.periodEnd.getTime()).toBe(oneDay);
      }
    },
  );

  it.each([2026, 2027, 2028, 2029, 2030] as const)(
    'covers every one of the 365 or 366 days of %i–27 onwards exactly once, at MONTH granularity',
    (fiscalYear) => {
      // Walks the whole year a day at a time and counts how many periods
      // contain each day. Slower than checking the joins, and it proves the
      // thing itself rather than a proxy for it — including across the leap
      // day, which is why the years run five deep.
      const grid = buildPeriodGrid(fiscalYear, 'MONTH');
      const { start, end } = fiscalYearBounds(fiscalYear);

      for (let t = start.getTime(); t <= end.getTime(); t += 24 * 60 * 60 * 1000) {
        const containing = grid.filter(
          (slot) => slot.periodStart.getTime() <= t && t <= slot.periodEnd.getTime(),
        );
        expect(
          containing.length,
          `${new Date(t).toISOString().slice(0, 10)} is in ${containing.length} periods`,
        ).toBe(1);
      }
    },
  );
});
