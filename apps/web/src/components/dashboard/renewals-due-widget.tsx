import { Link } from 'react-router-dom';
import { Repeat } from 'lucide-react';
import type { SubscriptionDto } from '@nfos/shared';
import { EmptyState } from '@/components/empty-state.js';
import { formatMoney } from '@/lib/format-money.js';
import { getSubscriptionRenewalStatus } from '@/lib/subscription-status.js';
import { SubscriptionStatusBadge } from '@/components/subscriptions/subscription-status-badge.js';

const MAX_ROWS = 5;

/**
 * "Highlight subscriptions approaching renewal" (founder decision
 * 2026-07-30) — the Dashboard half of that requirement, mirroring
 * RecentActivityWidget's own "short preview, view-all link" shape. Purely
 * a VIEW: `subscriptions` and `reminderWindowDays` are exactly what
 * `/subscriptions` already returned; this widget introduces no new data,
 * only a client-side filter/sort of what it was given (Architecture
 * DW-02).
 */
export function RenewalsDueWidget({
  subscriptions,
  reminderWindowDays,
}: {
  subscriptions: SubscriptionDto[];
  reminderWindowDays: number;
}) {
  const dueOrLapsed = subscriptions
    .filter((s) => !s.archivedAt)
    .filter((s) => getSubscriptionRenewalStatus(s.nextRenewalDate, reminderWindowDays) !== 'normal')
    .sort((a, b) => a.nextRenewalDate.localeCompare(b.nextRenewalDate))
    .slice(0, MAX_ROWS);

  return (
    <section aria-labelledby="renewals-due-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="renewals-due-heading" className="text-lg font-semibold text-foreground">
          Renewals Due
        </h2>
        <Link
          to="/subscriptions"
          className="text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm"
        >
          View all subscriptions
        </Link>
      </div>
      {dueOrLapsed.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="Nothing due soon"
          description={`No subscription renews within the next ${reminderWindowDays} days.`}
        />
      ) : (
        <div className="divide-y divide-border">
          {dueOrLapsed.map((subscription) => (
            <div key={subscription.id} className="flex items-center justify-between gap-4 py-3">
              <div>
                <Link
                  to={`/subscriptions/${subscription.id}`}
                  className="font-medium text-foreground hover:underline"
                >
                  {subscription.name}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {new Date(subscription.nextRenewalDate).toLocaleDateString()} ·{' '}
                  {formatMoney(subscription.amount)}
                </p>
              </div>
              <SubscriptionStatusBadge
                nextRenewalDate={subscription.nextRenewalDate}
                reminderWindowDays={reminderWindowDays}
                archivedAt={subscription.archivedAt}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
