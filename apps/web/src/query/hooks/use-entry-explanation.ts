import { useQuery } from '@tanstack/react-query';
import { entryExplanationApi } from '@/api';
import { queryKeys } from '../keys.js';

/**
 * The plain-language confirmation for one posted entry.
 *
 * Read-only and, deliberately, a separate query from `useJournalEntry`:
 * the confirmation is a fresh read of the ledger AFTER the posting
 * landed, including the resulting balances, which no posting response
 * carries. Fetching it by id right after a mutation is what makes the
 * screen a report on what happened rather than an echo of what was
 * asked for.
 */
export function useEntryExplanation(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.entryExplanation.detail(id ?? ''),
    queryFn: () => entryExplanationApi.getEntryExplanation(id!),
    enabled: Boolean(id),
  });
}
