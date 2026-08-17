import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { journalApi } from '@/api';
import type {
  JournalListFilters,
  FounderEquityActionInput,
  RecordClientPaymentInput,
  RecordExpenseInput,
  RecordIncomeInput,
  RecordTransferInput,
  RecordVendorPaymentInput,
  PostManualEntryInput,
} from '@/api/endpoints/journal.js';
import { queryKeys } from '../keys.js';

export function useJournalEntries(filters: JournalListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.journal.list(filters),
    queryFn: () => journalApi.listJournalEntries(filters),
  });
}

export function useJournalEntry(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.journal.detail(id ?? ''),
    queryFn: () => journalApi.getJournalEntry(id!),
    enabled: Boolean(id),
  });
}

export function useJournalEntryByReference(referenceNumber: string | undefined) {
  return useQuery({
    queryKey: queryKeys.journal.byReference(referenceNumber ?? ''),
    queryFn: () => journalApi.getJournalEntryByReference(referenceNumber!),
    enabled: Boolean(referenceNumber),
  });
}

/**
 * Posting ANY journal entry can move a money account's balance, a
 * founder's equity, the trial balance, the dashboard, and the timeline —
 * there is no such thing as a narrowly-scoped invalidation for a ledger
 * write. Every posting mutation below invalidates this same broad set
 * rather than trying to guess which figures a given entry type touched;
 * realtime events (src/query/invalidation.ts) additionally cover the
 * OTHER founder's open tab the instant the WebSocket message arrives.
 */
function invalidateLedgerWideQueries(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: ['journal'] });
  void queryClient.invalidateQueries({ queryKey: ['timeline'] });
  void queryClient.invalidateQueries({ queryKey: ['money-accounts'] });
  void queryClient.invalidateQueries({ queryKey: ['founders'] });
  void queryClient.invalidateQueries({ queryKey: ['reports'] });
  void queryClient.invalidateQueries({ queryKey: ['financial'] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
}

function usePostingMutation<TInput>(
  postFn: (input: TInput) => ReturnType<typeof journalApi.recordExpense>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postFn,
    onSuccess: () => invalidateLedgerWideQueries(queryClient),
  });
}

export function useRecordExpense() {
  return usePostingMutation<RecordExpenseInput>(journalApi.recordExpense);
}
export function useRecordIncome() {
  return usePostingMutation<RecordIncomeInput>(journalApi.recordIncome);
}
export function useRecordTransfer() {
  return usePostingMutation<RecordTransferInput>(journalApi.recordTransfer);
}
export function useInvestCapital() {
  return usePostingMutation<FounderEquityActionInput>(journalApi.investCapital);
}
export function useReturnCapital() {
  return usePostingMutation<FounderEquityActionInput>(journalApi.returnCapital);
}
export function useWithdrawProfit() {
  return usePostingMutation<FounderEquityActionInput>(journalApi.withdrawProfit);
}
export function useRecordVendorPayment() {
  return usePostingMutation<RecordVendorPaymentInput>(journalApi.recordVendorPayment);
}
export function useRecordClientPayment() {
  return usePostingMutation<RecordClientPaymentInput>(journalApi.recordClientPayment);
}

/** FR-40 — the manual, multi-line entry. Invalidates exactly the same set
 * as every other posting mutation: this one can touch any account at all,
 * so it is the last place to try to narrow it. */
export function usePostManualEntry() {
  return usePostingMutation<PostManualEntryInput>(journalApi.postManualEntry);
}

export function useReverseJournalEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      journalApi.reverseJournalEntry(id, reason),
    onSuccess: () => invalidateLedgerWideQueries(queryClient),
  });
}
