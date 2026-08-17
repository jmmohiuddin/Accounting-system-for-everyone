import { describe, expect, it } from 'vitest';
import { formatDay, formatDayLong, formatDayRange, toDateOnly } from './format-period.js';

describe('format-period', () => {
  it('reads a date-only value in UTC, so a coverage period never slips a month', () => {
    // `@db.Date` columns cross the wire as UTC midnight. Reading them in
    // the browser's local zone renders 1 August as 31 July for every user
    // west of Greenwich — a schedule row silently in the wrong month, on a
    // table whose whole job is saying which month a figure belongs to.
    expect(formatDay('2026-08-01T00:00:00.000Z')).toBe('1 Aug 2026');
    expect(formatDayLong('2026-08-01T00:00:00.000Z')).toBe('1 August 2026');
  });

  it('§7.3: short months in a table, long months in a header or a sentence', () => {
    expect(formatDay('2026-09-17T00:00:00.000Z')).toBe('17 Sep 2026');
    expect(formatDayLong('2026-09-17T00:00:00.000Z')).toBe('17 September 2026');
  });

  it('renders a range with an en dash, not a hyphen', () => {
    expect(formatDayRange('2026-08-01T00:00:00.000Z', '2026-08-31T00:00:00.000Z')).toBe(
      '1 Aug 2026 – 31 Aug 2026',
    );
  });

  it('shows an em dash for a date that is absent, rather than inventing today', () => {
    // A missing `postedAt` means the period has not been posted. Falling
    // back to the current date would state a posting that never happened.
    expect(formatDay(null)).toBe('—');
    expect(formatDay(undefined)).toBe('—');
    expect(formatDayLong(null)).toBe('—');
  });

  it('refuses to guess at an unparseable value', () => {
    expect(formatDay('not a date')).toBe('—');
  });

  it('takes the date part off the wire value without converting it', () => {
    // The endpoints want YYYY-MM-DD and the value is already UTC, so this
    // is a slice. Anything that went through a Date and back could shift
    // the day.
    expect(toDateOnly('2026-08-31T00:00:00.000Z')).toBe('2026-08-31');
  });
});
