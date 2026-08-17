import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as openingBalancesApi from '@/api/endpoints/opening-balances.js';
import type { OpeningBalanceLineInput } from '@/api/endpoints/opening-balances.js';

/**
 * Queued for `query/keys.ts` in the shared-file batch (see the UI-B handoff
 * note) rather than added inline, because five UI workstreams are editing
 * that file at once. The literals are the ones that will move there.
 */
const suspenseKey = ['opening-balances', 'suspense'] as const;

/**
 * How much of the starting balances is still unexplained.
 *
 * Read on the wizard itself and worth reading anywhere the books are
 * summarised: a non-zero figure here is the single visible trace of a
 * migration that did not add up, and it stays visible until someone
 * resolves it.
 */
export function useOpeningBalanceSuspense() {
  return useQuery({
    queryKey: suspenseKey,
    queryFn: () => openingBalancesApi.getOpeningBalanceSuspense(),
  });
}

/**
 * The preview is a MUTATION rather than a query, and the shape of the hook
 * is the point.
 *
 * It is a POST because the lines are a body, not a URL, and it writes
 * nothing — `preview()` on the service has no database at all. Modelling it
 * as a mutation is what keeps it explicit: the user asks for it, once, by
 * pressing a button, and the answer they get is the one they then decide
 * on. A `useQuery` keyed by the lines would re-run it silently on every
 * keystroke and quietly turn "check before you commit" into background
 * noise.
 */
export function usePreviewOpeningBalances() {
  return useMutation({
    mutationFn: (lines: OpeningBalanceLineInput[]) =>
      openingBalancesApi.previewOpeningBalances(lines),
  });
}

/**
 * The one write. It touches the whole ledger — balances, money locations,
 * every statement — so it invalidates broadly rather than surgically.
 */
export function usePostOpeningBalances() {
  const queryClient = useQueryClient();
  return useMutation({
    // Wrapped rather than passed by reference: TanStack hands a mutation
    // context object as a second argument, and an SDK function that took
    // one would silently receive it.
    mutationFn: (input: { asOfDate: string; lines: OpeningBalanceLineInput[] }) =>
      openingBalancesApi.postOpeningBalances(input),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}
