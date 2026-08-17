import { useQuery } from '@tanstack/react-query';
import type { TrialBalanceScopeDto } from '@nfos/shared';
import { reportsApi } from '@/api';
import type {
  GeneralLedgerParams,
  LedgerPeriodParams,
  StatementPeriodParams,
} from '@/api/endpoints/reports.js';
import { queryKeys } from '../keys.js';

export function useTrialBalance(params: { asOf?: string; scope?: TrialBalanceScopeDto } = {}) {
  return useQuery({
    queryKey: queryKeys.reports.trialBalance(params.asOf, params.scope),
    queryFn: () => reportsApi.getTrialBalance(params),
  });
}

export function useBalanceSheet(params: { asOf: string; comparativeAsOf?: string }) {
  return useQuery({
    queryKey: queryKeys.reports.balanceSheet(params.asOf, params.comparativeAsOf),
    queryFn: () => reportsApi.getBalanceSheet(params),
    enabled: Boolean(params.asOf),
  });
}

export function useIncomeStatement(params: StatementPeriodParams) {
  return useQuery({
    queryKey: queryKeys.reports.incomeStatement({ ...params }),
    queryFn: () => reportsApi.getIncomeStatement(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

/**
 * FR-156. Keyed on the period alone — the comparison has no basis of its own
 * to vary by, so folding a basis into the key would create cache entries that
 * can never differ.
 */
export function useBasisComparison(params: Omit<StatementPeriodParams, 'basis'>) {
  return useQuery({
    queryKey: ['reports', 'basis-comparison', params] as const,
    queryFn: () => reportsApi.getBasisComparison(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

/**
 * FR-154. Both presentations arrive in ONE response, so the toggle on the
 * page changes what is rendered and never what is fetched — and a reader
 * flipping between them is never shown two views of two different moments.
 */
export function useCashFlow(params: StatementPeriodParams) {
  return useQuery({
    queryKey: queryKeys.reports.cashFlow({ ...params }),
    queryFn: () => reportsApi.getCashFlow(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

export function useRetainedEarnings(params: StatementPeriodParams) {
  return useQuery({
    queryKey: queryKeys.reports.retainedEarnings({ ...params }),
    queryFn: () => reportsApi.getRetainedEarnings(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

export function useFinancialStatements(
  params: StatementPeriodParams & {
    balanceSheetAsOf?: string;
    comparativeBalanceSheetAsOf?: string;
  },
) {
  return useQuery({
    queryKey: queryKeys.reports.financialStatements({ ...params }),
    queryFn: () => reportsApi.getFinancialStatements(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

/**
 * FR-50 — one account's ledger for a period.
 *
 * `enabled` on all three inputs, not just the id: a ledger with no period
 * has no opening balance, so a request with half a period would be a
 * guaranteed 400 fired on every render while a date picker is being typed
 * into.
 */
export function useAccountLedger(accountId: string | undefined, params: LedgerPeriodParams) {
  return useQuery({
    queryKey: queryKeys.reports.accountLedger(accountId ?? '', { ...params }),
    queryFn: () => reportsApi.getAccountLedger(accountId!, params),
    enabled: Boolean(accountId && params.startDate && params.endDate),
  });
}

/** FR-52 — every account's ledger for a period. */
export function useGeneralLedger(params: GeneralLedgerParams) {
  return useQuery({
    queryKey: queryKeys.reports.generalLedger({ ...params }),
    queryFn: () => reportsApi.getGeneralLedger(params),
    enabled: Boolean(params.startDate && params.endDate),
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
