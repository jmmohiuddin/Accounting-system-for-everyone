import type { DashboardDto, NeedsAttentionDto } from '@nfos/shared';
import { request } from '../http.js';

export function getDashboard(): Promise<DashboardDto> {
  return request<DashboardDto>('/dashboard');
}

/**
 * "What needs your attention" (FR-176) — a separate call from `/dashboard`
 * because the integrity check behind it runs every ledger invariant across
 * the whole ledger, and the home screen's money figures must not wait on it.
 */
export function getNeedsAttention(): Promise<NeedsAttentionDto> {
  return request<NeedsAttentionDto>('/dashboard/attention');
}
