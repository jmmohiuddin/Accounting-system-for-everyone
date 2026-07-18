import type { MoneyAccountDto } from '@nfos/shared';
import type { MoneyAccountWithBalance } from '../services/money-account-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

export type { MoneyAccountDto };

export function toMoneyAccountDto(account: MoneyAccountWithBalance): MoneyAccountDto {
  return {
    id: account.id,
    type: account.type,
    name: account.name,
    balance: toMoneyString(account.balance),
    archivedAt: account.archivedAt ? toIsoString(account.archivedAt) : null,
  };
}
