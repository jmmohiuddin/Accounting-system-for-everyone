import type { AccountType, EquitySubtype } from '@prisma/client';
import type { AccountSummary } from '../services/chart-of-accounts-service/types.js';
import { toIsoString } from './common.js';

export interface AccountSummaryDto {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  equitySubtype: EquitySubtype | null;
  founderId: string | null;
  archivedAt: string | null;
}

export function toAccountSummaryDto(account: AccountSummary): AccountSummaryDto {
  return {
    id: account.id,
    code: account.code,
    name: account.name,
    type: account.type,
    equitySubtype: account.equitySubtype,
    founderId: account.founderId,
    archivedAt: account.archivedAt ? toIsoString(account.archivedAt) : null,
  };
}
