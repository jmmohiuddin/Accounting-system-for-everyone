import type {
  CapitalisationGuidanceDto,
  PolicySettingDto,
  PolicySettingsResponseDto,
  PolicyValueDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Business settings (FR-03, FR-04). The Policy table's first write path. */

export function listPolicies(): Promise<PolicySettingsResponseDto> {
  return request<PolicySettingsResponseDto>('/policies');
}

export function updatePolicy(key: string, value: PolicyValueDto): Promise<PolicySettingDto> {
  return request<PolicySettingDto>(`/policies/${encodeURIComponent(key)}`, {
    method: 'PATCH',
    body: { value },
  });
}

/**
 * FR-111 — what the current threshold would say about a purchase of this
 * size. The verdict and its sentence are composed server-side; this only
 * asks the question (principle A6).
 */
export function getCapitalisationGuidance(amount: string): Promise<CapitalisationGuidanceDto> {
  return request<CapitalisationGuidanceDto>('/policies/capitalisation-guidance', {
    query: { amount },
  });
}
