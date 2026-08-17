import { Prisma } from '@prisma/client';
import { buildIncomeStatement } from '../income-statement.js';
import type { StatementDataDeps } from '../statement-data.js';
import { makeHeader } from '../statement-support.js';
import type {
  BasisAdjustmentSummary,
  BasisComparisonLine,
  BasisComparisonReport,
  IncomeStatementReport,
  PeriodStatementInput,
} from '../types.js';
import { CASH_BASIS_OWNER_MOVEMENTS_NOTE } from './cash-basis-lens.js';
import type { CashBasisRepository } from './types.js';

/**
 * FR-156 — the same period presented both ways, side by side, with the
 * differences itemized.
 *
 * The PRD calls this "the screen that teaches the concept", and that framing
 * decides the shape of everything below. A comparison that showed two
 * columns and left the reader to subtract would teach nothing they could not
 * already do with two browser tabs. What makes it teach is the third column
 * and the fourth: the difference, and the SENTENCE saying what that
 * difference is.
 *
 * ── Both columns come from one builder over one ledger ──────────────────
 *
 * `buildIncomeStatement` is called twice, with the same period and different
 * bases. Not two builders, and not a re-derivation: if the accrual column
 * came from one code path and the cash column from another, the comparison
 * would be measuring the difference between two IMPLEMENTATIONS as well as
 * between two accounting bases, and there would be no way to tell which
 * part of the gap was which.
 *
 * ── The reconciliation must add up, and a test says so ─────────────────
 *
 * `netIncomeDifference` is `accrual − cash`, read from the two statements.
 * `reconciliation` explains it in five named parts. Those five sum to it
 * EXACTLY — that is the identity the whole screen rests on, and a screen
 * whose parts do not add to its whole would teach the concept wrongly,
 * which is worse than not teaching it. `basis-comparison.pure.test.ts`
 * asserts the identity against hand-computed figures.
 *
 * ── A6: the client computes nothing ────────────────────────────────────
 *
 * Every difference, every explanation and the reconciliation itself are
 * produced here. The browser renders three columns of strings.
 */

const ZERO = new Prisma.Decimal(0);

export async function buildBasisComparison(
  deps: StatementDataDeps,
  cashBasisRepository: CashBasisRepository,
  input: PeriodStatementInput,
  generatedAt: Date,
): Promise<BasisComparisonReport> {
  const period: PeriodStatementInput = {
    startDate: input.startDate,
    endDate: input.endDate,
    ...(input.comparativeStartDate ? { comparativeStartDate: input.comparativeStartDate } : {}),
    ...(input.comparativeEndDate ? { comparativeEndDate: input.comparativeEndDate } : {}),
  };

  const [accrualStatement, cashStatement] = await Promise.all([
    buildIncomeStatement(deps, { ...period, basis: 'ACCRUAL' }, generatedAt, cashBasisRepository),
    buildIncomeStatement(deps, { ...period, basis: 'CASH' }, generatedAt, cashBasisRepository),
  ]);

  const adjustments: BasisAdjustmentSummary = cashStatement.cashBasis?.adjustments ?? {
    revenueRemoved: ZERO,
    revenueAddedBack: ZERO,
    expenseRemoved: ZERO,
    expenseAddedBack: ZERO,
    nonCashExpenseExcluded: ZERO,
    notYetReTimed: ZERO,
    unattributed: ZERO,
  };

  const netIncomeDifference = accrualStatement.netIncome.amount.minus(
    cashStatement.netIncome.amount,
  );

  return {
    header: makeHeader({
      statement: 'INCOME_STATEMENT',
      title: 'Cash basis compared with accrual basis',
      // ACCRUAL, and it is worth saying why the report as a whole carries a
      // basis at all. The header describes THE BOOKS this comparison is
      // drawn from, and they are kept on the accrual basis — the cash column
      // is a filtered view of the same rows, not a second set of records.
      // Each COLUMN states its own basis; the report is not "on" one.
      basis: 'ACCRUAL',
      periodStart: input.startDate,
      periodEnd: input.endDate,
      generatedAt,
    }),
    periodStart: input.startDate,
    periodEnd: input.endDate,
    accrualStatement,
    cashStatement,
    lines: comparisonLines(accrualStatement, cashStatement, adjustments),
    netIncomeDifference,
    reconciliation: reconciliationLines(adjustments),
    adjustments,
    notes: notesFor(adjustments, netIncomeDifference),
  };
}

/**
 * The side-by-side rows. Four figures, chosen because each one moves for a
 * DIFFERENT reason, so a reader who follows them down the page has seen the
 * whole mechanism by the time they reach net income:
 *
 *   Revenue      moves because of WHEN customers paid.
 *   Expenses     moves because of WHEN suppliers were paid.
 *   Depreciation moves to zero, permanently, because no money ever moves.
 *   Net income   is the consequence.
 *
 * Operating expenses and other expenses are summed into one "expenses" row
 * rather than listed separately: the point of this screen is the basis, and
 * a reader comparing eight rows across two columns is reading a statement,
 * not learning a distinction.
 */
