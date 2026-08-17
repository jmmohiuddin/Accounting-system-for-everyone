import { Prisma, type Account } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { applyRollup } from './account-rollup.js';
import {
  CASH_BASIS_NO_GROSS_PROFIT_NOTE,
  CASH_BASIS_OWNER_MOVEMENTS_NOTE,
} from './basis/cash-basis-lens.js';
import { loadCashBasisMovements } from './basis/cash-basis-reader.js';
import type { CashBasisRepository } from './basis/types.js';
import {
  loadAccountMovements,
  type AccountFigure,
  type StatementDataDeps,
} from './statement-data.js';
import {
  COGS_NOTE_NO_COST_OF_SALES,
  COGS_NOTE_WITH_COST_OF_SALES,
  COST_OF_SALES_ROLES,
  INCOME_TAX_NOTE_NO_TAX_MODULE,
  NET_SALES_NOTE,
  addFigures,
  makeHeader,
  negateFigure,
  subtractFigures,
  sumFigures,
  zeroFigure,
} from './statement-support.js';
import type {
  CashBasisExplanation,
  IncomeStatementLine,
  IncomeStatementReport,
  IncomeStatementSection,
  PeriodStatementInput,
  StatementFigure,
} from './types.js';

/**
 * Income Statement (FR-152, AC-157…AC-163, AC-172, RS-12).
 *
 * The AC-158 structure in full: Revenue → Cost of Goods Sold → Gross
 * Profit → Operating Expenses → Operating Income → Other Income → Other
 * Expenses → Income Tax Expense → Net Income. The Phase 1A
 * `getProfitAndLoss` had four of those nine and no subtotals between them;
 * it stays where it is, unchanged, for the callers that already read it.
 *
 * Sectioning is by `Account.incomeStatementClass` (AC-159/AC-161), never
 * by account code (R-11) and never by a list of names maintained here — a
 * new expense account is classified correctly the moment it is created,
 * with no change to this file.
 *
 * Two sections are structurally empty in this build and each says so on
 * one line rather than rendering an empty section:
 *
 *   COST OF GOODS SOLD. No inventory engine exists, so nothing can post to
 *   a cost-of-sales account. It is still resolved BY ROLE rather than
 *   assumed away, so it starts reporting real figures the day one is bound
 *   and posted to. A service business has no cost of goods at all, and its
 *   gross profit simply equals net sales — FR-152 requires saying that in
 *   one line, which is what `cogsNote` is.
 *
 *   INCOME TAX EXPENSE. RS-12: the line exists whether or not a tax module
 *   is enabled. No `AccountRole` names an income-tax expense account in
 *   this build, so nothing can be swept into it and the amount is
 *   structurally zero — stated in `incomeTaxNote` as "not calculated",
 *   never as "no tax is owed".
 *
 * ── The basis (FR-155, TR-RPT-03) ────────────────────────────────────────
 *
 * ONE builder serves both bases, and only the SOURCE OF THE ROWS differs:
 * `loadAccountMovements` for accrual, `loadCashBasisMovements` for cash.
 * Everything after that line — the sectioning, the deductions, the
 * subtotals, the margin — is identical, and that is the point. Two builders
 * would eventually section the same account differently on the two bases,
 * and the comparison screen FR-156 asks for would then be comparing
 * presentation choices as well as accounting ones.
 *
 * What DOES change is the gross profit line. TR-RPT-03 is explicit that
 * "cash basis has no gross profit line and the report must say so rather
 * than showing a wrong one", so on a cash basis `grossProfit` and
 * `grossProfitMargin` carry no figure and `cashBasis.notes` explains why.
 */
