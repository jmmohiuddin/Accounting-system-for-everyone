import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  rateOn,
  validateRateWindows,
  type RateWindow,
} from '../../../src/services/tax-service/rate-windows.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}
function utc(y: number, m: number, day: number): Date {
  return new Date(Date.UTC(y, m - 1, day));
}
function win(from: Date, to: Date | null, rate: string): RateWindow {
  return { effectiveFrom: from, effectiveTo: to, rate: d(rate) };
}

const L = 'test';

/**
 * THE RATE CHANGE THIS SUITE IS BUILT AROUND, worked out by hand.
 *
 * A jurisdiction charges 5% up to and including 30 June 2028, then 7.5%
 * from 1 July 2028 onward. Two windows, meeting with no shared day:
 *
 *   [1970-01-01 .. 2028-06-30]  5%
 *   [2028-07-01 .. open      ]  7.5%
 *
 * Both bounds are INCLUSIVE, so the interesting dates are the two that sit
 * exactly on a boundary — 30 June 2028 must still be 5%, and 1 July 2028
 * must already be 7.5%. An off-by-one here taxes a real invoice at the
 * wrong statutory rate, and it would do so silently.
 */
const OLD_TO = utc(2028, 6, 30);
const NEW_FROM = utc(2028, 7, 1);
const TWO_WINDOWS: RateWindow[] = [
  win(utc(1970, 1, 1), OLD_TO, '0.05'),
  win(NEW_FROM, null, '0.075'),
];

describe('rateOn', () => {
  describe('the boundary days', () => {
    it('the last day of the old window is still the OLD rate', () => {
      expect(rateOn(TWO_WINDOWS, OLD_TO, L).toFixed(4)).toBe('0.0500');
    });

    it('the first day of the new window is already the NEW rate', () => {
      expect(rateOn(TWO_WINDOWS, NEW_FROM, L).toFixed(4)).toBe('0.0750');
    });

    it('the day before and after each boundary land where you would expect', () => {
      expect(rateOn(TWO_WINDOWS, utc(2028, 6, 29), L).toFixed(4)).toBe('0.0500');
      expect(rateOn(TWO_WINDOWS, utc(2028, 7, 2), L).toFixed(4)).toBe('0.0750');
    });

    it('a window of a SINGLE day resolves on that day and nowhere else', () => {
      // The tightest possible window — from and to on the same date. If the
      // comparison were exclusive at either end this would be unreachable.
      const oneDay = [win(utc(2027, 3, 5), utc(2027, 3, 5), '0.10')];
      expect(rateOn(oneDay, utc(2027, 3, 5), L).toFixed(4)).toBe('0.1000');
      expect(() => rateOn(oneDay, utc(2027, 3, 4), L)).toThrow(/no rate is on record/i);
      expect(() => rateOn(oneDay, utc(2027, 3, 6), L)).toThrow(/no rate is on record/i);
    });
  });

  describe('the time of day never changes the answer', () => {
    it('treats every instant on the boundary day as that day', () => {
      // An invoice issued at 09:00 in Dhaka and one at 23:00 are the same
      // taxable day. Comparing instants rather than days would put them in
      // different windows for a change dated between them.
      const startOfDay = new Date(Date.UTC(2028, 5, 30, 0, 0, 0));
      const endOfDay = new Date(Date.UTC(2028, 5, 30, 23, 59, 59, 999));
      expect(rateOn(TWO_WINDOWS, startOfDay, L).toFixed(4)).toBe('0.0500');
      expect(rateOn(TWO_WINDOWS, endOfDay, L).toFixed(4)).toBe('0.0500');
    });
  });

  describe('an open window', () => {
    it('answers for any date after its start, however far out', () => {
      expect(rateOn(TWO_WINDOWS, utc(2099, 12, 31), L).toFixed(4)).toBe('0.0750');
    });
  });

  describe('when no window covers the date', () => {
    it('REFUSES rather than returning zero or the nearest rate', () => {
      // The failure this module exists to prevent: an invoice posting with
      // no tax and nothing on the record saying why. A gap is a question
      // this module cannot answer, and saying so is the only safe answer.
      const gapped = [
        win(utc(2020, 1, 1), utc(2020, 12, 31), '0.05'),
        win(utc(2022, 1, 1), null, '0.075'),
      ];
      expect(() => rateOn(gapped, utc(2021, 6, 15), L)).toThrow(
        /no rate is on record for 2021-06-15/i,
      );
    });

    it('refuses before the earliest window rather than back-dating a rate', () => {
      const late = [win(utc(2026, 1, 1), null, '0.05')];
      expect(() => rateOn(late, utc(2025, 12, 31), L)).toThrow(/no rate is on record/i);
    });
  });
});

