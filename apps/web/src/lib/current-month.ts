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
