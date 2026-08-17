import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api';
import * as closeApi from '@/api/endpoints/close.js';

/**
 * Period Close (PRD M15, FR-140…FR-147).
 *
 * ── Why this imports the endpoint module directly ──────────────────────
 *
 * Every other hook reads its SDK namespace off the `@/api` barrel. This
 * one cannot yet: `api/index.ts` is one of the five registration files
 * serialised through the UI lead this cycle, so `closeApi` is not on the
 * barrel until that one-line export lands. The import below resolves to
 * the identical module either way — switch it to
 * `import { closeApi } from '@/api'` once the barrel line is applied.
 *
 * ── Where these query keys live ────────────────────────────────────────
 *
 * Declared here rather than in `query/keys.ts` only because that file is
 * serialised through the UI lead this cycle. They are exported so
 * `keys.ts` can expose them as `queryKeys.close` in one line, keeping the
 * "one factory, used by hooks AND by realtime invalidation" rule that file
 * exists to enforce.
 *
 * ── What a close invalidates, and why it is so wide ────────────────────
 *
 * Posting the closing entries moves every temporary account to zero and
 * rewrites Retained Earnings. Locking a period changes whether ANY screen
 * may post into it. Reopening reverses four entries. None of those are
 * local events, so the mutations below drop the ledger-wide caches too —
 * a Balance Sheet cached from before a close is not stale-ish, it is
 * describing a different set of books.
 */

export const closeKeys = {
  periods: ['close', 'periods'] as const,
  currentPeriod: ['close', 'periods', 'current'] as const,
  checklist: (periodId: string) => ['close', 'periods', periodId, 'checklist'] as const,
  runs: (periodId: string) => ['close', 'periods', periodId, 'runs'] as const,
};

/** Everything a close touches outside its own module. */
function invalidateLedgerWide(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: ['journal'] });
  void queryClient.invalidateQueries({ queryKey: ['reports'] });
  void queryClient.invalidateQueries({ queryKey: ['financial'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  void queryClient.invalidateQueries({ queryKey: ['timeline'] });
}

export function useFiscalPeriods() {
  return useQuery({
    queryKey: closeKeys.periods,
    queryFn: () => closeApi.listFiscalPeriods(),
  });
}

/**
 * The period containing today, or `null` when none does.
 *
 * A 404 becomes `null` DATA rather than an error, because "no fiscal
 * period covers today" is a correct answer to a reasonable question, not a
 * failure. Left as an error it would put a red box on screen for a
 * books-are-fine situation, and would make `isError` here indistinguishable
 * from a real outage on the query beside it.
 */
export function useCurrentFiscalPeriod() {
  return useQuery({
    queryKey: closeKeys.currentPeriod,
    queryFn: async () => {
      try {
        return await closeApi.getCurrentFiscalPeriod();
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
}

export function useCloseChecklist(periodId: string | undefined) {
  return useQuery({
    queryKey: closeKeys.checklist(periodId ?? ''),
    queryFn: () => closeApi.getChecklist(periodId!),
    enabled: Boolean(periodId),
    // ── Never served from cache, deliberately ───────────────────────────
    //
    // The service recomputes blockers on EVERY read
    // (`close.service.ts:184-217`) and never persists them, because a
    // blocker clears through an action taken somewhere this module never
    // observes — a reconciliation finished on another screen, a correcting
    // entry posted. A cached checklist would therefore tell a founder they
    // are blocked when they are not, and send them to re-do work they had
    // already done.
    //
    // `staleTime: 0` alone does NOT achieve that: it marks the data stale
    // but does not make React Query go and ask. The two `refetchOn*` flags
    // are what actually re-read it.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export function useCloseRuns(periodId: string | undefined) {
  return useQuery({
    queryKey: closeKeys.runs(periodId ?? ''),
    queryFn: () => closeApi.listCloseRuns(periodId!),
    enabled: Boolean(periodId),
    retry: false,
  });
}

export function useStartClose() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (periodId: string) => closeApi.startClose(periodId),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
      queryClient.setQueryData(closeKeys.checklist(result.fiscalPeriod.id), result.checklist);
    },
  });
}

export function useCompleteChecklistItem(periodId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemKey: string) => closeApi.completeChecklistItem(periodId, itemKey),
    // The endpoint answers with the WHOLE recomputed checklist, because
    // completing one step can unblock the next. Seeding the cache with it
    // is not an optimistic update — it is the server's own answer — and it
    // is what stops the row below flicking from "Blocked" to "Now" a
    // refetch later.
    onSuccess: (checklist) => {
      queryClient.setQueryData(closeKeys.checklist(periodId), checklist);
    },
  });
}

export function useSkipChecklistItem(periodId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemKey, reason }: { itemKey: string; reason: string }) =>
      closeApi.skipChecklistItem(periodId, itemKey, reason),
    onSuccess: (checklist) => {
      queryClient.setQueryData(closeKeys.checklist(periodId), checklist);
    },
  });
}

