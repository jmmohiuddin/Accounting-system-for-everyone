import type { CreateMoneyDepositInputDto, MoneyDepositDto } from '@nfos/shared';
import { request } from '../http.js';

/** Money Deposit register — "Add Money to an Account" (founder direction
 * 2026-08-12). Posts through the existing Journal/Transaction Engine —
 * never a second ledger. */

export type MoneyDepositListFilter = {
  moneyAccountId?: string;
  includeArchived?: boolean;
};

export function createMoneyDeposit(input: CreateMoneyDepositInputDto): Promise<MoneyDepositDto> {
  return request<MoneyDepositDto>('/money-deposits', { method: 'POST', body: input });
}

export function listMoneyDeposits(filter: MoneyDepositListFilter = {}): Promise<MoneyDepositDto[]> {
  return request<MoneyDepositDto[]>('/money-deposits', { query: filter });
}

export function getMoneyDeposit(id: string): Promise<MoneyDepositDto> {
  return request<MoneyDepositDto>(`/money-deposits/${id}`);
}

export function archiveMoneyDeposit(id: string): Promise<void> {
  return request<void>(`/money-deposits/${id}/archive`, { method: 'POST' });
}
