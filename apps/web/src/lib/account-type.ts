import type { AccountType, EquitySubtype } from '@nfos/shared';
import type { BadgeProps } from '@/components/ui/badge.js';

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  EQUITY: 'Equity',
  REVENUE: 'Revenue',
  EXPENSE: 'Expense',
  OTHER: 'Other',
};

export const ACCOUNT_TYPES: AccountType[] = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
  'OTHER',
];

const ACCOUNT_TYPE_BADGE_VARIANT: Record<AccountType, NonNullable<BadgeProps['variant']>> = {
  ASSET: 'outline',
  LIABILITY: 'warning',
  EQUITY: 'secondary',
  REVENUE: 'success',
  EXPENSE: 'secondary',
  OTHER: 'outline',
};

export function accountTypeBadgeVariant(type: AccountType): NonNullable<BadgeProps['variant']> {
  return ACCOUNT_TYPE_BADGE_VARIANT[type];
}

export const EQUITY_SUBTYPE_LABEL: Record<EquitySubtype, string> = {
  CAPITAL: 'Capital',
  PROFIT_SHARE: 'Profit Share',
};
