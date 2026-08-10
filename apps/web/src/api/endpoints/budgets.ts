import type { BudgetDto, CreateBudgetInputDto, UpdateBudgetInputDto } from '@nfos/shared';
import { request } from '../http.js';

/** Budget (Architecture §16, founder decision 2026-08-10). A Budget never
 * posts to the ledger — `used`/`remaining`/`usedPercentage`/`status` on
 * every `BudgetDto` are always live-computed by the backend, never
 * derived here. */

export type BudgetListFilter = {
  /** YYYY-MM. */
  month?: string;
  includeArchived?: boolean;
};

export function createBudget(input: CreateBudgetInputDto): Promise<BudgetDto> {
  return request<BudgetDto>('/budgets', { method: 'POST', body: input });
}

export function listBudgets(filter: BudgetListFilter = {}): Promise<BudgetDto[]> {
  return request<BudgetDto[]>('/budgets', { query: filter });
}

export function getBudget(id: string): Promise<BudgetDto> {
  return request<BudgetDto>(`/budgets/${id}`);
}

export function updateBudget(id: string, input: UpdateBudgetInputDto): Promise<BudgetDto> {
  return request<BudgetDto>(`/budgets/${id}`, { method: 'PATCH', body: input });
}

export function archiveBudget(id: string): Promise<void> {
  return request<void>(`/budgets/${id}/archive`, { method: 'POST' });
}
