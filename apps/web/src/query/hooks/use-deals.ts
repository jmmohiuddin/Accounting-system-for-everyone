import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateDealInputDto, UpdateDealInputDto } from '@nfos/shared';
import { dealsApi } from '@/api';
import type { DealListFilter } from '@/api/endpoints/deals.js';
import { queryKeys } from '../keys.js';

/** Deal (Client Management & Business Operations, founder decisions
 * 2026-07-31/2026-08-09). "One Client -> Many Deals -> Many Invoices". */

export function useDeals(filter: DealListFilter = {}) {
  return useQuery({
    queryKey: queryKeys.deals.list(filter),
    queryFn: () => dealsApi.listDeals(filter),
  });
}

export function useDeal(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.deals.detail(id ?? ''),
    queryFn: () => dealsApi.getDeal(id!),
    enabled: Boolean(id),
  });
}

export function useCreateDeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDealInputDto) => dealsApi.createDeal(input),
    onSuccess: (deal) => {
      void queryClient.invalidateQueries({ queryKey: ['deals', 'list'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientDue.activity(deal.clientId) });
    },
  });
}

export function useUpdateDeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateDealInputDto }) =>
      dealsApi.updateDeal(id, input),
    onSuccess: (deal) => {
      void queryClient.invalidateQueries({ queryKey: ['deals', 'list'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deals.detail(deal.id) });
    },
  });
}

export function useMarkDealCompleted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => dealsApi.markDealCompleted(id),
    onSuccess: (deal) => {
      void queryClient.invalidateQueries({ queryKey: ['deals', 'list'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deals.detail(deal.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientDue.activity(deal.clientId) });
    },
  });
}

export function useArchiveDeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => dealsApi.archiveDeal(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['deals'] });
    },
  });
}
