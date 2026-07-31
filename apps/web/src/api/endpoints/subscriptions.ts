import type {
  CreateSubscriptionInputDto,
  MarkRenewedInputDto,
  SubscriptionDto,
  SubscriptionListResponseDto,
  SubscriptionWithRenewalsDto,
  UpdateSubscriptionInputDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Subscriptions & Renewals Register (Architecture §15, founder decisions
 * 2026-07-30). */

export function createSubscription(input: CreateSubscriptionInputDto): Promise<SubscriptionDto> {
  return request<SubscriptionDto>('/subscriptions', { method: 'POST', body: input });
}

export type SubscriptionListFilters = {
  includeArchived?: boolean;
  vendorId?: string;
};

export function listSubscriptions(
  filter: SubscriptionListFilters = {},
): Promise<SubscriptionListResponseDto> {
  return request<SubscriptionListResponseDto>('/subscriptions', { query: filter });
}

export function getSubscription(id: string): Promise<SubscriptionWithRenewalsDto> {
  return request<SubscriptionWithRenewalsDto>(`/subscriptions/${id}`);
}

export function updateSubscription(
  id: string,
  input: UpdateSubscriptionInputDto,
): Promise<SubscriptionDto> {
  return request<SubscriptionDto>(`/subscriptions/${id}`, { method: 'PATCH', body: input });
}

export function archiveSubscription(id: string): Promise<void> {
  return request<void>(`/subscriptions/${id}/archive`, { method: 'POST' });
}

export function markRenewed(id: string, input: MarkRenewedInputDto): Promise<SubscriptionDto> {
  return request<SubscriptionDto>(`/subscriptions/${id}/renew`, { method: 'POST', body: input });
}
