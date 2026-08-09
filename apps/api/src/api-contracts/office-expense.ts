import type { OfficeExpense } from '@prisma/client';
import type { OfficeExpenseDto } from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';

export function toOfficeExpenseDto(expense: OfficeExpense): OfficeExpenseDto {
  return {
    id: expense.id,
    date: toIsoString(expense.date),
    category: expense.category,
    description: expense.description,
    amount: toMoneyString(expense.amount),
    moneyAccountId: expense.moneyAccountId,
    responsiblePerson: expense.responsiblePerson,
    note: expense.note,
    journalEntryId: expense.journalEntryId,
    createdByFounderId: expense.createdByFounderId,
    archivedAt: expense.archivedAt ? toIsoString(expense.archivedAt) : null,
    createdAt: toIsoString(expense.createdAt),
  };
}
