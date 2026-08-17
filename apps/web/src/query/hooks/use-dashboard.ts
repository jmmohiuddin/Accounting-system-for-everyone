import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useDashboard() {
  return useQuery({ queryKey: queryKeys.dashboard, queryFn: () => dashboardApi.getDashboard() });
}

/**
 * "What needs your attention" (FR-176).
 *
 * Keyed UNDER `['dashboard', …]` so that every mutation which already
 * invalidates `['dashboard']` — recording an expense, adding money,
 * settling a bill — refreshes this panel too. An attention panel that goes
 * on saying a bill is overdue after the founder has just paid it teaches
 * them not to believe it, and a panel nobody believes is worse than none.
 *
 * The literal is spelled here rather than added to `query/keys.ts` because
 * several workstreams are editing that file at once; it is prefix-
 * compatible with `queryKeys.dashboard` either way, which is the property
 * the invalidation above actually depends on.
 */
const needsAttentionKey = ['dashboard', 'attention'] as const;

export function useNeedsAttention() {
  return useQuery({
    queryKey: needsAttentionKey,
    queryFn: () => dashboardApi.getNeedsAttention(),
  });
}