/**
 * Both of the engine-owned actions re-read the checklist when they FAIL,
 * and that is not defensive noise.
 *
 * Either action is only offered once this screen believes its predecessors
 * are settled. So a refusal means the server disagrees with what the
 * screen is showing — a blocker reappeared, or work landed elsewhere in
 * between. The refusal message names what the server saw; leaving the
 * stale checklist on screen beside it would put two contradictory answers
 * in front of the user, and the wrong one is the bigger, more visible one.
 */
function refetchChecklistOnRefusal(
  queryClient: ReturnType<typeof useQueryClient>,
  periodId: string,
): void {
  void queryClient.invalidateQueries({ queryKey: closeKeys.checklist(periodId) });
}

export function usePostClosingEntries(periodId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => closeApi.postClosingEntries(periodId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
      invalidateLedgerWide(queryClient);
    },
    onError: () => refetchChecklistOnRefusal(queryClient, periodId),
  });
}

export function useLockPeriod(periodId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => closeApi.lockPeriod(periodId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
      // A lock changes what every OTHER screen is allowed to do, not just
      // this one — so the invalidation is ledger-wide even though nothing
      // was posted.
      invalidateLedgerWide(queryClient);
    },
    // `lockPeriod` refuses with the outstanding steps as it sees them
    // (`close.service.ts:413-424`). Re-reading the checklist is what lets
    // the screen render that refusal as a list rather than only as the
    // server's semicolon-joined sentence.
    onError: () => refetchChecklistOnRefusal(queryClient, periodId),
  });
}

export function useReopenPeriod(periodId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => closeApi.reopenPeriod(periodId, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
      invalidateLedgerWide(queryClient);
    },
  });
}

/**
 * FR-01 / FR-146 — open a financial year.
 *
 * Invalidates only `['close']`, and that narrowness is deliberate: opening a
 * year creates periods and records nothing in the books, so no balance, no
 * report and no dashboard figure can have changed. Dropping the ledger-wide
 * caches here would make an operation that touches nothing look, to every
 * other screen, exactly like a close.
 *
 * The period LIST does change, and the "current period" answer changes with
 * it — a business that had no period covering today now has one.
 */
export function useOpenFiscalYear() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      fiscalYear,
      periodType,
    }: {
      fiscalYear: number;
      periodType?: closeApi.FiscalPeriodType;
    }) => closeApi.openFiscalYear(fiscalYear, periodType),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
    },
  });
}

/** FR-146 — year-end. Same narrow invalidation as opening a year, and for the
 * same reason: this records nothing. The figures it reports are READ from the
 * books it leaves untouched. */
export function useRollForwardYearEnd(periodId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => closeApi.rollForwardYearEnd(periodId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
    },
  });
}

/**
 * FR-145 — a prior-period adjustment.
 *
 * Ledger-wide, unlike the two above: this one DOES record an entry, and an
 * entry that moves retained earnings changes the Balance Sheet, the equity
 * statement and every dashboard figure derived from them.
 */
export function usePostPriorPeriodAdjustment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: closeApi.PriorPeriodAdjustmentInput) =>
      closeApi.postPriorPeriodAdjustment(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['close'] });
      invalidateLedgerWide(queryClient);
    },
  });
}
