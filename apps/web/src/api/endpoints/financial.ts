import type { MoneySnapshotDto, RunwayDto } from '@nfos/shared';
import { request } from '../http.js';

export function getMoneySnapshot(): Promise<MoneySnapshotDto> {
  return request<MoneySnapshotDto>('/financial/money-snapshot');
}

export function getRunway(trailingMonths?: number): Promise<RunwayDto> {
  return request<RunwayDto>('/financial/runway', { query: { trailingMonths } });
}
