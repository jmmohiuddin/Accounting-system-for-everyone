import type { MoneyString } from '../common.js';

export interface FounderSummaryDto {
  id: string;
  name: string;
  mfaEnabled: boolean;
}

export interface FounderProfileDto {
  founderId: string;
  founderName: string;
  capitalBalance: MoneyString;
  profitShareBalance: MoneyString;
  totalEquity: MoneyString;
}
