/**
 * Presentation helpers shared by the four financial statements.
 *
 * ── What this file may and may not do ───────────────────────────────────
 *
 * The API ships every statement figure twice: `value`, a plain signed
 * 2-decimal string, and `display`, the same figure with the PARENTHESES
 * CONVENTION already applied server-side (RS-11 / GAC-11, principle A6).
 * The decision "is this figure negative, and therefore bracketed?" is the
 * backend's and is never re-taken here — nothing in this file inspects a
 * minus sign or compares a figure to zero.
 *
 * What is left for the client is typography: the currency symbol (N-05)
 * and Bangladeshi lakh/crore digit grouping (N-04), neither of which the
 * API applies and both of which Document 8 §4.2 requires on screen. That
 * grouping is done with `groupDigitsBD` from `src/lib/format-money.ts` —
 * the one grouping implementation in the app — so a statement figure and a
 * `formatMoney` figure elsewhere in the product are typeset identically.
 *
 * The net effect is that `presentStatementFigure('(50000.00)')` and
 * `formatMoney('-50000.00')` produce the same string, `(৳ 50,000.00)`,
 * from opposite directions: the first takes the convention from the server
 * and adds typography; the second is used only where the API ships a bare
 * `MoneyString` with no `display` beside it (the Trial Balance lines).
 */

import { groupDigitsBD } from '@/lib/format-money.js';

const TAKA = '৳';

/** A server `display` string is either `"1234.56"` or `"(1234.56)"`. */
const PARENTHESISED = /^\((.*)\)$/;

/**
 * Typesets the API's already-decided `display` string: currency symbol and
 * lakh/crore grouping added, the server's parentheses preserved exactly
 * where the server put them.
 *
 * `"2115465.00"` → `"৳ 21,15,465.00"`
 * `"(429000.00)"` → `"(৳ 4,29,000.00)"`
 */
export function presentStatementFigure(display: string): string {
  const bracketed = PARENTHESISED.exec(display);
  const magnitude = bracketed ? (bracketed[1] ?? '') : display;
  const [whole = '0', decimals = '00'] = magnitude.split('.');
  const typeset = `${TAKA} ${groupDigitsBD(whole)}.${decimals}`;
  return bracketed ? `(${typeset})` : typeset;
}

// ── Dates (§7.3) ─────────────────────────────────────────────────────────
//
// Every date is formatted in UTC, deliberately. The API builds an as-at
// date as the END of a UTC day (`2026-09-30T23:59:59.999Z`); rendered in
// any timezone ahead of UTC that instant falls on 1 October, and a Balance
// Sheet headed with the wrong date is a misstatement, not a cosmetic bug.

const SHORT_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const LONG_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const TIME_OF_DAY = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

/** `17 Sep 2026` — inside tables (§7.3). */
export function formatStatementDate(iso: string): string {
  return SHORT_DATE.format(new Date(iso));
}

/** `17 September 2026` — headers and prose (§7.3). Never relative time:
 * an accounting date is never "yesterday". */
export function formatStatementDateLong(iso: string): string {
  return LONG_DATE.format(new Date(iso));
}

/** `17 September 2026 at 10:00 UTC` — the footer timestamp (P-03), which
 * must carry its timezone to mean anything. */
export function formatStatementTimestamp(iso: string): string {
  const at = new Date(iso);
  return `${LONG_DATE.format(at)} at ${TIME_OF_DAY.format(at)} UTC`;
}

/** `1 Sep – 30 Sep 2026` — a period as a table column label. */
export function formatPeriodShort(startIso: string, endIso: string): string {
  return `${formatStatementDate(startIso)} – ${formatStatementDate(endIso)}`;
}

/** `1 September 2026 to 30 September 2026` — a period in prose. */
export function formatPeriodLong(startIso: string, endIso: string): string {
  return `${formatStatementDateLong(startIso)} to ${formatStatementDateLong(endIso)}`;
}
