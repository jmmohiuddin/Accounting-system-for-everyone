import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuditEvents } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { EmptyState } from '@/components/empty-state.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { CursorPagination } from '@/components/cursor-pagination.js';
import { AuditEventTable } from '@/components/audit/audit-event-table.js';
import { AccountingOnlyPanel } from '@/components/accounting-only-panel.js';
import { useMode } from '@/mode';

const PAGE_SIZE = 25;

function AuditTrailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading audit trail">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * The technical, hash-chained log itself (Architecture §22 AT-01/AT-02) —
 * every entry a founder sees elsewhere (Timeline, a Trace dialog) is a
 * plain-language view over exactly this data. This page is the "raw"
 * counterpart: every chained action, its sequence position, and its hash,
 * newest first. `npm run verify:audit-trail` proves the chain underneath
 * this list is unbroken; this page just renders what's already there.
 *
 * ── Why it refuses in Simple mode ──────────────────────────────────────
 *
 * `mode/navigation.ts` already gives this route `SIMPLE: null` and says
 * why: the filter is typed in backend event names, "which is Tier 1
 * vocabulary in the one place a user must type". But an unmarked nav entry
 * hides the LINK, not the page — the route itself is ungated, so a Simple
 * reader arriving by URL, back button or bookmark got a table of
 * `journal.posted` and 64-character hashes. V-01b asks for absence, and a
 * link that is merely unlisted is not absence.
 *
 * So the refusal is in place, on the same pattern `/reports/accountant-pack`
 * uses, which keeps the URL working and offers the mode switch as the way
 * through. Timeline is the same event stream in plain language and stays
 * in the Simple nav, so M-03 holds: no record is out of reach, only the
 * raw view of it.
 */
export function AuditTrailPage() {
  const { mode } = useMode();

  // Split so the refusal is a component boundary rather than a branch
  // around a rendered tree: the view below owns the query, and a component
  // that is never mounted never fires it. A `hidden` or early-returned
  // body would still have fetched every chained event in the system for a
  // reader who is not going to be shown one.
  if (mode !== 'ACCOUNTING') {
    return (
      <AccountingOnlyPanel what="It is the raw, technical record of every change ever made, named and searched in the words the software itself uses. Timeline shows you the same history, in yours." />
    );
  }
  return <AuditTrailView />;
}

function AuditTrailView() {
  const [eventType, setEventType] = useState('');
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [cursorStack, setCursorStack] = useState<string[]>([]);

  const { data, isLoading, isError, error } = useAuditEvents({
    eventType: eventType.trim() || undefined,
    cursor,
    limit: PAGE_SIZE,
  });

  function handleEventTypeChange(value: string) {
    setEventType(value);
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
        <h1 className="text-2xl font-semibold text-foreground">Audit Trail</h1>
        {/* No "(Architecture §22)". A specification reference is an
            internal identifier: it means nothing to the reader and it is
            not somewhere they can look it up. The citation belongs in this
            file's own comments, where it is useful. */}
        <p className="mt-1 text-sm text-muted-foreground">
          Every recorded action, hash-chained so tampering is detectable. Newest first.
        </p>
      </div>

      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="event-type-filter">Filter by event type</Label>
        <Input
          id="event-type-filter"
          placeholder="e.g. journal.posted"
          value={eventType}
          onChange={(e) => handleEventTypeChange(e.target.value)}
        />
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<AuditTrailSkeleton />}
      >
        {data && data.items.length === 0 && (
          <EmptyState
            icon={ShieldCheck}
            title="No audit events found"
            description="Nothing matches this filter yet."
          />
        )}
        {data && data.items.length > 0 && (
          <div className="space-y-4">
            <AuditEventTable events={data.items} />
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
