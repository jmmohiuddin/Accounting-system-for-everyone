import type { Account, MoneyAccount } from '@prisma/client';
import { NotFoundError } from '../../errors/AppError.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { accountRoleForMoneyAccountType } from './money-location-gl.js';
import { rememberMoneyLocationName } from './error-copy.js';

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
 * account lookup right after is NOT founder-supplied — its role always
 * comes from accountRoleForMoneyAccountType's fixed 3-value output, all
 * guaranteed bound by the seed and re-checked at startup (TR-COA-02) — so
 * the resolver's own throw is correct there: a miss means the chart itself
 * is missing a role the engine structurally depends on, which should fail
 * loudly as `AccountRoleNotBoundError`, not be swallowed as a graceful 404.
 *
 * Takes the `AccountResolver` rather than the `AccountRepository` it used
 * to take (TR-COA-01, AUD-27): this helper is the single place the whole
 * system turns "money sits in a bank" into a GL account, so it is also the
 * single place that would otherwise have needed to know a code.
 */
export async function resolveMoneyLocation(
  moneyAccounts: MoneyAccountRepository,
  accountResolver: AccountResolver,
  moneyAccountId: string,
): Promise<ResolvedMoneyLocation> {
  const moneyAccount = await moneyAccounts.findById(moneyAccountId);
  if (!moneyAccount) {
    throw new NotFoundError(`Money Account ${moneyAccountId} does not exist`);
  }
  // Display text only, for error copy. Trigger 3(a) (BR-19) names a money
  // location by UUID, and by the time that error is caught its transaction
  // is aborted and cannot be queried — so the name has to be remembered
  // here, on the way in. See error-copy.ts for the full reasoning.
  rememberMoneyLocationName(moneyAccount.id, moneyAccount.name);
  const moneyGLAccount = await accountResolver.resolve(
    accountRoleForMoneyAccountType(moneyAccount.type),
  );
  return { moneyAccount, moneyGLAccount };
}
