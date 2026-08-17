import type { StatementFigure, StatementHeader, StatementTieOut } from '../types.js';

// ─────────────────────────────────────────────────────────────────────────
// Cash Flow Statement (FR-154, TR-RPT-01, TR-RPT-02, INV-10)
//
// The one primary statement the PRD deferred, and the reason it gave was
// precise: it "requires a fully classified accrual set". That set exists.
// Every account carries a `cashFlowClass` — defaulted by type at seed,
// overridable per account (FR-14), validated on write — and until now it
// was read by nothing at all. This statement is its only consumer, which
// is why the classification's edge cases are argued out here rather than
// assumed.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The three sections FR-154 names, plus the one it does not.
 *
 * `UNCLASSIFIED` is not a fourth kind of activity — there is no such thing.
 * It is the section for cash that MOVED and that the chart of accounts
 * could not place, and it exists so that the statement's sections always
 * add up to the actual change in cash.
 *
 * The alternative was to drop unplaceable movements, which is the one
 * outcome that must not happen: a Cash Flow Statement whose sections sum to
 * something other than the change in the bank balance is not a
 * presentation choice, it is a wrong report, and TR-RPT-02 is the invariant
 * that says so. A visible section with a note naming the accounts involved
 * is recoverable; a silently missing 50,000 is not.
 */
export type CashFlowActivity = 'OPERATING' | 'INVESTING' | 'FINANCING' | 'UNCLASSIFIED';

/**
 * One line on either presentation.
 *
 * `accountId` is null on a line that is not a single account — the net
 * income the indirect presentation starts from, and the adjustment
 * subtotals that reconcile it. Same convention as `BalanceSheetLine`, and
 * the same reason: a drill-through has to be able to tell a line it can
 * follow from one it cannot.
 *
 * Every figure is SIGNED in cash terms: positive is cash arriving, negative
 * is cash leaving. That holds on every line of both presentations and on
 * every subtotal, so a reader adding a column down gets the section total
 * without having to work out which lines to subtract. It is also why C-01
 * matters here more than anywhere else in the product — a negative
 * operating cash flow is a fact about a period, not an error, and nothing
 * on this statement is coloured by its sign.
 */
export interface CashFlowLine {
  accountId: string | null;
  accountCode: string | null;
  label: string;
  figure: StatementFigure;
}

export interface CashFlowSection {
  activity: CashFlowActivity;
  title: string;
  lines: CashFlowLine[];
  total: StatementFigure;
  /** Present only where the section needs to explain itself — an empty
   * unclassified section says why it is empty rather than rendering as a
   * blank block that reads as missing data. */
  note: string | null;
}

/**
 * The DIRECT presentation (TRD §5.8, "Cash Flow (direct)").
 *
 * Built from journal LINES: every entry that touches a cash, bank or wallet
 * GL account, with the cash that moved attributed to that entry's non-cash
 * legs and classified by each leg's own account's `cashFlowClass`.
 *
 * FR-154 makes this the default presentation because it is readable by a
 * non-accountant: it says money came in from customers and went out to
 * suppliers, in those words, without asking the reader to understand why
 * depreciation is added back to profit.
 */
export interface DirectCashFlow {
  /** What this presentation is, in one paragraph. It travels WITH the
   * presentation rather than in the report's general `notes`, so a page
   * showing one of the two never prints a paragraph explaining the other. */
  presentationNote: string;
  operating: CashFlowSection;
  investing: CashFlowSection;
  financing: CashFlowSection;
  unclassified: CashFlowSection;
  /** Operating + investing + financing + unclassified. */
  netChangeInCash: StatementFigure;
}

/**
 * The INDIRECT presentation (TRD §5.8, "Cash Flow (indirect)").
 *
 * Built from ACCOUNT MOVEMENTS: net income for the period, reconciled to
 * cash by removing what did not move cash and adding what moved cash
 * without touching profit. It reads no journal line and knows nothing about
 * how the direct presentation reached its answer.
 *
 * ── Why the two agree, and why that is arithmetic rather than luck ──────
 *
 * Every entry balances, so across the period the debit-direction movements
 * of every account sum to zero. Split the cash accounts out of that sum and
 * it rearranges to exactly:
 *
 *     change in cash = net income + Σ (cash effect of every other account)
 *
 * where an account's "cash effect" is its period movement written in the
 * direction cash moves: an increase in a receivable consumes cash, an
 * increase in a payable releases it. That identity is the whole indirect
 * method, and it is exact — there is no residual term and nothing is
 * approximated.
 *
 * ── The double-count the schema comments warn about ────────────────────
 *
 * `6700 Depreciation` carries NO `cashFlowClass`, and the migration that
 * backfilled the column says why in as many words: it "is the archetypal
 * non-cash adjustment added back in the indirect presentation, and
 * classifying it into an operating/investing/financing section would
 * double-count it there".
 *
 * The trap is one step further along. Depreciation is inside net income as
 * a deduction, so the presentation adds it back; its counterpart,
 * Accumulated Depreciation, is a balance-sheet account with a movement of
 * its own. Add the charge back AND report the counterpart's movement in a
 * section, and the same 5,000 is counted twice. The presentation below
 * resolves it the way a textbook does: the add-back is netted against the
 * counterpart, which is why an unclassified non-cash charge and an
 * unclassified balance-sheet counterpart both land in `residual` and cancel
 * there. `residual` is zero in a correctly classified book, and when it is
 * not zero it names the accounts — see `CashFlowStatementReport.residual`.
 */
