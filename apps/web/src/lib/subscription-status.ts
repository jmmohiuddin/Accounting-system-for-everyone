/**
 * "Lapsed" / "due soon" are deliberately NOT part of SubscriptionDto
 * (founder decision 2026-07-30: "Do not add a status enum ... Lapsed is
 * computed from nextRenewalDate at runtime") -- this is the one place that
 * computes them, live, from `nextRenewalDate` and the reminder window
 * Policy value the list/detail endpoints already return alongside it. Pure
 * date comparison, not a financial calculation.
 */

export type SubscriptionRenewalStatus = 'lapsed' | 'due-soon' | 'normal';

function toUtcDateOnly(isoDate: string): number {
  const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
  return Date.UTC(year!, month! - 1, day!);
}

export function getSubscriptionRenewalStatus(
  nextRenewalDate: string,
  reminderWindowDays: number,
  today: Date = new Date(),
): SubscriptionRenewalStatus {
  const renewalDay = toUtcDateOnly(nextRenewalDate);
  const todayDay = toUtcDateOnly(today.toISOString());
  const daysUntilRenewal = Math.round((renewalDay - todayDay) / (24 * 60 * 60 * 1000));

  if (daysUntilRenewal < 0) return 'lapsed';
  if (daysUntilRenewal <= reminderWindowDays) return 'due-soon';
  return 'normal';
}
