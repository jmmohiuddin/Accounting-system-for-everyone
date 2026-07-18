import { Activity } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TimelineEntryDto } from '@nfos/shared';
import { TimelineItem } from '@/components/timeline-item.js';
import { EmptyState } from '@/components/empty-state.js';
import { formatSignedMoney, directionFromAmount } from '@/lib/format-money.js';

/**
 * A Timeline preview scoped to one Money Location — real Timeline data
 * (`GET /timeline?moneyAccountId=...`, TL-08 sweep suppression already
 * applied server-side), not a re-derived feed. "View all in Journal" deep
 * links into the Journal Workspace pre-filtered to this same account.
 */
export function MoneyAccountActivity({
  moneyAccountId,
  entries,
}: {
  moneyAccountId: string;
  entries: TimelineEntryDto[];
}) {
  return (
    <section aria-labelledby="money-account-activity-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="money-account-activity-heading" className="text-lg font-semibold text-foreground">
          Recent Activity
        </h2>
        <Link
          to={`/journal?moneyAccountId=${moneyAccountId}`}
          className="rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          View all in Journal
        </Link>
      </div>
      {entries.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No activity yet"
          description="Once you post income, expenses, or transfers through this account, they'll show up here."
        />
      ) : (
        <div>
          {entries.map((entry) => (
            <TimelineItem
              key={entry.id}
              date={new Date(entry.date).toLocaleDateString()}
              description={entry.description}
              amount={entry.amount === null ? '—' : formatSignedMoney(entry.amount)}
              direction={directionFromAmount(entry.amount)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
