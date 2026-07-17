import type { Account, AccountType } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';

/**
 * Looks up a Chart of Accounts entry by its (caller-supplied) code and
 * verifies it's the expected type — the "find an account, confirm it's
 * really an EXPENSE/REVENUE account" pattern was duplicated between
 * Transaction Engine's recordExpense and recordIncome (Service Layer
 * hardening pass, 2026-07-16). The code is always caller-supplied here
 * (a founder picks a category from the Chart of Accounts), so an unknown
 * code is an ordinary, expected failure mode — resolved as a typed
 * NotFoundError, never a raw Prisma error (matches resolveMoneyLocation's
 * same reasoning for the same class of bug, found in the same pass).
 */
export async function resolveAccountByCode(
  accounts: AccountRepository,
  code: string,
  expectedType: AccountType,
): Promise<Account> {
  const account = await accounts.findByCode(code);
  if (!account) {
    throw new NotFoundError(`Account ${code} does not exist in the Chart of Accounts`);
  }
  if (account.type !== expectedType) {
    // Worded to avoid an "a"/"an" article mismatch across account types
    // (EXPENSE vs. OTHER vs. ASSET, etc.) rather than special-casing it.
    throw new ValidationError(
      `Account ${code} (${account.name}) is not classified as ${expectedType}`,
    );
  }
  return account;
}
