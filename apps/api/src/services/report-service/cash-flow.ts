import { Prisma, type Account } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { deriveDirectCashFlow } from './cash-flow/direct.js';
import { deriveIndirectCashFlow } from './cash-flow/indirect.js';
import {
  BASIS_NOTE_REASON,
  NEGATIVE_IS_NOT_AN_ERROR_NOTE,
  PROFIT_IS_NOT_CASH_NOTE,
} from './cash-flow/notes.js';
import type {
  CashFlowActivity,
  CashFlowPresentationComparison,
  CashFlowStatementReport,
} from './cash-flow/types.js';
import {
  loadAccountMovements,
  type StatementDataDeps,
  type StatementPeriod,
} from './statement-data.js';
import {
  CASH_ROLES,
  addFigures,
  figureOf,
  instantBefore,
  makeHeader,
  subtractFigures,
  tieOut,
} from './statement-support.js';
import type { PeriodStatementInput, StatementFigure } from './types.js';

/**
 * Cash Flow Statement (FR-154, TR-RPT-01, TR-RPT-02, INV-10).
 *
 * The fourth primary statement, and the one the PRD deferred with a precise
 * reason: it "requires a fully classified accrual set across inventory and
 * fixed assets to be correct". That set now exists — every account carries
 * a `cashFlowClass`, stored, defaulted by type, validated on write, and
 * until this file read by absolutely nothing.
 *
 * ── Two presentations, derived apart on purpose ────────────────────────
 *
 * FR-154 requires BOTH the direct and the indirect presentation "generated
 * from the same classified ledger data", and TR-RPT-01 requires them to
 * produce an identical net change in cash, "asserted by test and by runtime
 * verification".
 *
 * That assertion is worth making only if the two could disagree, so they
 * are built from different things:
 *
 *   DIRECT   walks journal LINES, groups them into entries, keeps the
 *            entries that touched cash, and classifies the money by the
 *            counter-account of each non-cash leg. It never reads a
 *            balance.
 *   INDIRECT walks ACCOUNT MOVEMENTS from Balance Engine — net income, then
 *            everything else written in the direction cash moved. It never
 *            opens a line, never groups an entry, and never sees the direct
 *            answer.
 *
 * Neither is computed from the other, and neither is a re-presentation of
 * the other's output. `presentationsAgree` below is therefore a real
 * assertion about the books rather than a tautology about this file.
 *
 * ── Three tie-outs, and what each one can catch ────────────────────────
 *
 *   presentationsAgree  TR-RPT-01. Direct net change == indirect net change.
 *                       Catches a classification the two traversals read
 *                       differently.
 *   movementTieOut      The classified sections add up to what the cash
 *                       accounts actually did: beginning + net change ==
 *                       ending. Catches cash that moved and reached no
 *                       section at all.
 *   endingCashTieOut    TR-RPT-02 / INV-10's third leg. Ending cash here ==
 *                       the sum of the money locations. The Balance Sheet
 *                       already asserts its own cash against that same
 *                       total, so asserting this one is what makes all
 *                       THREE equal rather than two of them agreeing while
 *                       the third is never asked.
 *
 * ── INV-18: which basis this statement claims ──────────────────────────
 *
 * ACCRUAL, and deliberately, not because it is the default. A cash flow
 * statement is about money that moved, which invites the answer "cash
 * basis" — and that answer would be false. TR-RPT-03 defines the cash basis
 * as a FILTER that re-times revenue to when it was received and expense to
 * when it was paid; no such filter runs here. The indirect presentation
 * begins from the period's accrual net income and reconciles it to cash,
 * so a `CASH` stamp would put an accrual figure under a cash-basis heading
 * on the statement's own first line. The header states the basis of the
 * books the statement was drawn from, which is the only claim it can
 * honestly make; `notes` says so in words.
 *
 * `basis=CASH` is refused rather than accepted and ignored — see
 * `refuseCashBasisCashFlow`.
 */