export async function buildIncomeStatement(
  deps: StatementDataDeps,
  input: PeriodStatementInput,
  generatedAt: Date,
  cashBasisRepository?: CashBasisRepository,
): Promise<IncomeStatementReport> {
  const { startDate, endDate, comparativeStartDate, comparativeEndDate } = input;
  if (startDate > endDate) {
    throw new ValidationError('The start date comes after the end date. Swap the two.');
  }
  if ((comparativeStartDate === undefined) !== (comparativeEndDate === undefined)) {
    throw new ValidationError(
      'To compare against an earlier stretch of time, give both its start and its end date. ' +
        'Half a period is not a period.',
    );
  }
  if (comparativeStartDate && comparativeEndDate && comparativeStartDate > comparativeEndDate) {
    throw new ValidationError(
      'In the period you are comparing against, the start date comes after the end date. ' +
        'Swap the two.',
    );
  }

  const basis = input.basis ?? 'ACCRUAL';
  const hasComparative = comparativeStartDate !== undefined && comparativeEndDate !== undefined;
  const period = { startDate, endDate };
  const comparativePeriod = hasComparative
    ? { startDate: comparativeStartDate, endDate: comparativeEndDate }
    : undefined;

  if (basis === 'CASH' && !cashBasisRepository) {
    // Not a defensive `?? accrual`: falling back would produce an accrual
    // statement stamped CASH, which is the one outcome TR-RPT-03 forbids
    // outright. A caller that asks for a basis it did not wire the reader
    // for has a bug, and it should surface as one.
    throw new ValidationError(
      'A cash-basis Income Statement was asked for without the reader that produces one. ' +
        'Nothing has been reported, rather than reporting unfiltered figures under a cash ' +
        'heading.',
      { rule: 'TR-RPT-03' },
    );
  }

  const cashLens =
    basis === 'CASH'
      ? await loadCashBasisMovements(deps, cashBasisRepository!, period, comparativePeriod)
      : null;
  const rows = cashLens
    ? cashLens.rows
    : await loadAccountMovements(deps, period, comparativePeriod);

  const revenueLines: IncomeStatementLine[] = [];
  const cogsLines: IncomeStatementLine[] = [];
  const operatingExpenseLines: IncomeStatementLine[] = [];
  const otherIncomeLines: IncomeStatementLine[] = [];
  const otherExpenseLines: IncomeStatementLine[] = [];
  let salesReturns = zeroFigure(hasComparative);
  let salesDiscounts = zeroFigure(hasComparative);

  for (const row of rows) {
    const { account, figure } = row;

    // The Profit/Loss Allocation sweep's own clearing leg is never a
    // Revenue or Expense figure (Architecture §7.3, founder decision
    // 2026-07-27) — same unconditional exclusion, and the same reason for
    // expressing it as a role comparison on a row already fetched rather
    // than a `resolve()` call, as `getProfitAndLoss`.
    //
    // Kept even though Income Summary is now EQUITY-typed and `isReported`
    // would already drop it: this line states the accounting rule, and the
    // type check states which statement an account belongs on. If the
    // clearing account were ever retyped, the rule should survive.
    if (account.systemRole === 'INCOME_SUMMARY') continue;
    if (!isReported(account.type)) continue;
    if (isEmpty(figure)) continue;

    if (account.systemRole === 'SALES_RETURNS') {
      // Deductions are reported as the MAGNITUDE of the deduction. A
      // return debits a credit-normal revenue account, so its
      // normal-direction movement is negative and negating it gives the
      // amount actually deducted. Negated, never absoluted: if this
      // account somehow moved the other way, the reader should see a
      // negative deduction rather than a silently flipped one.
      salesReturns = addFigures(salesReturns, negateFigure(figure));
      continue;
    }
    if (account.systemRole === 'SALES_DISCOUNTS') {
      salesDiscounts = addFigures(salesDiscounts, negateFigure(figure));
      continue;
    }

    const isCostOfSales =
      account.systemRole !== null && COST_OF_SALES_ROLES.has(account.systemRole);
    if (isCostOfSales) {
      cogsLines.push(toLine(row, figure));
      continue;
    }

    // Section placement is `incomeStatementClass`, never the account type.
    // The type says what KIND of thing the account is (and therefore
    // whether the close sweeps it); the class says WHERE ON THE STATEMENT
    // it is reported. Gains and interest income are REVENUE and are
    // reported below operating income because they are NON_OPERATING —
    // two answers to two questions, which the retired `OTHER` type used to
    // conflate into one.
    if (account.type === 'REVENUE') {
      if (account.incomeStatementClass === 'NON_OPERATING') {
        otherIncomeLines.push(toLine(row, figure));
      } else {
        revenueLines.push(toLine(row, figure));
      }
      continue;
    }

    // A null `incomeStatementClass` means operating: AC-159 defines
    // operating expenses as the costs of normal operations, and a cost
    // nobody has classified is far more likely to be ordinary than
    // extraordinary. The alternative — a third "unclassified" section —
    // would put a real cost somewhere no reader looks.
    if (account.incomeStatementClass === 'NON_OPERATING') {
      otherExpenseLines.push(toLine(row, figure));
    } else {
      operatingExpenseLines.push(toLine(row, figure));
    }
  }

  // FR-11. One index for every section, built from the rows already
  // loaded — `AccountFigure.account` is the full record, so the hierarchy
  // costs no extra query.
  const accountsById = new Map(rows.map((row) => [row.account.id, row.account]));

  const revenue = section('Revenue', revenueLines, accountsById, hasComparative);
  const costOfGoodsSold = section('Cost of Goods Sold', cogsLines, accountsById, hasComparative);
  const operatingExpenses = section(
    'Operating Expenses',
    operatingExpenseLines,
    accountsById,
    hasComparative,
  );
  const otherIncome = section('Other Income', otherIncomeLines, accountsById, hasComparative);
  const otherExpenses = section('Other Expenses', otherExpenseLines, accountsById, hasComparative);

  const netSales = subtractFigures(subtractFigures(revenue.total, salesReturns), salesDiscounts);
  const grossProfit = subtractFigures(netSales, costOfGoodsSold.total);
  // Operating income is computed from gross profit on BOTH bases, and on
  // a cash basis that is arithmetically the same as net sales less operating
  // expenses — because cost of goods sold is an accrual-only concept and its
  // cash-basis total is structurally zero. The line is reported as absent,
  // not computed as absent: the subtotal below it stays correct either way.
  const operatingIncome = subtractFigures(grossProfit, operatingExpenses.total);
  const incomeBeforeTax = subtractFigures(
    addFigures(operatingIncome, otherIncome.total),
    otherExpenses.total,
  );
  const incomeTaxExpense = zeroFigure(hasComparative);
  const netIncome = subtractFigures(incomeBeforeTax, incomeTaxExpense);

  return {
    header: makeHeader({
      statement: 'INCOME_STATEMENT',
      title: basis === 'CASH' ? 'Income Statement (cash basis)' : 'Income Statement',
      basis,
      periodStart: startDate,
      periodEnd: endDate,
      comparativePeriodStart: comparativeStartDate,
      comparativePeriodEnd: comparativeEndDate,
      generatedAt,
    }),
    cashBasis: cashLens ? explanationFor(cashLens.lens) : null,
    revenue,
    salesReturns,
    salesDiscounts,
    netSales,
    netSalesNote: NET_SALES_NOTE,
    costOfGoodsSold,
    cogsNote:
      basis === 'CASH'
        ? CASH_BASIS_NO_GROSS_PROFIT_NOTE
        : cogsLines.length === 0
          ? COGS_NOTE_NO_COST_OF_SALES
          : COGS_NOTE_WITH_COST_OF_SALES,
    grossProfit,
    // TR-RPT-03, verbatim: "cash basis has no gross profit line and the
    // report must say so rather than showing a wrong one". A margin of net
    // cash received over cash paid for goods is not gross margin — the two
    // sides are not matched to each other — so none is reported, and
    // `cogsNote` above says why in the place the reader is already looking.
    grossProfitMargin: basis === 'CASH' ? null : marginOn(grossProfit.amount, netSales.amount),
    operatingExpenses,
    operatingIncome,
    otherIncome,
    otherExpenses,
    incomeBeforeTax,
    incomeTaxExpense,
    incomeTaxNote: INCOME_TAX_NOTE_NO_TAX_MODULE,
    netIncome,
  };
}