function comparisonLines(
  accrual: IncomeStatementReport,
  cash: IncomeStatementReport,
  adjustments: BasisAdjustmentSummary,
): BasisComparisonLine[] {
  const accrualExpenses = accrual.operatingExpenses.total.amount.plus(
    accrual.otherExpenses.total.amount,
  );
  const cashExpenses = cash.operatingExpenses.total.amount.plus(cash.otherExpenses.total.amount);

  return [
    line(
      'Income',
      accrual.netSales.amount.plus(accrual.otherIncome.total.amount),
      cash.netSales.amount.plus(cash.otherIncome.total.amount),
      'The first column counts income when the work was done and invoiced. The second counts ' +
        'it only when the money actually arrived. The gap is what customers still owe you, plus ' +
        'anything they paid this period for work invoiced in another one.',
    ),
    line(
      'Costs',
      accrualExpenses,
      cashExpenses,
      'The first column counts a cost when you took it on, whether or not the bill has been ' +
        'paid. The second counts it only once it was paid. The gap is what you still owe ' +
        'suppliers, plus anything paid this period for costs recorded in another one.',
    ),
    line(
      'Depreciation',
      // Taken from the CASH statement's own lens, which is where the figure
      // exists: `nonCashExpenseExcluded` is what the filter actually removed.
      // The accrual statement carries no `cashBasis` block at all — no filter
      // ran over it — so reading depreciation from there would silently
      // report zero and make the one permanent difference on this page
      // invisible.
      adjustments.nonCashExpenseExcluded,
      ZERO,
      'Equipment loses value every month whether or not any money moves, so the first column ' +
        'charges a share of its cost each period. Nothing is paid, so the second shows nothing. ' +
        'This part of the gap never closes — it is not a difference of timing.',
    ),
    line(
      'Profit',
      accrual.netIncome.amount,
      cash.netIncome.amount,
      'The two answers to "did the business make money this period" — one measured by work ' +
        'done, one by money moved. Neither is wrong; they answer different questions, and a ' +
        'business that is profitable on one and not the other is the ordinary case, not an ' +
        'alarming one.',
    ),
  ];
}

/**
 * The reconciliation: accrual net income − cash net income, itemized.
 *
 * Every sign is stated in terms of its effect ON THE DIFFERENCE, so the five
 * amounts add to `netIncomeDifference` by inspection rather than by trusting
 * a comment. Revenue the cash basis removed makes accrual larger (+);
 * revenue it added back makes accrual smaller (−); expenses invert both.
 */
function reconciliationLines(adjustments: BasisAdjustmentSummary): BasisComparisonLine[] {
  const part = (
    label: string,
    amount: Prisma.Decimal,
    explanation: string,
  ): BasisComparisonLine => ({
    label,
    accrual: amount,
    cash: ZERO,
    difference: amount,
    explanation,
  });

  return [
    part(
      'Income invoiced but not yet received',
      adjustments.revenueRemoved,
      'Counted as income in this period when income is counted as the work is done, and not ' +
        'counted at all when it is counted as the money arrives, because the money had not ' +
        'arrived by the end of the period.',
    ),
    part(
      'Income received for other periods',
      adjustments.revenueAddedBack.negated(),
      'Money that arrived in this period for work invoiced in a different one. Counting by ' +
        'money moved puts it here; counting by work done put it in the period the work happened.',
    ),
    part(
      'Costs incurred but not yet paid',
      adjustments.expenseRemoved.negated(),
      'Counted as a cost in this period when costs are counted as you take them on, and not ' +
        'counted at all when they are counted as you pay them, because the bill was still ' +
        'unpaid at the end of the period. A cost one column takes and the other does not makes ' +
        "the first column's profit SMALLER, which is why this figure is negative.",
    ),
    part(
      'Costs paid for other periods',
      adjustments.expenseAddedBack,
      'Money paid out in this period for costs recorded in a different one. Counting by money ' +
        'moved takes the hit here; counting by work done took it when the cost arose.',
    ),
    part(
      'Depreciation',
      adjustments.nonCashExpenseExcluded.negated(),
      'Charged when costs are counted as you take them on, and never when they are counted as ' +
        'you pay them, because no money moves for it at all. Unlike every line above, this ' +
        'difference is permanent and will not reverse in a later period.',
    ),
  ];
}

function notesFor(
  adjustments: BasisAdjustmentSummary,
  netIncomeDifference: Prisma.Decimal,
): string[] {
  const notes = [
    netIncomeDifference.isZero()
      ? 'Both ways of counting report the same profit for this period. That happens when every ' +
        'invoice raised was collected and every bill recorded was paid inside the period, with ' +
        'no equipment losing value — the two have nothing to disagree about.'
      : `The two ways of counting differ by ${netIncomeDifference.toFixed(2)} for this period. ` +
        'The rows below account for that figure exactly: the same money, counted at different ' +
        'moments, plus the wear on equipment that one counts and the other never will.',
    CASH_BASIS_OWNER_MOVEMENTS_NOTE,
  ];

  if (!adjustments.notYetReTimed.isZero()) {
    notes.push(
      `${adjustments.notYetReTimed.toFixed(2)} of costs and income recorded as owing, with no ` +
        'invoice or bill behind them, has been taken out of the money-moved column and not put ' +
        'back at the date the money moved. That column is short by exactly this much, and the ' +
        'rows below do not account for it.',
    );
  }
  if (!adjustments.unattributed.isZero()) {
    notes.push(
      `${adjustments.unattributed.toFixed(2)} of money received or paid could not be traced to ` +
        'any income or cost account, because the invoice or bill it settles was never recorded.',
    );
  }

  return notes;
}

function line(
  label: string,
  accrual: Prisma.Decimal,
  cash: Prisma.Decimal,
  explanation: string,
): BasisComparisonLine {
  return { label, accrual, cash, difference: accrual.minus(cash), explanation };
}