export async function buildCashFlowStatement(
  deps: StatementDataDeps,
  input: PeriodStatementInput,
  generatedAt: Date,
): Promise<CashFlowStatementReport> {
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
  if (input.basis === 'CASH') refuseCashBasisCashFlow();

  const hasComparative = comparativeStartDate !== undefined && comparativeEndDate !== undefined;
  const period: StatementPeriod = { startDate, endDate };
  const comparativePeriod: StatementPeriod | undefined = hasComparative
    ? { startDate: comparativeStartDate, endDate: comparativeEndDate }
    : undefined;

  // ONE load of every account's movement, shared by the indirect derivation
  // and by the direct one's need for the chart. The direct derivation does
  // not read a single movement from it — it takes only the `account`
  // records, because it has to know which accounts are cash accounts and
  // how each non-cash account is classified.
  const rows = await loadAccountMovements(deps, period, comparativePeriod);
  const accountsById = new Map<string, Account>(rows.map((row) => [row.account.id, row.account]));

  const [direct, beginningCash, endingCash, moneyLocationTotal] = await Promise.all([
    deriveDirectCashFlow(deps, accountsById, period, comparativePeriod),
    cashAt(
      deps,
      accountsById,
      instantBefore(startDate),
      comparativeStartDate ? instantBefore(comparativeStartDate) : undefined,
    ),
    cashAt(deps, accountsById, endDate, comparativeEndDate),
    deps.balances.getTotalLiquidBalance(endDate),
  ]);
  const indirect = deriveIndirectCashFlow(rows, hasComparative);

  return {
    header: makeHeader({
      statement: 'CASH_FLOW_STATEMENT',
      title: 'Cash Flow Statement',
      // See this file's header. Not a default: this statement is ABOUT cash
      // and is drawn FROM accrual books, and the header names the books.
      basis: 'ACCRUAL',
      periodStart: startDate,
      periodEnd: endDate,
      comparativePeriodStart: comparativeStartDate,
      comparativePeriodEnd: comparativeEndDate,
      generatedAt,
    }),
    beginningCash,
    endingCash,
    direct,
    indirect,
    comparison: compare(direct, indirect),
    presentationsAgree: tieOut({
      label: 'The two presentations agree on the change in cash',
      left: direct.netChangeInCash.amount,
      leftLabel: 'Net change in cash, direct presentation',
      right: indirect.netChangeInCash.amount,
      rightLabel: 'Net change in cash, indirect presentation',
      agreesVerdict:
        `Agrees. Both presentations put the change in cash for this period at ` +
        `${direct.netChangeInCash.amount.toFixed(2)}. One counted the money as it moved; the ` +
        'other started from the profit and worked back to the money. They were derived ' +
        'separately and they arrived at the same figure.',
      disagreesVerdict: (difference) =>
        `DO NOT AGREE. The direct presentation puts the change in cash at ` +
        `${direct.netChangeInCash.amount.toFixed(2)} and the indirect one at ` +
        `${indirect.netChangeInCash.amount.toFixed(2)}, a difference of ${difference}. The two ` +
        'are derived from the same books by different routes, so they cannot differ unless ' +
        'something in those books is inconsistent. Run the Verification Report before relying ' +
        'on either column.',
    }),
    // Beginning and ending cash come from BALANCES — a third answer to the
    // same question, computed from neither presentation — so this asserts
    // the classified sections against what the cash accounts actually did.
    // It is the tie-out that catches cash moving without reaching a section,
    // which is the one failure the two presentations agreeing cannot reveal:
    // they would agree on the same wrong figure.
    movementTieOut: tieOut({
      label: 'Beginning cash plus the change equals ending cash',
      left: addFigures(beginningCash, direct.netChangeInCash).amount,
      leftLabel: 'Beginning cash plus the change this statement reports',
      right: endingCash.amount,
      rightLabel: 'Cash at the end of the period',
      agreesVerdict:
        `Agrees. Cash opened at ${beginningCash.amount.toFixed(2)}, the sections above account ` +
        `for a change of ${direct.netChangeInCash.amount.toFixed(2)}, and cash closed at ` +
        `${endingCash.amount.toFixed(2)}. Every taka that moved is on this statement.`,
      disagreesVerdict: (difference) =>
        `DOES NOT AGREE. Cash opened at ${beginningCash.amount.toFixed(2)} and closed at ` +
        `${endingCash.amount.toFixed(2)}, but the sections above account for a change of ` +
        `${direct.netChangeInCash.amount.toFixed(2)} — ${difference} adrift. That means money ` +
        'moved without reaching any section of this statement, and the figures above understate ' +
        'what happened by exactly that amount.',
    }),
    endingCashTieOut: tieOut({
      label: 'Ending cash on this statement = sum of money locations',
      left: endingCash.amount,
      leftLabel: 'Cash at the end of the period on this statement',
      right: moneyLocationTotal,
      rightLabel: 'Sum of every money location',
      agreesVerdict:
        `Agrees. The ${endingCash.amount.toFixed(2)} this statement closes on is the same money ` +
        'the money-location list adds up to. The Balance Sheet asserts its own cash against that ' +
        'same total, so all three agree.',
      disagreesVerdict: (difference) =>
        `DOES NOT AGREE. This statement closes on ${endingCash.amount.toFixed(2)} while the ` +
        `money locations add up to ${moneyLocationTotal.toFixed(2)}, a difference of ` +
        `${difference}. That means money moved through a cash, bank or wallet account without ` +
        'naming the location it moved in or out of, or named one without moving through the ' +
        'account. Neither this statement nor the Balance Sheet can be relied on until the ' +
        'Verification Report has been run.',
    }),
    // The notes that are true of the statement whichever presentation is on
    // screen. Each presentation carries its OWN note (`presentationNote`),
    // so a reader looking at one is never given a paragraph explaining the
    // other — which on a Simple-mode screen, where the second presentation
    // is not offered at all, would be a paragraph about a thing that is not
    // there.
    notes: [PROFIT_IS_NOT_CASH_NOTE, NEGATIVE_IS_NOT_AN_ERROR_NOTE, BASIS_NOTE_REASON],
  };
}

