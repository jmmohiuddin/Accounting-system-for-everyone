import { buildBalanceSheet } from './balance-sheet.js';
import { buildIncomeStatement } from './income-statement.js';
import { buildStatementOfRetainedEarnings } from './retained-earnings.js';
import type { StatementDataDeps } from './statement-data.js';
import { refuseCashBasis, tieOut } from './statement-support.js';
import type {
  BalanceSheetReport,
  FinancialStatementsInput,
  FinancialStatementsReport,
  IncomeStatementReport,
  LoanSplitProvider,
  StatementOfRetainedEarningsReport,
  StatementTieOuts,
} from './types.js';

/**
 * The three primary statements together, with the cross-statement tie-outs
 * FR-158 and §16.6 require (INV-02, INV-10).
 *
 * Built together rather than fetched separately, and that is the point:
 * three statements pulled one at a time could each be internally
 * consistent and still disagree with one another, and nothing would say
 * so. Here they are derived from one ledger at one moment, and the report
 * ASSERTS the agreements rather than presenting three tables and leaving
 * the reader to cross-check them by eye.
 */
export async function buildFinancialStatements(
  deps: StatementDataDeps,
  loanSplitProvider: LoanSplitProvider,
  input: FinancialStatementsInput,
  generatedAt: Date,
): Promise<FinancialStatementsReport> {
  // The bundle's whole value is that its three statements are drawn from
  // one ledger at one moment and TIE OUT to each other (FR-158). Two of the
  // three have no cash-basis form, so a cash-basis bundle would be one
  // re-timed statement beside two accrual ones, and its tie-outs would fail
  // for a reason that is not a defect. Refused as a set rather than
  // half-applied.
  if (input.basis === 'CASH') refuseCashBasis('set of financial statements');

  const balanceSheetAsOf = input.balanceSheetAsOf ?? input.endDate;

  const incomeStatement = await buildIncomeStatement(deps, input, generatedAt);
  const statementOfRetainedEarnings = await buildStatementOfRetainedEarnings(
    deps,
    input,
    incomeStatement,
    generatedAt,
  );
  const balanceSheet = await buildBalanceSheet(
    deps,
    loanSplitProvider,
    {
      asOf: balanceSheetAsOf,
      ...(input.comparativeBalanceSheetAsOf
        ? { comparativeAsOf: input.comparativeBalanceSheetAsOf }
        : {}),
    },
    generatedAt,
  );

  return {
    incomeStatement,
    statementOfRetainedEarnings,
    balanceSheet,
    tieOuts: buildTieOuts(incomeStatement, statementOfRetainedEarnings, balanceSheet),
  };
}

export function buildTieOuts(
  incomeStatement: IncomeStatementReport,
  retainedEarnings: StatementOfRetainedEarningsReport,
  balanceSheet: BalanceSheetReport,
): StatementTieOuts {
  const netIncome = tieOut({
    label: 'Net income agrees between the Income Statement and the Statement of Retained Earnings',
    left: incomeStatement.netIncome.amount,
    leftLabel: 'Net income on the Income Statement',
    right: retainedEarnings.netIncome.amount,
    rightLabel: 'Net income consumed by the Statement of Retained Earnings',
    agreesVerdict:
      `Agrees. The ${incomeStatement.netIncome.amount.toFixed(2)} the Income Statement ends ` +
      'with is the same figure the Statement of Retained Earnings starts its roll-forward ' +
      'from — one derivation, read twice, not two derivations that happen to match.',
    disagreesVerdict: (difference) =>
      `DOES NOT AGREE, by ${difference}. The two statements are reporting different net ` +
      'income for the same period, so at most one of them can be right.',
  });

  // The second half of the same chain: the Statement of Retained Earnings
  // hands an ending figure to the Balance Sheet's equity section. Together
  // with `retainedEarnings.rollForwardTiesOut` — which is the check with
  // real teeth, since it is the one that can fail when something posts
  // straight to retained earnings — this is FR-158's "net income agrees
  // across all three statements" in full.
  const equityMovement = tieOut({
    label: 'Ending retained earnings agrees with Balance Sheet equity',
    left: retainedEarnings.endingRetainedEarnings.amount,
    leftLabel: 'Ending retained earnings per the Statement of Retained Earnings',
    right: balanceSheet.retainedEarningsBlock.amount,
    rightLabel: 'Undistributed earnings within Balance Sheet equity',
    agreesVerdict:
      'Agrees. The figure the Statement of Retained Earnings produces is the figure the ' +
      'Balance Sheet carries in equity, so the period just reported and the position now ' +
      'shown describe the same business.',
    disagreesVerdict: (difference) =>
      `DOES NOT AGREE, by ${difference}. Either the two statements were run for dates that ` +
      'do not line up — the Balance Sheet must be dated at the end of the period the other ' +
      'two cover — or something has moved equity outside the paths this roll-forward knows ' +
      'about.',
  });

  const allAgree =
    netIncome.agrees &&
    equityMovement.agrees &&
    balanceSheet.cashTieOut.agrees &&
    balanceSheet.equation.agrees &&
    retainedEarnings.rollForwardTiesOut;

  return {
    netIncome,
    equityMovement,
    cash: balanceSheet.cashTieOut,
    balanceSheet: balanceSheet.equation,
    allAgree,
  };
}
