import type { CreateOfficeExpenseInputDto, OfficeExpenseDto } from '@nfos/shared';
import { request } from '../http.js';

/** Office Expense Register (founder decision 2026-08-09). Posts through
 * the existing Journal/Transaction Engine — never a second ledger. */

export type OfficeExpenseListFilter = {
  moneyAccountId?: string;
  includeArchived?: boolean;
};

export function createOfficeExpense(input: CreateOfficeExpenseInputDto): Promise<OfficeExpenseDto> {
  return request<OfficeExpenseDto>('/office-expenses', { method: 'POST', body: input });
}

export function listOfficeExpenses(
  filter: OfficeExpenseListFilter = {},
): Promise<OfficeExpenseDto[]> {
  return request<OfficeExpenseDto[]>('/office-expenses', { query: filter });
}

export function getOfficeExpense(id: string): Promise<OfficeExpenseDto> {
  return request<OfficeExpenseDto>(`/office-expenses/${id}`);
}

export function archiveOfficeExpense(id: string): Promise<void> {
  return request<void>(`/office-expenses/${id}/archive`, { method: 'POST' });
}
