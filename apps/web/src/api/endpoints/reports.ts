import type {
  FounderEquityStatementDto,
  ProfitAndLossDto,
  TrialBalanceDto,
  VatSummaryDto,
} from '@nfos/shared';
import { request } from '../http.js';

export function getTrialBalance(): Promise<TrialBalanceDto> {
  return request<TrialBalanceDto>('/reports/trial-balance');
}

export function getFounderEquityStatement(founderId: string): Promise<FounderEquityStatementDto> {
  return request<FounderEquityStatementDto>(`/reports/founder-equity/${founderId}`);
}

export function getProfitAndLoss(startDate: string, endDate: string): Promise<ProfitAndLossDto> {
  return request<ProfitAndLossDto>('/reports/profit-and-loss', { query: { startDate, endDate } });
}

export function getVatSummary(startDate: string, endDate: string): Promise<VatSummaryDto> {
  return request<VatSummaryDto>('/reports/vat-summary', { query: { startDate, endDate } });
}
