import { Prisma, type Account, type AccountRole } from '@prisma/client';
import type {
  BalanceSheetReport,
  BalanceSheetSection,
  IncomeStatementReport,
} from '../report-service/types.js';
import type { RatioInputs } from './types.js';

/**
 * The figures the eleven ratios divide, taken from the statements that own
 * them.
 *
 * ── Why this module reads reports and not the ledger ────────────────────
 *
 * Total assets already has a definition: it is whatever the Balance Sheet's
 * `totalAssets` says, arrived at through contra netting, liquidity
 * classification and the loan split. Net income already has one: whatever
 * the Income Statement's `netIncome` says, after returns, discounts,
 * non-operating items and the tax line.
 *
 * A second derivation here would be the worst kind of bug available in this
 * area — the two would agree on almost every set of books, diverge on the
 * ones with a contra account or an unusual classification, and the ratios
 * would simply be wrong with nothing anywhere saying so. So nothing below
 * adds a balance up. It reads totals off reports, and for the three
 * role-specific figures it picks the LINES those reports already published.
 */

const ZERO = new Prisma.Decimal(0);

/**
 * Accounts bound to a role, indexed by role. Built from the same chart the
 * statements were built from.
 *
 * Archived accounts are INCLUDED, for the same reason `statement-data.ts`
 * includes them: archiving retires an account from the pickers, it does not
 * erase what the account still holds, and a retired receivables account
 * still carrying a balance is part of what customers owe.
 */
export function indexAccountsByRole(accounts: Account[]): Map<AccountRole, Set<string>> {
  const index = new Map<AccountRole, Set<string>>();
  for (const account of accounts) {
    if (account.systemRole === null) continue;
    const existing = index.get(account.systemRole);
    if (existing) {
      existing.add(account.id);
    } else {
      index.set(account.systemRole, new Set([account.id]));
    }
  }
  return index;
}

/**
 * The total of the Balance Sheet lines belonging to one role.
 *
 * `line.figure` and never `line.rolledUpFigure`: the rollup (FR-11) is
 * additive and sits BESIDE each line's own figure, so summing the rolled-up
 * column would count a parent's children twice. This is the same reason the
 * statements build their own section totals from `figure`.
 *
 * A line whose account is netted into a companion as a reduction never
 * appears on its own, so this reads the NET figure — which is the right one
 * for a ratio. What customers owe, for a ratio's purposes, is what is
 * expected to arrive, not what was invoiced before anything was written off.
 */
function roleTotal(
  sections: BalanceSheetSection[],
  accountIds: Set<string> | undefined,
): Prisma.Decimal {
  if (!accountIds || accountIds.size === 0) return ZERO;
  let total = ZERO;
  for (const section of sections) {
    for (const line of section.lines) {
      if (line.accountId !== null && accountIds.has(line.accountId)) {
        total = total.plus(line.figure.amount);
      }
    }
  }
  return total;
}

export interface RatioInputSources {
  /** The Balance Sheet at the end of the period. */
  closing: BalanceSheetReport;
  /** The Balance Sheet at the instant before the period began — the opening
   * endpoint of every average (FR-165). */
  opening: BalanceSheetReport;
  incomeStatement: IncomeStatementReport;
  accounts: Account[];
}

export function extractRatioInputs(sources: RatioInputSources): RatioInputs {
  const { closing, opening, incomeStatement, accounts } = sources;
  const byRole = indexAccountsByRole(accounts);

  const receivableIds = byRole.get('ACCOUNTS_RECEIVABLE');
  const inventoryIds = byRole.get('INVENTORY');
  const prepaidIds = byRole.get('PREPAID_EXPENSE');

  // Stock and prepayments are read from the CURRENT asset section alone,
  // because the quick ratio narrows current assets and can only take out
  // what is in there. An inventory account some chart has classified as
  // non-current is not in the numerator, so deducting it would remove the
  // same amount twice.
  const closingCurrent = [closing.currentAssets];
  const openingCurrent = [opening.currentAssets];
  // What customers owe is read from both asset sections: it is a current
  // asset in every ordinary chart, but it is a NUMERATOR input rather than
  // a deduction, so finding it in the wrong section costs nothing and
  // missing it entirely would silently turn the two collection figures into
  // "not meaningful".
  const closingAssets = [closing.currentAssets, closing.nonCurrentAssets];
  const openingAssets = [opening.currentAssets, opening.nonCurrentAssets];

  return {
    currentAssets: closing.currentAssets.total.amount,
    currentLiabilities: closing.currentLiabilities.total.amount,
    totalAssets: closing.totalAssets.amount,
    totalLiabilities: closing.totalLiabilities.amount,
    totalEquity: closing.totalEquity.amount,
    receivables: roleTotal(closingAssets, receivableIds),
    inventory: roleTotal(closingCurrent, inventoryIds),
    prepaidExpenses: roleTotal(closingCurrent, prepaidIds),

    openingTotalAssets: opening.totalAssets.amount,
    openingTotalEquity: opening.totalEquity.amount,
    openingReceivables: roleTotal(openingAssets, receivableIds),
    openingInventory: roleTotal(openingCurrent, inventoryIds),

    netSales: incomeStatement.netSales.amount,
    grossProfit: incomeStatement.grossProfit.amount,
    costOfGoodsSold: incomeStatement.costOfGoodsSold.total.amount,
    netIncome: incomeStatement.netIncome.amount,

    // ── FR-164's second case, decided here ───────────────────────────────
    //
    // The question is whether the CHART binds the role at all, not whether
    // the balance happens to be non-zero. A retailer whose shelves are
    // empty on the reporting date has a turnover that cannot be computed
    // ("not meaningful"); a service business has no stock to have ("no
    // inventory is tracked"). A balance test cannot tell those apart and
    // would label every empty-shelf retailer a service business.
    //
    // M10 bound INVENTORY to account 1350, so this is TRUE for the shipped
    // chart now. It became true with no edit to this file, which is what the
    // line was designed for — the question it asks is about the chart, not
    // about which modules happen to exist.
    inventoryTracked: (inventoryIds?.size ?? 0) > 0,
  };
}
