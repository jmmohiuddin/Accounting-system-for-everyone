import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BookText, Plus } from 'lucide-react';
import { useJournalEntries } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { CursorPagination } from '@/components/cursor-pagination.js';
import { JournalTable } from '@/components/journal/journal-table.js';
import { JournalFilters, type JournalFilterValues } from '@/components/journal/journal-filters.js';
import { JournalReferenceSearch } from '@/components/journal/journal-reference-search.js';

const PAGE_SIZE = 20;

function JournalListSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading journal entries">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function JournalPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // A deep link from Money Accounts or Chart of Accounts ("View in
  // Journal") pre-filters to that account -- read once on mount, same as
  // any other initial state; the filter UI itself owns all subsequent
  // changes.
  const [filters, setFilters] = useState<JournalFilterValues>(() => {
    const moneyAccountId = searchParams.get('moneyAccountId');
    const accountId = searchParams.get('accountId');
    return {
      ...(moneyAccountId ? { moneyAccountId } : {}),
      ...(accountId ? { accountId } : {}),
    };
  });
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [cursorStack, setCursorStack] = useState<string[]>([]);

  const { data, isLoading, isError, error } = useJournalEntries({
    ...filters,
    cursor,
    limit: PAGE_SIZE,
  });

  function handleFiltersChange(next: JournalFilterValues) {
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
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-foreground">Journal</h1>
        <Button asChild>
          <Link to="/journal/new">
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New Entry
          </Link>
        </Button>
      </div>

      <JournalReferenceSearch />
      <JournalFilters value={filters} onChange={handleFiltersChange} />

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<JournalListSkeleton />}
      >
        {data && data.items.length === 0 && (
          <EmptyState
            icon={BookText}
            title="No journal entries yet"
            description="Post your first income, expense, or transfer to see it here."
            actionLabel="New Entry"
            onAction={() => navigate('/journal/new')}
          />
        )}
        {data && data.items.length > 0 && (
          <div className="space-y-4">
            <JournalTable entries={data.items} />
            <CursorPagination
              hasPrevious={cursorStack.length > 0}
              hasNext={Boolean(data.nextCursor)}
              onPrevious={handlePrevious}
              onNext={handleNext}
            />
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
