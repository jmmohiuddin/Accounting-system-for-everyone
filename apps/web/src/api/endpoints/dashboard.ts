import type { DashboardDto } from '@nfos/shared';
import { request } from '../http.js';

export function getDashboard(): Promise<DashboardDto> {
  return request<DashboardDto>('/dashboard');
}
