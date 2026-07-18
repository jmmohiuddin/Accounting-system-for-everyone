import { useQuery } from '@tanstack/react-query';
import { financialApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useMoneySnapshot() {
  return useQuery({
    queryKey: queryKeys.financial.moneySnapshot,
    queryFn: () => financialApi.getMoneySnapshot(),
  });
}

export function useRunway(trailingMonths?: number) {
  return useQuery({
    queryKey: queryKeys.financial.runway(trailingMonths),
    queryFn: () => financialApi.getRunway(trailingMonths),
  });
}
