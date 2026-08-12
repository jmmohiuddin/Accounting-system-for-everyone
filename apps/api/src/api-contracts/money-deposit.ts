import type { MoneyDeposit } from '@prisma/client';
import type { MoneyDepositDto } from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';

export function toMoneyDepositDto(deposit: MoneyDeposit): MoneyDepositDto {
  return {
    id: deposit.id,
    date: toIsoString(deposit.date),
    amount: toMoneyString(deposit.amount),
    moneyAccountId: deposit.moneyAccountId,
    reason: deposit.reason,
    relatedFounderId: deposit.relatedFounderId,
    note: deposit.note,
    journalEntryId: deposit.journalEntryId,
    createdByFounderId: deposit.createdByFounderId,
    archivedAt: deposit.archivedAt ? toIsoString(deposit.archivedAt) : null,
    createdAt: toIsoString(deposit.createdAt),
  };
}
