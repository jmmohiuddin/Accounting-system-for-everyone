import type { FounderEquityStatementDto, TrialBalanceDto } from '@nfos/shared';
import { request } from '../http.js';

export function getTrialBalance(): Promise<TrialBalanceDto> {
  return request<TrialBalanceDto>('/reports/trial-balance');
}

export function getFounderEquityStatement(founderId: string): Promise<FounderEquityStatementDto> {
  return request<FounderEquityStatementDto>(`/reports/founder-equity/${founderId}`);
}
