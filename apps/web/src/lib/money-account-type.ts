import { Landmark, PiggyBank, Wallet, type LucideIcon } from 'lucide-react';
import type { MoneyAccountType } from '@nfos/shared';

export const MONEY_ACCOUNT_TYPE_ICON: Record<MoneyAccountType, LucideIcon> = {
  BANK: Landmark,
  WALLET: Wallet,
  CASH: PiggyBank,
};

export const MONEY_ACCOUNT_TYPE_LABEL: Record<MoneyAccountType, string> = {
  BANK: 'Bank',
  WALLET: 'Mobile Wallet',
  CASH: 'Cash',
};

export const MONEY_ACCOUNT_TYPES: MoneyAccountType[] = ['BANK', 'WALLET', 'CASH'];