/**
 * Only the two temporary account types belong on an Income Statement.
 * ASSET, LIABILITY and EQUITY balances are the Balance Sheet's subject.
 *
 * This set MUST be the same set the period close sweeps into equity
 * (`close.service.ts` `readClosingPlan`) and the same set INV-09 re-derives
 * net income from (`ledger-verification.ts`). It was not, once: the
 * retired `OTHER` type was reported here and swept by neither, so a gain on
 * disposal was published as profit that retained earnings never received,
 * and the difference compounded forward year after year while INV-09 —
 * which shared the close's definition rather than this one — passed.
 * Widening this predicate without widening those two reintroduces exactly
 * that.
 */
function isReported(type: string): boolean {
  return type === 'REVENUE' || type === 'EXPENSE';
}

/** A line with nothing in it in EITHER period is omitted. A line that is
 * zero this period but had activity in the comparative one is kept — that
 * is a change worth seeing, and dropping it would leave the variance
 * column unable to explain itself. */
function isEmpty(figure: StatementFigure): boolean {
  return figure.amount.isZero() && (figure.comparativeAmount?.isZero() ?? true);
}

function toLine(row: AccountFigure, figure: StatementFigure): IncomeStatementLine {
  return {
    accountId: row.account.id,
    accountCode: row.account.code,
    accountName: row.account.name,
    figure,
    // FR-11 placeholders. `applyRollup` replaces both once the section is
    // known — a line cannot know its own depth before it has been placed.
    depth: 0,
    rolledUpFigure: figure,
  };
}

