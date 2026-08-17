import type { AccountRole, MoneyAccountType } from '@prisma/client';

/**
 * Every liquid Money Location (Architecture §2.2) posts to one of exactly
 * three generic Chart of Accounts categories (Architecture §2.4) based on
 * its type — the specific bank/wallet/cash instance is then further
 * identified by journal_lines.money_account_id, not by a separate GL
 * account per instance. Single, shared lookup so this mapping exists in
 * exactly one place (Equity Engine and Transaction Engine both need it —
 * "never duplicate financial logic").
 *
 * The mapping's right-hand side is a SEMANTIC ROLE, never an account code
 * (rule R-11 / TR-COA-01, AUD-27). It used to be `'1100' / '1120' / '1150'`,
 * which pinned every money posting in the system to one company's chart —
 * renumbering Bank Account(s) from 1100 would have silently broken every
 * engine. A role survives both renaming and renumbering; resolving it to a
 * concrete account is `AccountResolver`'s job (see resolve-money-location.ts,
 * the single caller).
 *
 * Note the deliberate name asymmetry on the middle row: the Money Location
 * TYPE is `WALLET` (schema.prisma's MoneyAccountType) while the GL role is
 * `MOBILE_WALLET` (schema.prisma's AccountRole). Two different vocabularies —
 * one for where money physically sits, one for what an account means — and
 * this table is exactly the place they are allowed to meet.
 */
const MONEY_ACCOUNT_TYPE_TO_ACCOUNT_ROLE: Record<MoneyAccountType, AccountRole> = {
  BANK: 'BANK',
  WALLET: 'MOBILE_WALLET',
  CASH: 'CASH',
};

export function accountRoleForMoneyAccountType(type: MoneyAccountType): AccountRole {
  return MONEY_ACCOUNT_TYPE_TO_ACCOUNT_ROLE[type];
}
