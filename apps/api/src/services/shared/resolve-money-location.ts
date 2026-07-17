import type { Account, MoneyAccount } from '@prisma/client';
import { NotFoundError } from '../../errors/AppError.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { glCodeForMoneyAccountType } from './money-location-gl.js';

export interface ResolvedMoneyLocation {
  moneyAccount: MoneyAccount;
  moneyGLAccount: Account;
}

/**
 * Looks up a Money Location instance and its generic Chart of Accounts GL
 * account together — every action that touches a Money Location needs
 * both (Architecture §2.2 v4.0 clarification: the specific instance for
 * the Two-Check Rule/reconciliation, the generic GL account for the
 * journal line). Single shared implementation — was previously duplicated
 * across Equity Engine and every Transaction Engine method that touches a
 * Money Location (Service Layer hardening pass, 2026-07-16).
 *
 * `moneyAccountId` is founder-supplied (arrives via the API eventually),
 * so an unknown id is an ordinary, expected failure mode — resolved via a
 * plain lookup + typed NotFoundError, matching how Money Account Service's
 * own getById already behaves (found and fixed during the same hardening
 * pass: this helper previously used findUniqueOrThrow here too, which
 * would have surfaced a raw, unmapped Prisma error instead). The GL
 * account lookup right after is NOT founder-supplied — its code always
 * comes from glCodeForMoneyAccountType's fixed 3-value output, all
 * guaranteed present by the seed — so findUniqueOrThrow is correct there:
 * a miss would mean the seed itself is broken, which should fail loudly,
 * not be swallowed as a graceful 404.
 */
export async function resolveMoneyLocation(
  moneyAccounts: MoneyAccountRepository,
  accounts: AccountRepository,
  moneyAccountId: string,
): Promise<ResolvedMoneyLocation> {
  const moneyAccount = await moneyAccounts.findById(moneyAccountId);
  if (!moneyAccount) {
    throw new NotFoundError(`Money Account ${moneyAccountId} does not exist`);
  }
  const moneyGLAccount = await accounts.getByCodeOrThrow(
    glCodeForMoneyAccountType(moneyAccount.type),
  );
  return { moneyAccount, moneyGLAccount };
}
