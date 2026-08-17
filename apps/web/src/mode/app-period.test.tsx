import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  APP_PERIODS,
  APP_PERIOD_LABELS,
  AppPeriodProvider,
  DEFAULT_APP_PERIOD,
  loadStoredPeriod,
  periodRange,
  periodStorageKey,
  useAppPeriod,
} from './app-period.js';
import { installLocalStorageStub } from './test-local-storage.js';
import { containsTier1Term } from './tier1-terms.js';

beforeEach(() => {
  installLocalStorageStub();
});

/**
 * The header's period selector (§6.3). The reason its meaning lives here
 * rather than on each screen is that "this quarter" has to mean the same
 * thing on the dashboard and on a statement, and two screens deriving it
 * separately is precisely how they come to disagree.
 */
describe('periodRange', () => {
  // Mid-May, so month, quarter and year boundaries are all distinct and a
  // wrong one cannot coincidentally produce the right answer.
  const midMay = new Date(2026, 4, 17);

  it('THIS_MONTH runs from the 1st to today, not to the end of the month', () => {
    // A period that ran to the 31st would promise figures for days that
    // have not happened.
    expect(periodRange('THIS_MONTH', midMay)).toEqual({ from: '2026-05-01', to: '2026-05-17' });
  });

  it('LAST_MONTH ends on its own last day, not on today', () => {
    expect(periodRange('LAST_MONTH', midMay)).toEqual({ from: '2026-04-01', to: '2026-04-30' });
  });

  it('LAST_MONTH crosses the year boundary backwards', () => {
    expect(periodRange('LAST_MONTH', new Date(2026, 0, 9))).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
  });

  it('LAST_MONTH gets February right in a leap year', () => {
    expect(periodRange('LAST_MONTH', new Date(2024, 2, 5))).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
  });

  it('THIS_QUARTER starts at the quarter, not at the month', () => {
    expect(periodRange('THIS_QUARTER', midMay).from).toBe('2026-04-01');
    expect(periodRange('THIS_QUARTER', new Date(2026, 11, 31)).from).toBe('2026-10-01');
    expect(periodRange('THIS_QUARTER', new Date(2026, 0, 1)).from).toBe('2026-01-01');
  });

  it('THIS_YEAR starts on 1 January', () => {
    expect(periodRange('THIS_YEAR', midMay).from).toBe('2026-01-01');
  });

  it('ALL_TIME has no lower bound — not an arbitrarily early date', () => {
    // `null` is the only honest answer: any sentinel date is a claim that
    // the books started then.
    expect(periodRange('ALL_TIME', midMay)).toEqual({ from: null, to: '2026-05-17' });
  });

  it('pads single-digit months and days, so the strings sort and compare', () => {
    expect(periodRange('THIS_MONTH', new Date(2026, 0, 3))).toEqual({
      from: '2026-01-01',
      to: '2026-01-03',
    });
  });
});

describe('the period preference', () => {
  it('defaults to the month you are recording into', () => {
    expect(DEFAULT_APP_PERIOD).toBe('THIS_MONTH');
  });

  it('is keyed per user AND per business, the same rule mode follows (M-01 + M-06)', () => {
    expect(periodStorageKey('nimikh', 'owner-1')).toBe('nfos.period:nimikh:owner-1');
    // Keyed on one of the two and one user's choice would follow the other
    // user, or follow them into a different set of books.
    expect(periodStorageKey('nimikh', 'owner-2')).not.toBe(periodStorageKey('nimikh', 'owner-1'));
    expect(periodStorageKey('other', 'owner-1')).not.toBe(periodStorageKey('nimikh', 'owner-1'));
  });

  it('falls back to the default rather than trusting whatever is in storage', () => {
    localStorage.setItem('nfos.period:nimikh:owner-1', 'LAST_FORTNIGHT');
    expect(loadStoredPeriod(periodStorageKey('nimikh', 'owner-1'))).toBe(DEFAULT_APP_PERIOD);
  });

  it('persists the choice and reads it back', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AppPeriodProvider userId="owner-1">{children}</AppPeriodProvider>
    );
    const { result } = renderHook(() => useAppPeriod(), { wrapper });

    expect(result.current.period).toBe('THIS_MONTH');
    act(() => result.current.setPeriod('THIS_YEAR'));

    expect(result.current.period).toBe('THIS_YEAR');
    expect(loadStoredPeriod(periodStorageKey('nimikh', 'owner-1'))).toBe('THIS_YEAR');
  });

  /**
   * Deliberately not a throw, unlike `useMode()`. Mode decides what words a
   * screen may use, so rendering outside its provider is a bug that must be
   * loud; a period is a filter, and a print view or an embedded card
   * showing the current month is correct rather than broken.
   */
  it('reads as the default outside a provider instead of throwing', () => {
    const { result } = renderHook(() => useAppPeriod());
    expect(result.current.period).toBe(DEFAULT_APP_PERIOD);
    expect(result.current.range.from).not.toBeUndefined();
  });

  it('has no Tier 1 term in any label — V-01 covers the chrome too', () => {
    const offenders = APP_PERIODS.map((p) => APP_PERIOD_LABELS[p]).filter((label) =>
      containsTier1Term(label),
    );
    expect(offenders).toEqual([]);
  });
});
