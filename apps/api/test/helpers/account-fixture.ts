import type { Account } from '@prisma/client';

/**
 * A Chart of Accounts row for the unit suites that fake the repository /
 * resolver rather than hit the database.
 *
 * Exists because `Account` grew the semantic-role and statement-placement
 * columns (systemRole, liquidityClass, incomeStatementClass, cashFlowClass,
 * parentAccountId, isContra, contraOfAccountId, isSystem — AC-039,
 * TR-COA-01, FR-14) and none of them are what any of those suites are
 * testing. Spelling all eight out in every fixture would have buried the
 * two or three fields a given test actually cares about, so the defaults
 * live here once and each fixture overrides only what it is about.
 *
 * Deliberately NOT `Partial<Account>` with a cast: the return type is a
 * real `Account`, so a future column addition breaks here — one place —
 * rather than silently defaulting itself across the suite.
 */
export function makeAccount(
  overrides: Partial<Account> & Pick<Account, 'id' | 'code' | 'name' | 'type'>,
): Account {
  return {
    equitySubtype: null,
    systemRole: null,
    liquidityClass: null,
    incomeStatementClass: null,
    cashFlowClass: null,
    parentAccountId: null,
    isContra: false,
    contraOfAccountId: null,
    isSystem: false,
    founderId: null,
    archivedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}