export interface IndirectCashFlow {
  /** See `DirectCashFlow.presentationNote`. */
  presentationNote: string;
  /** The Income Statement's figure for the same period, derived here from
   * the same revenue and expense movements rather than taken from that
   * report — see this module's header on why the two derivations are kept
   * apart. */
  netIncome: StatementFigure;
  /** Charges inside net income that moved no cash, added back. Depreciation
   * is the archetype. */
  nonCashAdjustments: CashFlowSection;
  /** Income and costs inside net income whose cash effect is reported under
   * investing or financing instead — a gain on disposal, whose whole cash
   * effect is the disposal proceeds. Removed from operating so it is not
   * counted in both places. */
  reclassifiedItems: CashFlowSection;
  /** FR-154's working-capital movements: receivables, payables,
   * prepayments, accruals, unearned revenue — every non-cash balance-sheet
   * account classified OPERATING. */
  workingCapitalChanges: CashFlowSection;
  /** Net income + non-cash adjustments + reclassified items + working
   * capital. */
  operatingTotal: StatementFigure;
  investing: CashFlowSection;
  financing: CashFlowSection;
  /**
   * What is left over: the non-cash charges added back above, plus the
   * balance-sheet accounts carrying no classification of their own.
   *
   * Zero in a correctly classified book, and zero for a reason rather than
   * by coincidence — a depreciation charge and its accumulated-depreciation
   * counterpart are both unclassified, so the add-back and the counterpart's
   * movement cancel here. A non-zero figure means one half of such a pair
   * carries a classification and the other does not, and the lines say
   * which.
   */
  unclassified: CashFlowSection;
  /** Operating + investing + financing + unclassified. */
  netChangeInCash: StatementFigure;
}

/**
 * TR-RPT-01, as a structure rather than only as a test.
 *
 * The requirement is that the two presentations produce an identical net
 * change in cash. It is asserted on the statement itself (`netChange`), and
 * the per-section comparison is reported beside it because a difference
 * there is informative rather than wrong: it means a transaction moved
 * value between two sections without moving cash — equipment bought on
 * credit is the standard example, and every framework requires it to be
 * disclosed apart from the sections rather than inside them.
 */
export interface CashFlowPresentationComparison {
  /** `TOTAL` is the row TR-RPT-01 is actually about; the four activity rows
   * are the diagnostic beneath it. */
  activity: CashFlowActivity | 'TOTAL';
  label: string;
  direct: StatementFigure;
  indirect: StatementFigure;
  /** `direct − indirect`. Zero on every section in a book with no non-cash
   * investing or financing transactions. */
  difference: StatementFigure;
  explanation: string;
}

export interface CashFlowStatementReport {
  header: StatementHeader;

  /** Cash at the end of the day before the period opened. */
  beginningCash: StatementFigure;
  /** Cash at the period's end date. The figure TR-RPT-02 ties out three
   * ways. */
  endingCash: StatementFigure;

  direct: DirectCashFlow;
  indirect: IndirectCashFlow;

  /** TR-RPT-01, per section and in total. */
  comparison: CashFlowPresentationComparison[];

  /** TR-RPT-01's requirement, asserted: the two presentations agree on the
   * net change in cash. */
  presentationsAgree: StatementTieOut;
  /** The classified sections add up to what the cash accounts actually did
   * over the period — beginning cash plus net change equals ending cash. */
  movementTieOut: StatementTieOut;
  /**
   * TR-RPT-02 / INV-10's third leg, on the statement.
   *
   * The Balance Sheet already asserts its own cash against the sum of money
   * locations (`cashTieOut`). This asserts the Cash Flow Statement's ending
   * cash against the same money-location total, which — with the Balance
   * Sheet's assertion — is what makes all three equal rather than two of
   * them agreeing while the third is never asked.
   */
  endingCashTieOut: StatementTieOut;

  /** Written by the backend and rendered verbatim (A6). */
  notes: readonly string[];
}
