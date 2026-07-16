import type { FounderProfile, FounderSummary } from '../services/founder-service/types.js';
import { toMoneyString } from './common.js';

export interface FounderSummaryDto {
  id: string;
  name: string;
}

export interface FounderProfileDto {
  founderId: string;
  founderName: string;
  capitalBalance: string;
  profitShareBalance: string;
  totalEquity: string;
}

export function toFounderSummaryDto(founder: FounderSummary): FounderSummaryDto {
  return { id: founder.id, name: founder.name };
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
