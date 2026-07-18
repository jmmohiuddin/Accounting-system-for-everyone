import type { AccountSummaryDto } from '@nfos/shared';
import type { AccountSummary } from '../services/chart-of-accounts-service/types.js';
import { toIsoString } from './common.js';

export type { AccountSummaryDto };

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