/**
 * R-09 — every check is shown to FAIL against a deliberately broken set,
 * not merely to pass against a good one. A validator that has never been
 * seen to reject anything is indistinguishable from `function validate() {}`.
 */
describe('validateRateWindows', () => {
  it('accepts a well-formed set', () => {
    expect(() => validateRateWindows(TWO_WINDOWS, L)).not.toThrow();
  });

  it('accepts a set with a GAP — an unknown era is a legitimate thing to say', () => {
    // Deliberately permitted: forbidding gaps forces someone to invent a
    // rate for a period they do not know. The gap is safe because `rateOn`
    // refuses inside it (asserted above) rather than guessing.
    const gapped = [
      win(utc(2020, 1, 1), utc(2020, 12, 31), '0.05'),
      win(utc(2022, 1, 1), null, '0.075'),
    ];
    expect(() => validateRateWindows(gapped, L)).not.toThrow();
  });

  it('rejects an empty set', () => {
    expect(() => validateRateWindows([], L)).toThrow(/no rate windows/i);
  });

  it('rejects a negative rate', () => {
    expect(() => validateRateWindows([win(utc(2020, 1, 1), null, '-0.05')], L)).toThrow(
      /negative rate/i,
    );
  });

  it('rejects a window that ends before it starts', () => {
    expect(() => validateRateWindows([win(utc(2028, 7, 1), utc(2028, 6, 30), '0.05')], L)).toThrow(
      /ends before it starts/i,
    );
  });

  it('rejects two open-ended windows', () => {
    // The most likely real mistake: appending a new rate and forgetting to
    // close the old one. Both would then match every future date.
    expect(() =>
      validateRateWindows([win(utc(1970, 1, 1), null, '0.05'), win(NEW_FROM, null, '0.075')], L),
    ).toThrow(/open-ended/i);
  });

  it('rejects an open window that is not the latest', () => {
    // An open EARLIER window swallows every window after it, so the later
    // rate becomes unreachable depending only on iteration order.
    expect(() =>
      validateRateWindows(
        [win(utc(1970, 1, 1), null, '0.05'), win(NEW_FROM, utc(2030, 1, 1), '0.075')],
        L,
      ),
    ).toThrow(/must be the most recent/i);
  });

  describe('overlaps — the check that matters most', () => {
    it('rejects windows sharing a single boundary day', () => {
      // The off-by-one an inclusive `effectiveTo` invites: closing the old
      // window on the same day the new one opens. One day would be taxable
      // at two rates, and which one won would depend on array order.
      const sharedDay = [win(utc(1970, 1, 1), NEW_FROM, '0.05'), win(NEW_FROM, null, '0.075')];
      expect(() => validateRateWindows(sharedDay, L)).toThrow(/overlap/i);
    });

    it('rejects a window wholly containing another', () => {
      expect(() =>
        validateRateWindows(
          [
            win(utc(2020, 1, 1), utc(2030, 1, 1), '0.05'),
            win(utc(2025, 1, 1), utc(2026, 1, 1), '0.075'),
          ],
          L,
        ),
      ).toThrow(/overlap/i);
    });

    it('rejects two windows starting on the same day', () => {
      expect(() =>
        validateRateWindows(
          [win(utc(2025, 1, 1), utc(2026, 1, 1), '0.05'), win(utc(2025, 1, 1), null, '0.075')],
          L,
        ),
      ).toThrow(/overlap/i);
    });

    it('rejects an open window overlapping a later closed one', () => {
      // Caught as an overlap regardless of which rule notices first — both
      // orderings are malformed and both must be refused.
      expect(() =>
        validateRateWindows(
          [win(utc(2020, 1, 1), null, '0.05'), win(utc(2025, 1, 1), utc(2026, 1, 1), '0.075')],
          L,
        ),
      ).toThrow();
    });

    it('accepts windows that MEET without sharing a day', () => {
      // The correct way to append: close the old window the day before the
      // new one opens. This is the case the shared-day test above is the
      // near-miss of.
      expect(() => validateRateWindows(TWO_WINDOWS, L)).not.toThrow();
      expect(rateOn(TWO_WINDOWS, OLD_TO, L).toFixed(4)).toBe('0.0500');
      expect(rateOn(TWO_WINDOWS, NEW_FROM, L).toFixed(4)).toBe('0.0750');
    });
  });

  it('names the offending dates, so a rejection is actionable', () => {
    // A validator that says only "invalid" makes the reader re-derive which
    // of twenty rows is wrong.
    expect(() =>
      validateRateWindows(
        [win(utc(1970, 1, 1), NEW_FROM, '0.05'), win(NEW_FROM, null, '0.075')],
        L,
      ),
    ).toThrow(/1970-01-01.*2028-07-01|2028-07-01.*1970-01-01/);
  });
});