/**
 * One section, totalled and rolled up.
 *
 * The total is built from each line's own `figure`, exactly as it always
 * was. FR-11's rollup is additive — it re-orders the lines and stamps
 * `depth` and `rolledUpFigure`, and never touches `figure` — so it cannot
 * change this figure by construction. See `account-rollup.ts` for why that
 * is the whole safety property.
 *
 * Unlike the Balance Sheet there is no empty-line filter here: this builder
 * drops zero lines before they ever enter the array (see the `isEmpty`
 * guard in the main loop), which also means a parent with no balance of its
 * own never reaches the rollup and its children stay at the top level. That
 * is the honest outcome — a section total is unaffected either way, and
 * inventing a zero-balance parent line to nest them under would be adding a
 * row the ledger does not have.
 */
function section(
  title: string,
  lines: IncomeStatementLine[],
  accountsById: Map<string, Account>,
  hasComparative: boolean,
): IncomeStatementSection {
  return {
    title,
    lines: applyRollup(lines, accountsById),
    total: sumFigures(
      lines.map((line) => line.figure),
      hasComparative,
    ),
  };
}

/**
 * F-34 / AC-172: Gross Profit ÷ NET Sales, as a percentage to two decimal
 * places. Net sales, never gross — a discount given is revenue that was
 * never earned, and dividing by gross sales would flatter the margin by
 * exactly the discounts handed out.
 *
 * Null, not zero, when net sales are zero: a margin on no sales is
 * undefined. Reporting 0.00% would assert that every taka of sales was
 * consumed by cost, which is a claim about a period in which nothing was
 * sold.
 */
function marginOn(grossProfit: Prisma.Decimal, netSales: Prisma.Decimal): Prisma.Decimal | null {
  if (netSales.isZero()) return null;
  return grossProfit.dividedBy(netSales).times(100).toDecimalPlaces(2);
}

/**
 * What the cash-basis filter did, in figures and in words.
 *
 * The three notes are TR-RPT-03's category table, restated for a reader
 * rather than for an implementer, and they are attached to the statement
 * itself rather than left to a client to remember — a cash-basis Income
 * Statement that does not explain its missing gross profit line reads as a
 * broken accrual one.
 *
 * `notYetReTimed` earns a fourth note only when it is non-zero. A permanent
 * paragraph about accruals this build does not re-time would be noise on the
 * overwhelming majority of statements, where the figure is zero and nothing
 * is understated.
 */
function explanationFor(lens: {
  unattributed: Prisma.Decimal;
  adjustments: {
    revenueRemoved: Prisma.Decimal;
    revenueAddedBack: Prisma.Decimal;
    expenseRemoved: Prisma.Decimal;
    expenseAddedBack: Prisma.Decimal;
    nonCashExpenseExcluded: Prisma.Decimal;
    notYetReTimed: Prisma.Decimal;
  };
}): CashBasisExplanation {
  const notes = [CASH_BASIS_NO_GROSS_PROFIT_NOTE, CASH_BASIS_OWNER_MOVEMENTS_NOTE];

  if (!lens.adjustments.notYetReTimed.isZero()) {
    notes.push(
      `${lens.adjustments.notYetReTimed.toFixed(2)} of costs and income recorded as owing — ` +
        'work done or received that had no invoice or bill behind it — has been taken out of ' +
        'this period and has not been added back at the date the money moved. This figure is ' +
        'therefore missing from the cash view rather than misplaced within it.',
    );
  }
  if (!lens.unattributed.isZero()) {
    notes.push(
      `${lens.unattributed.toFixed(2)} of money received or paid could not be traced to any ` +
        'income or cost account, because the invoice or bill it settles was never recorded in ' +
        'the books. It is reported here rather than dropped, and it is worth finding.',
    );
  }

  return {
    adjustments: { ...lens.adjustments, unattributed: lens.unattributed },
    notes,
  };
}
