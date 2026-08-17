import type { AccountSummaryDto } from '@nfos/shared';
import type { AccountSummary } from '../services/chart-of-accounts-service/types.js';
import { toIsoString } from './common.js';

export type { AccountSummaryDto };

/**
 * Normal balance is DERIVED from the account type, never stored (AC-029):
 * ASSET and EXPENSE are debit-normal, everything else credit-normal.
 *
 * Sent to the client so it can label a balance without re-deriving the
 * convention — principle A6, the client formats and never calculates. Note
 * this is a THIRD site declaring the rule, alongside the balance engine and
 * the verification engine. The other two are duplicated on purpose (A4) so
 * a bug in one cannot pass the other; this one is presentation only and must
 * never be used to compute a figure.
 */
function normalBalanceOf(type: AccountSummary['type']): 'DEBIT' | 'CREDIT' {
  return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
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
    systemRole: account.systemRole,
    liquidityClass: account.liquidityClass,
    incomeStatementClass: account.incomeStatementClass,
    cashFlowClass: account.cashFlowClass,
    parentAccountId: account.parentAccountId,
    isContra: account.isContra,
    contraOfAccountId: account.contraOfAccountId,
    isSystem: account.isSystem,
    normalBalance: normalBalanceOf(account.type),
  };
}
