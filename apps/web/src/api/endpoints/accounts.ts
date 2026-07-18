import type { AccountSummaryDto, AccountType } from '@nfos/shared';
import { request } from '../http.js';

export function listAccounts(type?: AccountType): Promise<AccountSummaryDto[]> {
  return request<AccountSummaryDto[]>('/accounts', { query: { type } });
}

export function getAccountByCode(code: string): Promise<AccountSummaryDto> {
  return request<AccountSummaryDto>(`/accounts/${code}`);
}