// ── helpers ──────────────────────────────────────────────────────────────

/**
 * Cash at a date: the sum of every money-location GL account's balance,
 * resolved BY ROLE and never by code (R-11, TR-COA-01).
 *
 * The same definition `buildBalanceSheet` uses for its own cash line, and
 * deliberately the same — the two statements asserting different cash
 * figures at the same date is the failure TR-RPT-02 exists to prevent, and
 * a second definition of "which accounts are cash" is how that happens.
 * Both read `CASH_ROLES`, which is stated once.
 */
async function cashAt(
  deps: StatementDataDeps,
  accountsById: Map<string, Account>,
  asOf: Date,
  comparativeAsOf: Date | undefined,
): Promise<StatementFigure> {
  const cashAccounts = [...accountsById.values()].filter(
    (account) => account.systemRole !== null && CASH_ROLES.has(account.systemRole),
  );
  const [current, comparative] = await Promise.all([
    Promise.all(cashAccounts.map((account) => deps.balances.getAccountBalance(account.id, asOf))),
    comparativeAsOf
      ? Promise.all(
          cashAccounts.map((account) =>
            deps.balances.getAccountBalance(account.id, comparativeAsOf),
          ),
        )
      : Promise.resolve(null),
  ]);

  const sum = (values: Prisma.Decimal[]) =>
    values.reduce((total, value) => total.plus(value), new Prisma.Decimal(0));
  return figureOf(sum(current), comparative ? sum(comparative) : null);
}

/**
 * TR-RPT-01, section by section as well as in total.
 *
 * The TOTAL row is the requirement and it must always be zero. The three
 * activity rows may legitimately differ, and a difference there is
 * information rather than a fault: it means value moved between two
 * sections without money moving — equipment bought on terms is the standard
 * case, and every framework requires such a transaction to be disclosed
 * apart from the sections rather than buried inside one. The explanation
 * says which situation the reader is looking at rather than leaving a
 * non-zero row to read as an error.
 */
function compare(
  direct: CashFlowStatementReport['direct'],
  indirect: CashFlowStatementReport['indirect'],
): CashFlowPresentationComparison[] {
  const rows: {
    activity: CashFlowActivity | 'TOTAL';
    label: string;
    direct: StatementFigure;
    indirect: StatementFigure;
  }[] = [
    {
      activity: 'OPERATING',
      label: 'Operating activities',
      direct: direct.operating.total,
      indirect: indirect.operatingTotal,
    },
    {
      activity: 'INVESTING',
      label: 'Investing activities',
      direct: direct.investing.total,
      indirect: indirect.investing.total,
    },
    {
      activity: 'FINANCING',
      label: 'Financing activities',
      direct: direct.financing.total,
      indirect: indirect.financing.total,
    },
    {
      activity: 'UNCLASSIFIED',
      label: 'Movements not classified to an activity',
      direct: direct.unclassified.total,
      indirect: indirect.unclassified.total,
    },
    {
      activity: 'TOTAL',
      label: 'Net change in cash',
      direct: direct.netChangeInCash,
      indirect: indirect.netChangeInCash,
    },
  ];

  return rows.map((row) => {
    const difference = subtractFigures(row.direct, row.indirect);
    const agrees = difference.amount.isZero();
    return {
      activity: row.activity,
      label: row.label,
      direct: row.direct,
      indirect: row.indirect,
      difference,
      explanation: agrees
        ? row.activity === 'TOTAL'
          ? 'The two presentations agree, which is what makes either of them trustworthy.'
          : 'Both presentations place the same amount in this section.'
        : row.activity === 'TOTAL'
          ? 'The two presentations disagree on the total, which they cannot do unless the ' +
            'books themselves are inconsistent. Run the Verification Report.'
          : 'The two presentations place different amounts in this section while agreeing on ' +
            'the total. Something moved value between sections without moving money — buying ' +
            'equipment on terms rather than paying for it is the usual cause, and it belongs ' +
            'disclosed on its own rather than inside a section.',
    };
  });
}

/**
 * A cash-basis Cash Flow Statement is refused, by name and with the reason.
 *
 * Written here rather than reusing `refuseCashBasis` from
 * `statement-support.ts`, because that message's middle argument — "what a
 * business owns and owes on a given day is the same fact either way" — is
 * about a statement of position and would be a true sentence about the
 * wrong report. The refusal has to explain THIS statement, and the
 * explanation is different: this one already reports money and only money,
 * so there is nothing for the filter to narrow down.
 */
function refuseCashBasisCashFlow(): never {
  throw new ValidationError(
    'A Cash Flow Statement on a cash basis is not something this system can produce, so it ' +
      'will not pretend to. Every figure on this statement is already money that actually ' +
      'moved, on the date it moved, so there is nothing left for the basis switch to narrow ' +
      'down. What that switch changes is which income and which costs count as belonging to a ' +
      'period, and that is the question the Income Statement answers. Use the Income Statement, ' +
      'or the comparison of the two bases, for that question.',
    { rule: 'TR-RPT-03' },
  );
}
