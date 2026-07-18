import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api';

/**
 * The single QueryClient instance for the app — all business state lives
 * here (Phase 1E platform rule: "business state lives in TanStack Query,
 * UI state stays local"). Nothing in this app calls the SDK directly from
 * a component; every read goes through a `useQuery` hook in `src/query/
 * hooks/`, built on the typed SDK functions from `src/api/`.
 *
 * Retry policy: a 4xx is the server correctly saying "this request is
 * wrong" — retrying it changes nothing and just delays the error reaching
 * the UI. A 401 specifically never gets here as a retryable case in
 * practice: `http.ts`'s `request()` already attempts one silent
 * refresh-and-retry at the fetch layer, so a 401 surfacing to TanStack
 * Query means the session genuinely could not be restored — AuthContext
 * has already moved to `unauthenticated` by the time this fires, and
 * retrying would be pointless. 5xx and network failures ARE worth a
 * bounded retry with backoff — could be transient.
 */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  if (error instanceof ApiError) {
    return error.status >= 500;
  }
  // Not an ApiError -> a network-level failure (offline, DNS, CORS) -- worth retrying.
  return true;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetry,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10_000),
      // A private 2-founder system's data changes only when a founder
      // (or their co-founder, on another device) acts — 30s keeps
      // navigation snappy from cache without serving badly stale money
      // figures. Realtime invalidation (src/query/invalidation.ts)
      // supersedes this the instant something actually changes.
      staleTime: 30_000,
      refetchOnWindowFocus: true,
    },
    mutations: {
      // A mutation is a founder-initiated write; retrying it silently
      // risks a double-post the founder never asked for. If it fails,
      // surface the error and let them explicitly retry.
      retry: false,
    },
  },
});
