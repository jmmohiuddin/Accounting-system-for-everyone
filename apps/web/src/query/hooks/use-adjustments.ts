import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as adjustmentsApi from '@/api/endpoints/adjustments.js';
import type {
  AccruedExpenseInput,
  AccruedRevenueInput,
  AdjustmentItemType,
  CollectAccruedRevenueInput,
  CreateDeferredRevenueItemInput,
  CreatePrepaidItemInput,
  DeferredRevenueListFilter,
  SettleAccruedExpenseInput,
} from '@/api/endpoints/adjustments.js';

/**
 * The Adjustment Engine (M14, FR-130…FR-136, FR-141).
 *
 * Key factories are exported for the same reason as in `use-close.ts` — so
 * `query/keys.ts` can expose them as `queryKeys.adjustments` in one line
 * without this workstream editing that shared file. The SDK is imported
 * from its module rather than from the `@/api` barrel for the same reason;
 * see `use-close.ts` for the whole note.
 *
 * ── Proposals are a read, and they are keyed by period ─────────────────
 *
 * `useAdjustmentProposals` computes what is DUE in a window; it posts
 * nothing (TR-ADJ-01). Every mutation below invalidates the whole
 * `adjustments` tree rather than one key, because accepting a single
 * proposal removes it from the proposal list, flips one schedule row from
 * scheduled to posted, and can change what the NEXT period proposes — one
 * write, three views.
 */

export const adjustmentKeys = {
  prepaidItems: (includeArchived = false) =>
    ['adjustments', 'prepaid-items', { includeArchived }] as const,
  deferredRevenueItems: (filter: DeferredRevenueListFilter = {}) =>
    ['adjustments', 'deferred-revenue-items', filter] as const,
  schedule: (itemType: AdjustmentItemType, itemId: string) =>
    ['adjustments', 'schedules', itemType, itemId] as const,
  proposals: (periodStart: string, periodEnd: string) =>
    ['adjustments', 'proposals', { periodStart, periodEnd }] as const,
};

/** An adjusting entry is a real posting, so it moves the same figures any
 * other posting moves. */
function invalidateAfterPosting(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: ['adjustments'] });
  void queryClient.invalidateQueries({ queryKey: ['journal'] });
  void queryClient.invalidateQueries({ queryKey: ['reports'] });
  void queryClient.invalidateQueries({ queryKey: ['financial'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  void queryClient.invalidateQueries({ queryKey: ['timeline'] });
}

export function usePrepaidItems(includeArchived = false) {
  return useQuery({
    queryKey: adjustmentKeys.prepaidItems(includeArchived),
    queryFn: () => adjustmentsApi.listPrepaidItems(includeArchived || undefined),
  });
}

export function useDeferredRevenueItems(filter: DeferredRevenueListFilter = {}) {
  return useQuery({
    queryKey: adjustmentKeys.deferredRevenueItems(filter),
    queryFn: () => adjustmentsApi.listDeferredRevenueItems(filter),
  });
}

export function useAdjustmentSchedule(itemType: AdjustmentItemType, itemId: string | undefined) {
  return useQuery({
    queryKey: adjustmentKeys.schedule(itemType, itemId ?? ''),
    queryFn: () => adjustmentsApi.listSchedule(itemType, itemId!),
    enabled: Boolean(itemId),
  });
}

export function useAdjustmentProposals(
  periodStart: string | undefined,
  periodEnd: string | undefined,
) {
  return useQuery({
    queryKey: adjustmentKeys.proposals(periodStart ?? '', periodEnd ?? ''),
    queryFn: () => adjustmentsApi.listProposals(periodStart!, periodEnd!),
    enabled: Boolean(periodStart && periodEnd),
  });
}

export function useCreatePrepaidItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePrepaidItemInput) => adjustmentsApi.createPrepaidItem(input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useCreateDeferredRevenueItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDeferredRevenueItemInput) =>
      adjustmentsApi.createDeferredRevenueItem(input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function usePostAdjustment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ scheduleId, entryDate }: { scheduleId: string; entryDate?: string }) =>
      adjustmentsApi.postAdjustment(scheduleId, entryDate),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useSkipAdjustment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (scheduleId: string) => adjustmentsApi.skipAdjustment(scheduleId),
    // A skip posts nothing, so the ledger-wide caches are left alone —
    // only the plan changed.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adjustments'] });
    },
  });
}

export function useRecordAccruedExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AccruedExpenseInput) => adjustmentsApi.recordAccruedExpense(input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useSettleAccruedExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SettleAccruedExpenseInput) => adjustmentsApi.settleAccruedExpense(input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useRecordAccruedRevenue() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AccruedRevenueInput) => adjustmentsApi.recordAccruedRevenue(input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useCollectAccruedRevenue() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CollectAccruedRevenueInput) => adjustmentsApi.collectAccruedRevenue(input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}
