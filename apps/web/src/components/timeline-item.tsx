import { cn } from '@/lib/utils';

/**
 * A single row on the Company Timeline (Architecture §27) — plain founder
 * language, date, description, signed amount, money location. Matches the
 * exact format specified in Architecture §27.1's worked example.
 *
 * Per Architecture TL-08, automatic Profit/Loss Allocation sweep postings
 * are never rendered as their own TimelineItem in the default feed — that
 * filtering happens where the Timeline's data is assembled (Phase 1+
 * business logic), not here. This component only renders whatever single
 * event it's given.
 */
export interface TimelineItemProps {
  date: string;
  description: string;
  /** Positive = money in, negative = money out. Formatting/sign is the
   * caller's responsibility once real currency formatting exists (Phase 1). */
  amount: string;
  direction: 'in' | 'out' | 'neutral';
  moneyLocation?: string;
}

export function TimelineItem({
  date,
  description,
  amount,
  direction,
  moneyLocation,
}: TimelineItemProps) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-0">
      <div className="flex min-w-0 flex-col">
        <span className="text-sm text-foreground">{description}</span>
        <span className="text-xs text-muted-foreground">
          {date}
          {moneyLocation ? ` · ${moneyLocation}` : ''}
        </span>
      </div>
      <span
        className={cn(
          'shrink-0 tabular-nums text-sm font-medium',
          direction === 'in' && 'text-emerald-600 dark:text-emerald-500',
          direction === 'out' && 'text-foreground',
          direction === 'neutral' && 'text-muted-foreground',
        )}
      >
        {amount}
      </span>
    </div>
  );
}
