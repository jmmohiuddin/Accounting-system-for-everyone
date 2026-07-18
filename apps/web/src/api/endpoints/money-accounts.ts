import type { MoneyAccountDto, MoneyAccountType } from '@nfos/shared';
import { request } from '../http.js';

export function listMoneyAccounts(includeArchived = false): Promise<MoneyAccountDto[]> {
  return request<MoneyAccountDto[]>('/money-accounts', { query: { includeArchived } });
}

export function getMoneyAccount(id: string): Promise<MoneyAccountDto> {
  return request<MoneyAccountDto>(`/money-accounts/${id}`);
}

export function createMoneyAccount(input: {
  type: MoneyAccountType;
  name: string;
}): Promise<MoneyAccountDto> {
  return request<MoneyAccountDto>('/money-accounts', { method: 'POST', body: input });
}

export function archiveMoneyAccount(id: string): Promise<void> {
  return request<void>(`/money-accounts/${id}/archive`, { method: 'POST' });
}
