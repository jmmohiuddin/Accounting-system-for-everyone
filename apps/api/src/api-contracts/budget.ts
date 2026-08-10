import type { BudgetDto } from '@nfos/shared';
import type { BudgetWithFigures } from '../services/budget-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

export function toBudgetDto({
  budget,
  categoryAccount,
  used,
  remaining,
  usedPercentage,
  status,
}: BudgetWithFigures): BudgetDto {
  return {
    id: budget.id,
    categoryAccountId: budget.categoryAccountId,
    categoryAccountCode: categoryAccount.code,
    categoryAccountName: categoryAccount.name,
    month: toIsoString(budget.month),
    amount: toMoneyString(budget.amount),
    used: toMoneyString(used),
    remaining: toMoneyString(remaining),
    usedPercentage,
    status,
    createdByFounderId: budget.createdByFounderId,
    archivedAt: budget.archivedAt ? toIsoString(budget.archivedAt) : null,
    createdAt: toIsoString(budget.createdAt),
  };
}
