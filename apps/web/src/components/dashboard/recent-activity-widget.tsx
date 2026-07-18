import { Activity } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TimelineEntryDto } from '@nfos/shared';
import { TimelineItem } from '@/components/timeline-item.js';
import { EmptyState } from '@/components/empty-state.js';
import { formatSignedMoney, directionFromAmount } from '@/lib/format-money.js';

/**
 * Recent Activity widget — a short Timeline preview on the home screen
 * (Architecture TL-07: "the Timeline is the app's home screen alongside
 * dashboard widgets"). Shows the same entries the full Timeline page
 * shows (TL-08 sweep suppression already applied server-side); this is a
 * view, not a second feed.
 */
export function RecentActivityWidget({ entries }: { entries: TimelineEntryDto[] }) {
  return (
    <section aria-labelledby="recent-activity-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="recent-activity-heading" className="text-lg font-semibold text-foreground">
          Recent Activity
        </h2>
        <Link
          to="/timeline"
          className="text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm"
        >
          View all
        </Link>
      </div>
      {entries.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No activity yet"
          description="Once you record income, expenses, or money movements, they'll show up here."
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
