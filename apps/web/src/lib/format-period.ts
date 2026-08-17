/**
 * Presentation-only date formatting for the close, adjustment and loan
 * screens (Document 8 §7.3).
 *
 * > `17 Sep 2026` in tables. `17 September 2026` in headers and prose.
 * > Relative time only for activity feeds and never for anything with
 * > accounting significance — an entry date is never "yesterday".
 *
 * Which is why there is no "3 days ago" here and never may be: every date
 * these screens show — a coverage period, an instalment due date, the day
 * a period was locked — carries accounting significance.
 *
 * Formatting a date is presentation, not calculation, so this does not
 * breach principle A6 (the client computes nothing financial). Nothing
 * here derives a date the API did not send; it only re-spells one.
 *
 * ── Why UTC ────────────────────────────────────────────────────────────
 *
 * Coverage periods, schedule periods and fiscal periods are all `@db.Date`
 * columns, which the API serialises as UTC midnight. Reading them in the
 * browser's local zone would render 1 August as 31 July for every user
 * west of Greenwich — a schedule row silently in the wrong month.
 */

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parts(iso: string): { day: number; month: number; year: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return { day: date.getUTCDate(), month: date.getUTCMonth(), year: date.getUTCFullYear() };
}

/** `17 Sep 2026` — inside a table (§7.3). */
export function formatDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const p = parts(iso);
  if (!p) return '—';
  return `${p.day} ${MONTHS_SHORT[p.month]} ${p.year}`;
}

/** `17 September 2026` — in a header or a sentence (§7.3). */
export function formatDayLong(iso: string | null | undefined): string {
  if (!iso) return '—';
  const p = parts(iso);
  if (!p) return '—';
  return `${p.day} ${MONTHS_LONG[p.month]} ${p.year}`;
}

/** `1 Aug 2026 – 31 Aug 2026`. An en dash, not a hyphen. */
export function formatDayRange(startIso: string, endIso: string): string {
  return `${formatDay(startIso)} – ${formatDay(endIso)}`;
}

/**
 * The `YYYY-MM-DD` form the close, adjustment and loan endpoints require
 * in a query string or body, taken from an ISO timestamp the API sent.
 * A slice, not a conversion — the value is already UTC.
 */
export function toDateOnly(iso: string): string {
  return iso.slice(0, 10);
}
