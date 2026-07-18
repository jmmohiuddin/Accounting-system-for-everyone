import { useQuery } from '@tanstack/react-query';
import type { AccountType } from '@nfos/shared';
import { accountsApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useAccounts(type?: AccountType) {
  return useQuery({
    queryKey: queryKeys.accounts.list(type),
    queryFn: () => accountsApi.listAccounts(type),
  });
}

export function useAccount(code: string | undefined) {
  return useQuery({
    queryKey: queryKeys.accounts.detail(code ?? ''),
    queryFn: () => accountsApi.getAccountByCode(code!),
    enabled: Boolean(code),
  });
}
