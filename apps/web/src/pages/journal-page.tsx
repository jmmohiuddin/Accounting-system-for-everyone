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
import { useIsSimpleMode } from '@/components/learning';

const PAGE_SIZE = 20;

/**
 * The list this workspace's own "back" links return to, including the one on
 * the entry detail page a Simple-mode reader reaches from the Consequence
 * Panel. V-01 applies to it for that reason: "journal" is a Tier 1 term, and
 * a reader sent here by a plain-language link should not arrive at a heading
 * written in the vocabulary that link was avoiding. Two whole labels per
 * string, per §13.3.
 */

function JournalListSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading what you have recorded">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function JournalPage() {
  const navigate = useNavigate();
  const isSimple = useIsSimpleMode();
  const [searchParams] = useSearchParams();
  /**
   * A deep link from Money Accounts or Chart of Accounts ("View in Journal")
   * pre-filters to that account -- read once on mount, same as any other
   * initial state; the filter UI itself owns all subsequent changes.
   *
   * ── Why the dates are read too, and what breaks without them ───────────
   *
   * `JournalFilterValues` has carried `dateFrom`/`dateTo` all along and this
   * seed ignored them, which quietly capped what a drill-through link could
   * mean. It is fine for an account drill — "show me everything that touched
   * Main Bank" needs no period. It is wrong for a **variance** drill, which is
   * the one statement link where the period IS the question: the entries
   * behind a change are exactly the ones dated between the two comparison
   * columns, so a link without dates lands the reader on an unfiltered list
   * and shows them a different set of entries than the figure they clicked.
   * `StatementRow.varianceDrillTo` was therefore left unpopulated rather than
   * shipped pointing at a lie. Reading these two params is what makes it
   * honest.
   *
   * The values pass through as the `YYYY-MM-DD` strings the API's `dateFrom`/
   * `dateTo` take and the `<input type="date">` filters display — no parsing
   * here, so nothing can shift a boundary by a day on the way in.
   */
  const [filters, setFilters] = useState<JournalFilterValues>(() => {
    const moneyAccountId = searchParams.get('moneyAccountId');
    const accountId = searchParams.get('accountId');
    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    return {
      ...(moneyAccountId ? { moneyAccountId } : {}),
      ...(accountId ? { accountId } : {}),
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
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
        <h1 className="text-2xl font-semibold text-foreground">
          {isSimple ? 'What you have recorded' : 'Journal'}
        </h1>
        <Button asChild>
          <Link to="/journal/new">
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {isSimple ? 'Record something' : 'New Entry'}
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
            title={isSimple ? 'Nothing recorded yet' : 'No journal entries yet'}
            description={
              isSimple
                ? 'Record your first sale, cost or transfer and it will appear here.'
                : 'Post your first income, expense, or transfer to see it here.'
            }
            actionLabel={isSimple ? 'Record something' : 'New Entry'}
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
