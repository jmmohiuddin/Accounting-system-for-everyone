import type { FounderProfileDto, FounderSummaryDto } from '@nfos/shared';
import { request } from '../http.js';

export function listFounders(): Promise<FounderSummaryDto[]> {
  return request<FounderSummaryDto[]>('/founders');
}

export function getFounder(id: string): Promise<FounderSummaryDto> {
  return request<FounderSummaryDto>(`/founders/${id}`);
}

export function getFounderProfile(id: string): Promise<FounderProfileDto> {
  return request<FounderProfileDto>(`/founders/${id}/profile`);
}
