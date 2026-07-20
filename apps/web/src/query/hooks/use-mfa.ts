import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/api';
import { queryKeys } from '../keys.js';

/**
 * MFA enrollment/disable mutations (Architecture SEC-02). Login-time
 * verification (`mfaLoginVerify`) is NOT here — that happens before a
 * session exists, so it's driven directly by AuthContext, not the query
 * cache. These three act on the already-signed-in founder and invalidate
 * their `founders` cache entries afterward, since `mfaEnabled` is part of
 * FounderSummaryDto and this is the one place it can change.
 */

export function useMfaEnrollStart() {
  return useMutation({ mutationFn: () => authApi.mfaEnrollStart() });
}

export function useMfaEnrollVerify(founderId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => authApi.mfaEnrollVerify(code),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.founders.all });
      if (founderId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.founders.detail(founderId) });
      }
    },
  });
}

export function useMfaDisable(founderId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ password, code }: { password: string; code: string }) =>
      authApi.mfaDisable(password, code),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.founders.all });
      if (founderId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.founders.detail(founderId) });
      }
    },
  });
}
