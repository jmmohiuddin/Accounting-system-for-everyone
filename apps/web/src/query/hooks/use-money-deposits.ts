import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateMoneyDepositInputDto } from '@nfos/shared';
import { moneyDepositsApi } from '@/api';
import type { MoneyDepositListFilter } from '@/api/endpoints/money-deposits.js';
import { queryKeys } from '../keys.js';

/** Money Deposit register — "Add Money to an Account" (founder direction
 * 2026-08-12). */

export function useMoneyDeposits(filter: MoneyDepositListFilter = {}) {
  return useQuery({
    queryKey: queryKeys.moneyDeposits.list(filter),
    queryFn: () => moneyDepositsApi.listMoneyDeposits(filter),
  });
}

export function useMoneyDeposit(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.moneyDeposits.detail(id ?? ''),
    queryFn: () => moneyDepositsApi.getMoneyDeposit(id!),
    enabled: Boolean(id),
  });
}

export function useCreateMoneyDeposit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateMoneyDepositInputDto) => moneyDepositsApi.createMoneyDeposit(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['money-deposits', 'list'] });
      // Posts a real journal entry — Dashboard/Timeline also need to
      // refresh, same as any other posting.
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useArchiveMoneyDeposit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => moneyDepositsApi.archiveMoneyDeposit(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['money-deposits'] });
    },
  });
}
