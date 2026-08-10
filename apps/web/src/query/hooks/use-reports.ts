import { useQuery } from '@tanstack/react-query';
import { reportsApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useTrialBalance() {
  return useQuery({
    queryKey: queryKeys.reports.trialBalance,
    queryFn: () => reportsApi.getTrialBalance(),
  });
}

export function useFounderEquityStatement(founderId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.reports.founderEquity(founderId ?? ''),
    queryFn: () => reportsApi.getFounderEquityStatement(founderId!),
    enabled: Boolean(founderId),
  });
}

export function useProfitAndLoss(startDate: string, endDate: string) {
  return useQuery({
    queryKey: queryKeys.reports.profitAndLoss(startDate, endDate),
    queryFn: () => reportsApi.getProfitAndLoss(startDate, endDate),
  });
}

export function useVatSummary(startDate: string, endDate: string) {
  return useQuery({
    queryKey: queryKeys.reports.vatSummary(startDate, endDate),
    queryFn: () => reportsApi.getVatSummary(startDate, endDate),
  });
}
