import type { CreateDealInputDto, DealDto, UpdateDealInputDto } from '@nfos/shared';
import { request } from '../http.js';

/** Deal (Client Management & Business Operations, founder decisions
 * 2026-07-31/2026-08-09). "One Client -> Many Deals -> Many Invoices". */

export type DealListFilter = {
  clientId?: string;
  status?: DealDto['status'];
  includeArchived?: boolean;
};

export function createDeal(input: CreateDealInputDto): Promise<DealDto> {
  return request<DealDto>('/deals', { method: 'POST', body: input });
}

export function listDeals(filter: DealListFilter = {}): Promise<DealDto[]> {
  return request<DealDto[]>('/deals', { query: filter });
}

export function getDeal(id: string): Promise<DealDto> {
  return request<DealDto>(`/deals/${id}`);
}

export function updateDeal(id: string, input: UpdateDealInputDto): Promise<DealDto> {
  return request<DealDto>(`/deals/${id}`, { method: 'PATCH', body: input });
}

export function markDealCompleted(id: string): Promise<DealDto> {
  return request<DealDto>(`/deals/${id}/complete`, { method: 'POST' });
}

export function archiveDeal(id: string): Promise<void> {
  return request<void>(`/deals/${id}/archive`, { method: 'POST' });
}
