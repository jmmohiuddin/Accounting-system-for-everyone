import type { MoneyAccountType } from '@prisma/client';

/**
 * Every liquid Money Location (Architecture §2.2) posts to one of exactly
 * three generic Chart of Accounts categories (Architecture §2.4) based on
 * its type — the specific bank/wallet/cash instance is then further
 * identified by journal_lines.money_account_id, not by a separate GL
 * account per instance. Single, shared lookup so this mapping exists in
 * exactly one place (Equity Engine and Transaction Engine both need it —
 * "never duplicate financial logic").
 */
const MONEY_ACCOUNT_TYPE_TO_GL_CODE: Record<MoneyAccountType, string> = {
  BANK: '1100',
  WALLET: '1120',
  CASH: '1150',
};

export function glCodeForMoneyAccountType(type: MoneyAccountType): string {
  return MONEY_ACCOUNT_TYPE_TO_GL_CODE[type];
}
