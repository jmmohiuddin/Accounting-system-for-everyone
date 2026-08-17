import type {
  AccountRole,
  CashFlowClass,
  IncomeStatementClass,
  LiquidityClass,
} from '@nfos/shared';

/**
 * Statement placement (FR-14) as words.
 *
 * These three classifications decide where an account lands on the Balance
 * Sheet, the Income Statement and the Cash Flow Statement. Each is defaulted
 * from the account's type by the backend and each is overridable, so the
 * Chart of Accounts is the one screen where they are visible and editable —
 * everywhere else they are consumed silently by a statement.
 *
 * Each list is derived from its own label map rather than written twice, so
 * a value can never be offered in a picker without a label or labelled
 * without being offerable.
 */

export const LIQUIDITY_CLASS_LABEL: Record<LiquidityClass, string> = {
  CURRENT: 'Current',
  NON_CURRENT: 'Non-current',
};

export const INCOME_STATEMENT_CLASS_LABEL: Record<IncomeStatementClass, string> = {
  OPERATING: 'Operating',
  NON_OPERATING: 'Non-operating',
};

export const CASH_FLOW_CLASS_LABEL: Record<CashFlowClass, string> = {
  OPERATING: 'Operating',
  INVESTING: 'Investing',
  FINANCING: 'Financing',
};

export const LIQUIDITY_CLASSES = Object.keys(LIQUIDITY_CLASS_LABEL) as LiquidityClass[];
export const INCOME_STATEMENT_CLASSES = Object.keys(
  INCOME_STATEMENT_CLASS_LABEL,
) as IncomeStatementClass[];
export const CASH_FLOW_CLASSES = Object.keys(CASH_FLOW_CLASS_LABEL) as CashFlowClass[];

/** The statement each classification places the account on, spelled once so
 * the table column and the edit form cannot describe them differently. */
export const CLASSIFICATION_STATEMENT = {
  liquidityClass: 'Balance Sheet',
  incomeStatementClass: 'Income Statement',
  cashFlowClass: 'Cash Flow Statement',
} as const;

/**
 * A semantic role as words — `INCOME_SUMMARY` → "Income summary".
 *
 * A transform rather than a forty-entry label map, deliberately. `AccountRole`
 * has around forty members and gains one whenever the engine learns to post
 * somewhere new; a hand-kept map would fall behind and render a blank, or a
 * raw enum, exactly on the newest role. The transform cannot fall behind, and
 * the enum members are already written to be read (`OPENING_BALANCE_SUSPENSE`,
 * `ACCUMULATED_DEPRECIATION`), so there is nothing a map would add beyond
 * casing.
 *
 * Accounting mode only — the Chart of Accounts is the sole screen that shows
 * this, and it is gated at the route.
 */
export function humaniseRole(role: AccountRole): string {
  const words = role.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
