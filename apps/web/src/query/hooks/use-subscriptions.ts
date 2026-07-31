import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateSubscriptionInputDto,
  MarkRenewedInputDto,
  UpdateSubscriptionInputDto,
} from '@nfos/shared';
import { subscriptionsApi } from '@/api';
import type { SubscriptionListFilters } from '@/api/endpoints/subscriptions.js';
import { queryKeys } from '../keys.js';

/** Subscriptions & Renewals Register (Architecture §15, founder decisions
 * 2026-07-30). */

export function useSubscriptions(filter: SubscriptionListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.subscriptions.list(filter),
    queryFn: () => subscriptionsApi.listSubscriptions(filter),
  });
}

export function useSubscription(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.subscriptions.detail(id ?? ''),
    queryFn: () => subscriptionsApi.getSubscription(id!),
    enabled: Boolean(id),
  });
}

export function useCreateSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSubscriptionInputDto) => subscriptionsApi.createSubscription(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['subscriptions', 'list'] });
    },
  });
}

export function useUpdateSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateSubscriptionInputDto }) =>
      subscriptionsApi.updateSubscription(id, input),
    onSuccess: (subscription) => {
      void queryClient.invalidateQueries({ queryKey: ['subscriptions', 'list'] });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.subscriptions.detail(subscription.id),
      });
    },
  });
}

export function useArchiveSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => subscriptionsApi.archiveSubscription(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    },
  });
}

export function useMarkRenewed(subscriptionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: MarkRenewedInputDto) => subscriptionsApi.markRenewed(subscriptionId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.subscriptions.detail(subscriptionId),
      });
      void queryClient.invalidateQueries({ queryKey: ['subscriptions', 'list'] });
      // A renewal posts a real journal entry — Dashboard/Timeline also need
      // to refresh, same as any other posting (Money Snapshot, balances).
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}
