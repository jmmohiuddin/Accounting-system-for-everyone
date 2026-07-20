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
 */
export function AuditTrailPage() {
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
        <p className="mt-1 text-sm text-muted-foreground">
          Every recorded action, hash-chained so tampering is detectable (Architecture §22).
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
