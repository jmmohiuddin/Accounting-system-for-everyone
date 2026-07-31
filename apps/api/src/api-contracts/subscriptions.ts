import type { RecurringItem, RecurringItemRenewal } from '@prisma/client';
import type {
  SubscriptionDto,
  SubscriptionRenewalDto,
  SubscriptionWithRenewalsDto,
} from '@nfos/shared';
import type { RecurringItemWithRenewals } from '../repositories/recurring-item-repository/types.js';
import { toIsoString, toMoneyString } from './common.js';

export function toSubscriptionDto(subscription: RecurringItem): SubscriptionDto {
  return {
    id: subscription.id,
    name: subscription.name,
    vendorId: subscription.vendorId,
    categoryAccountId: subscription.categoryAccountId,
    amount: toMoneyString(subscription.amount),
    cycle: subscription.cycle,
    nextRenewalDate: toIsoString(subscription.nextRenewalDate),
    moneyAccountId: subscription.moneyAccountId,
    owningFounderId: subscription.owningFounderId,
    createdByFounderId: subscription.createdByFounderId,
    archivedAt: subscription.archivedAt ? toIsoString(subscription.archivedAt) : null,
    createdAt: toIsoString(subscription.createdAt),
  };
}

function toSubscriptionRenewalDto(renewal: RecurringItemRenewal): SubscriptionRenewalDto {
  return {
    id: renewal.id,
    amount: toMoneyString(renewal.amount),
    renewalDate: toIsoString(renewal.renewalDate),
    journalEntryId: renewal.journalEntryId,
    createdByFounderId: renewal.createdByFounderId,
    createdAt: toIsoString(renewal.createdAt),
  };
}

export function toSubscriptionWithRenewalsDto(
  subscription: RecurringItemWithRenewals,
): SubscriptionWithRenewalsDto {
  return {
    ...toSubscriptionDto(subscription),
    renewals: subscription.renewals.map(toSubscriptionRenewalDto),
  };
}
