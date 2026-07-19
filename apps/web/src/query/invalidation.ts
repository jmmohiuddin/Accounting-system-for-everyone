import type { QueryClient } from '@tanstack/react-query';
import type { EventType } from '@nfos/shared';

/**
 * The realtime -> cache-invalidation map. This is the ENTIRE trust
 * boundary for WebSocket data: an incoming event's `payload` is never
 * read into any query cache or component state directly (Phase 1E rule:
 * "never trust WebSocket payloads") — only its `eventType` is used, to
 * decide which query keys are now stale. The actual data always comes
 * from a REST refetch through the SDK, which is what `invalidateQueries`
 * triggers for any currently-mounted query. REST remains the one source
 * of truth; WebSocket is only ever a "go check again" signal.
 *
 * Broad by design, same reasoning as `use-journal.ts`'s
 * `invalidateLedgerWideQueries` — a single journal event can move a money
 * balance, founder equity, the trial balance, the dashboard, and the
 * timeline simultaneously, so guessing a narrower set would just mean an
 * occasional stale figure for no real benefit at this system's scale.
 */
const EVENT_INVALIDATION_MAP: Record<EventType, string[]> = {
  'journal.posted': [
    'journal',
    'timeline',
    'money-accounts',
    'founders',
    'reports',
    'financial',
    'dashboard',
  ],
  'journal.reversed': [
    'journal',
    'timeline',
    'money-accounts',
    'founders',
    'reports',
    'financial',
    'dashboard',
  ],
  'money-account.created': ['money-accounts', 'dashboard'],
  'money-account.archived': ['money-accounts', 'dashboard'],
  'money-account.renamed': ['money-accounts', 'dashboard'],
  'founder.updated': ['founders'],
  'equity.changed': ['founders', 'reports', 'dashboard'],
  'reference-number.assigned': ['journal'],
  'dashboard.changed': ['dashboard'],
  'timeline.changed': ['timeline'],
  'report.generated': ['reports'],
  'tag.created': ['tags'],
  'tag.renamed': ['tags'],
  'tag.archived': ['tags'],
  'tag.attached': ['tags'],
  'tag.detached': ['tags'],
};

/**
 * Accepts a plain `string`, not just `EventType` — the caller is parsing
 * an untrusted WebSocket message and cannot statically prove its `type`
 * field is one of the known event types. An unrecognized value is a safe
 * no-op (nothing in the map, nothing invalidated), never a throw.
 */
export function invalidateForEvent(queryClient: QueryClient, eventType: string): void {
  const prefixes =
    (EVENT_INVALIDATION_MAP as Record<string, string[] | undefined>)[eventType] ?? [];
  for (const prefix of prefixes) {
    void queryClient.invalidateQueries({ queryKey: [prefix] });
  }
}
