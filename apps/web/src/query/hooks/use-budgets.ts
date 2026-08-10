import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateBudgetInputDto, UpdateBudgetInputDto } from '@nfos/shared';
import { budgetsApi } from '@/api';
import type { BudgetListFilter } from '@/api/endpoints/budgets.js';
import { queryKeys } from '../keys.js';

/** Budget (Architecture §16, founder decision 2026-08-10). Never posts to
 * the ledger, so unlike office expenses/deals a mutation here never needs
 * to invalidate 'dashboard' or 'timeline'. */

export function useBudgets(filter: BudgetListFilter = {}) {
  return useQuery({
    queryKey: queryKeys.budgets.list(filter),
    queryFn: () => budgetsApi.listBudgets(filter),
  });
}

export function useCreateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBudgetInputDto) => budgetsApi.createBudget(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    },
  });
}

export function useUpdateBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateBudgetInputDto }) =>
      budgetsApi.updateBudget(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    },
  });
}

export function useArchiveBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => budgetsApi.archiveBudget(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['budgets'] });
    },
  });
}
