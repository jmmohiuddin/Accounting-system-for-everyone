import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PolicyValueDto } from '@nfos/shared';
import { policiesApi } from '@/api';

/**
 * Business settings (FR-03, FR-04).
 *
 * The key literal is spelled here rather than added to `query/keys.ts`
 * because several workstreams are editing that file at once; it is the
 * literal that will move there.
 */
const policiesKey = ['policies'] as const;

export function usePolicies() {
  return useQuery({ queryKey: policiesKey, queryFn: () => policiesApi.listPolicies() });
}

export function useUpdatePolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: PolicyValueDto }) =>
      policiesApi.updatePolicy(key, value),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: policiesKey });
      // Changing a setting changes what the product computes. The matching
      // tolerance decides which bank lines pair up, and the capitalization
      // threshold decides what a purchase is recommended as — so anything
      // derived from either has to be re-asked, not re-rendered from a
      // cache filled under the old value.
      void queryClient.invalidateQueries({ queryKey: ['capitalisation-guidance'] });
      void queryClient.invalidateQueries({ queryKey: ['reconciliation'] });
      void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    },
  });
}

/**
 * FR-111 — the recommendation for one amount, against the threshold as it
 * stands right now.
 *
 * `enabled` is gated on a non-empty amount so that an empty preview box
 * makes no request at all, and the query key carries the amount so two
 * different amounts cannot read each other's answer.
 */
export function useCapitalisationGuidance(amount: string) {
  return useQuery({
    queryKey: ['capitalisation-guidance', amount],
    queryFn: () => policiesApi.getCapitalisationGuidance(amount),
    enabled: /^\d+(\.\d{1,2})?$/.test(amount),
  });
}
