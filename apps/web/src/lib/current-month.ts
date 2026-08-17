/**
 * "Current calendar month, start to today" — the P&L Report's default
 * period (founder decision 2026-07-27) and the Dashboard's "This Month"
 * widget both need the exact same two dates, so this is the one place
 * that computes them. Pure date arithmetic, not a financial calculation
 * (Architecture's "React never computes a financial figure" rule is
 * about money, not about what today's date is).
 */

function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

export function firstOfCurrentMonthIso(): string {
  const now = new Date();
  return toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

/**
 * The whole of the previous calendar month — the comparative period for
 * the Dashboard's "This Month" widget (FR-171).
 *
 * The FULL previous month, deliberately, rather than "the same number of
 * days into it". On the 3rd of a month, three days against three days
 * would be the flattering framing and the less useful one: a founder
 * asking how things are going wants the last complete month they can
 * actually judge, and a partial-vs-partial comparison quietly changes
 * meaning on every day of the month. Either choice has to be stated on
 * screen, which is why the widget takes a label alongside the figures.
 *
 * `new Date(y, m, 0)` is the last day of month `m - 1`, and it rolls the
 * year back on its own in January.
 */
export function firstOfPreviousMonthIso(): string {
  const now = new Date();
  return toIsoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
}

export function lastOfPreviousMonthIso(): string {
  const now = new Date();
  return toIsoDate(new Date(now.getFullYear(), now.getMonth(), 0));
}

/** "July" — names the comparative period, so a figure sitting beside this
 * month's is never a month the reader has to work out. */
export function previousMonthLabel(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString('en-GB', {
    month: 'long',
  });
}
