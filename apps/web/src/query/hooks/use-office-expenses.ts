import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateOfficeExpenseInputDto } from '@nfos/shared';
import { officeExpensesApi } from '@/api';
import type { OfficeExpenseListFilter } from '@/api/endpoints/office-expenses.js';
import { queryKeys } from '../keys.js';

/** Office Expense Register (founder decision 2026-08-09). */

export function useOfficeExpenses(filter: OfficeExpenseListFilter = {}) {
  return useQuery({
    queryKey: queryKeys.officeExpenses.list(filter),
    queryFn: () => officeExpensesApi.listOfficeExpenses(filter),
  });
}

export function useOfficeExpense(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.officeExpenses.detail(id ?? ''),
    queryFn: () => officeExpensesApi.getOfficeExpense(id!),
    enabled: Boolean(id),
  });
}

export function useCreateOfficeExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateOfficeExpenseInputDto) =>
      officeExpensesApi.createOfficeExpense(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['office-expenses', 'list'] });
      // Posts a real journal entry — Dashboard/Timeline also need to
      // refresh, same as any other posting.
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useArchiveOfficeExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => officeExpensesApi.archiveOfficeExpense(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['office-expenses'] });
    },
  });
}
