import type { AccountSummaryDto } from '@nfos/shared';

/**
 * A Chart of Accounts row for component and page tests.
 *
 * Exists because `AccountSummaryDto` grew the semantic-role and
 * statement-placement fields (`systemRole`, `liquidityClass`,
 * `incomeStatementClass`, `cashFlowClass`, `parentAccountId`, `isContra`,
 * `contraOfAccountId`, `isSystem`, `normalBalance` — AC-039, FR-14), and
 * none of them is what any of these suites is testing. Spelling all nine
 * into every fixture would bury the two or three fields a given test
 * actually cares about.
 *
 * Returns a real `AccountSummaryDto` rather than a cast, so the next field
 * added to the DTO breaks HERE — in one place — instead of silently
 * defaulting itself across a dozen suites.
 *
 * Mirrors `apps/api/test/helpers/account-fixture.ts` on the server side.
 */
export function makeAccount(overrides: Partial<AccountSummaryDto> = {}): AccountSummaryDto {
  return {
    id: 'a1',
    code: '6200',
    name: 'Tooling & Subscriptions',
    type: 'EXPENSE',
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
    systemRole: null,
    liquidityClass: null,
    incomeStatementClass: null,
    cashFlowClass: null,
    parentAccountId: null,
    isContra: false,
    contraOfAccountId: null,
    isSystem: false,
    // Derived from `type` by the API (AC-029); EXPENSE is debit-normal.
    normalBalance: 'DEBIT',
    ...overrides,
  };
}
