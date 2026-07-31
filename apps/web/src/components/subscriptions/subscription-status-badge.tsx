import { Badge } from '@/components/ui/badge.js';
import { getSubscriptionRenewalStatus } from '@/lib/subscription-status.js';

export interface SubscriptionStatusBadgeProps {
  nextRenewalDate: string;
  reminderWindowDays: number;
  archivedAt: string | null;
}

const LABELS = {
  lapsed: 'Lapsed',
  'due-soon': 'Due Soon',
  normal: 'Active',
} as const;

/** "Lapsed"/"Due Soon" are live, computed labels (founder decision
 * 2026-07-30) — never a stored status. Archived always wins the display,
 * same as every other DL-01 soft-deleted entity in this app. */
export function SubscriptionStatusBadge({
  nextRenewalDate,
  reminderWindowDays,
  archivedAt,
}: SubscriptionStatusBadgeProps) {
  if (archivedAt) {
    return <Badge variant="secondary">Archived</Badge>;
  }

  const status = getSubscriptionRenewalStatus(nextRenewalDate, reminderWindowDays);
  const variant =
    status === 'lapsed' ? 'destructive' : status === 'due-soon' ? 'warning' : 'outline';

  return <Badge variant={variant}>{LABELS[status]}</Badge>;
}
