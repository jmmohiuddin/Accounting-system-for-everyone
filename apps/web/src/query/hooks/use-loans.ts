import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as loansApi from '@/api/endpoints/loans.js';
import type { CreateLoanInput, RecordRepaymentInput } from '@/api/endpoints/loans.js';

/**
 * The Loan register (FR-134).
 *
 * Key factories are exported so `query/keys.ts` can expose them as
 * `queryKeys.loans` in one line, and the SDK is imported from its module
 * rather than from the `@/api` barrel — same arrangement, and the same
 * reason, as `use-close.ts`.
 *
 * ── Why the split is keyed by date ─────────────────────────────────────
 *
 * `currentLongTermSplit` is a figure AT a reporting date (F-42, AC-154):
 * the same loan splits differently on 31 March and on 31 December. Keying
 * it by loan alone would serve one date's answer under another date's
 * question, which on a Balance Sheet line is a wrong number rather than a
 * stale one.
 */

export const loanKeys = {
  list: (includeArchived = false) => ['loans', 'list', { includeArchived }] as const,
  detail: (id: string) => ['loans', 'detail', id] as const,
  currentLongTermSplit: (id: string, asOfDate: string) =>
    ['loans', 'detail', id, 'current-long-term-split', asOfDate] as const,
};

function invalidateAfterPosting(queryClient: ReturnType<typeof useQueryClient>): void {
  void queryClient.invalidateQueries({ queryKey: ['loans'] });
  void queryClient.invalidateQueries({ queryKey: ['journal'] });
  void queryClient.invalidateQueries({ queryKey: ['reports'] });
  void queryClient.invalidateQueries({ queryKey: ['financial'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  void queryClient.invalidateQueries({ queryKey: ['timeline'] });
}

export function useLoans(includeArchived = false) {
  return useQuery({
    queryKey: loanKeys.list(includeArchived),
    queryFn: () => loansApi.listLoans(includeArchived || undefined),
  });
}

export function useLoan(id: string | undefined) {
  return useQuery({
    queryKey: loanKeys.detail(id ?? ''),
    queryFn: () => loansApi.getLoan(id!),
    enabled: Boolean(id),
  });
}

export function useLoanCurrentLongTermSplit(id: string | undefined, asOfDate: string) {
  return useQuery({
    queryKey: loanKeys.currentLongTermSplit(id ?? '', asOfDate),
    queryFn: () => loansApi.getCurrentLongTermSplit(id!, asOfDate),
    enabled: Boolean(id && asOfDate),
  });
}

export function useCreateLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLoanInput) => loansApi.createLoan(input),
    // A drawdown posts Dr Money / Cr Notes Payable atomically with the
    // schedule, so it moves the money snapshot like any other posting.
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useAccrueLoanInterest(loanId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (periodEnd: string) => loansApi.accrueInterest(loanId, periodEnd),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useRecordLoanRepayment(loanId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordRepaymentInput) => loansApi.recordRepayment(loanId, input),
    onSuccess: () => invalidateAfterPosting(queryClient),
  });
}

export function useArchiveLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => loansApi.archiveLoan(id),
    // DL-01 soft-delete — nothing is posted and nothing is removed from
    // the books, so only the register's own list changes.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
    },
  });
}
