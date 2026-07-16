import type { MoneyAccountType } from '@prisma/client';
import type { MoneyAccountWithBalance } from '../services/money-account-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

export interface MoneyAccountDto {
  id: string;
  type: MoneyAccountType;
  name: string;
  balance: string;
  archivedAt: string | null;
}

export function toMoneyAccountDto(account: MoneyAccountWithBalance): MoneyAccountDto {
  return {
    id: account.id,
    type: account.type,
    name: account.name,
    balance: toMoneyString(account.balance),
    archivedAt: account.archivedAt ? toIsoString(account.archivedAt) : null,
  };
}
