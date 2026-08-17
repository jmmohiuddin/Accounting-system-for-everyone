import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity } from 'lucide-react';
import type { JournalEntryType, TimelineEntryDto } from '@nfos/shared';
import { useTimeline } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { EmptyState } from '@/components/empty-state.js';
import { CursorPagination } from '@/components/cursor-pagination.js';
import { JournalReferenceSearch } from '@/components/journal/journal-reference-search.js';
import { useMode } from '@/mode';
import {
  TimelineFilters,
  type TimelineFilterValues,
} from '@/components/timeline/timeline-filters.js';
import { TimelineTable } from '@/components/timeline/timeline-table.js';
import { TimelineDetailDialog } from '@/components/timeline/timeline-detail-dialog.js';

const PAGE_SIZE = 20;

function TimelineSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Timeline">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * The audit feed over the ledger (Architecture TL — plain-language, never
 * a second data store). Every filter maps directly to a `GET /timeline`
 * query param; realtime (`timeline.changed`, `journal.posted`,
 * `journal.reversed`) only invalidates this query — the list always
 * re-fetches through REST, never trusts a WebSocket payload.
 */
export function TimelinePage() {
  const { isAccounting } = useMode();
  const [searchParams] = useSearchParams();
  // A deep link from Money Accounts, Chart of Accounts, or elsewhere can
  // pre-filter the Timeline -- read once on mount, same pattern as the
  // Journal Workspace; the filter UI itself owns all subsequent changes.
  const [filters, setFilters] = useState<TimelineFilterValues>(() => {
    const founderId = searchParams.get('founderId');
    const moneyAccountId = searchParams.get('moneyAccountId');
    const entryType = searchParams.get('entryType');
    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    return {
      ...(founderId ? { founderId } : {}),
      ...(moneyAccountId ? { moneyAccountId } : {}),
      ...(entryType ? { entryType: entryType as JournalEntryType } : {}),
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
    };
  });
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [selected, setSelected] = useState<TimelineEntryDto | null>(null);

  const { data, isLoading, isError, error } = useTimeline({
    ...filters,
    cursor,
    limit: PAGE_SIZE,
  });

  function handleFiltersChange(next: TimelineFilterValues) {
    setFilters(next);
    setCursor(undefined);
    setCursorStack([]);
  }

  function handleNext() {
    if (!data?.nextCursor) return;
    setCursorStack((stack) => [...stack, cursor ?? '']);
    setCursor(data.nextCursor);
  }

  function handlePrevious() {
    setCursorStack((stack) => {
      const copy = [...stack];
      const previous = copy.pop();
      setCursor(previous ? previous : undefined);
      return copy;
    });
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Timeline</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isAccounting
            ? "Every event on the ledger, in plain language — the company's audit trail."
            : 'Everything that has been recorded, in plain language, newest first.'}
        </p>
      </div>

      {/* V-01b — absent, not dimmed. A reference-number lookup jumps to one
          entry by its `JE-YYYY-NNNNNN` code, which is an Accounting-mode
          affordance; in Simple mode the control is not built, so it is not
          tabbable, announced or printed. The same records are reachable from
          the list below in both modes (M-03). */}
      {isAccounting && <JournalReferenceSearch />}
      <TimelineFilters value={filters} onChange={handleFiltersChange} />

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<TimelineSkeleton />}
      >
        {data && data.items.length === 0 && (
          <EmptyState
            icon={Activity}
            title="No activity yet"
            description="Once you record income, expenses, or money moving between accounts, they'll show up here."
          />
        )}
        {data && data.items.length > 0 && (
          <div className="space-y-4">
            <TimelineTable entries={data.items} onSelect={setSelected} />
            <CursorPagination
              hasPrevious={cursorStack.length > 0}
              hasNext={Boolean(data.nextCursor)}
              onPrevious={handlePrevious}
              onNext={handleNext}
            />
          </div>
        )}
      </QueryBoundary>

      <TimelineDetailDialog entry={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </div>
  );
}
