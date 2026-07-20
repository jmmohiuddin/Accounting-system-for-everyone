import type { FounderProfileDto, FounderSummaryDto } from '@nfos/shared';
import type { FounderProfile, FounderSummary } from '../services/founder-service/types.js';
import { toMoneyString } from './common.js';

export type { FounderProfileDto, FounderSummaryDto };

export function toFounderSummaryDto(founder: FounderSummary): FounderSummaryDto {
  return { id: founder.id, name: founder.name, mfaEnabled: founder.mfaEnabled };
}

export function toFounderProfileDto(profile: FounderProfile): FounderProfileDto {
  return {
    founderId: profile.founderId,
    founderName: profile.founderName,
    capitalBalance: toMoneyString(profile.capitalBalance),
    profitShareBalance: toMoneyString(profile.profitShareBalance),
    totalEquity: toMoneyString(profile.totalEquity),
  };
}
