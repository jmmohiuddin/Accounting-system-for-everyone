import type { StatementFigureDto, StatementHeaderDto, StatementTieOutDto } from './report.js';

// ─────────────────────────────────────────────────────────────────────────
// Cash Flow Statement (FR-154, TR-RPT-01, TR-RPT-02, INV-10)
//
// The fourth primary statement, in both presentations FR-154 requires.
// Direct is the default because it is readable by a non-accountant;
// indirect is available in Accounting Mode. BOTH always come back on one
// response — the requirement is that they are generated from the same
// classified data and agree on the net change in cash, and a client that
// had to fetch them separately could be shown two answers computed a
// moment apart.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The three sections FR-154 names, plus `UNCLASSIFIED` for cash that moved
 * against accounts the chart has not classified.
 *
 * That fourth section exists so the sections always add up to the actual
 * change in cash. Dropping unplaceable movements would produce a statement
 * whose total disagrees with the bank, which TR-RPT-02 forbids; a visible
 * section naming the accounts is recoverable, a silently missing amount is
 * not. It is normally empty and says so.
 */
export type CashFlowActivityDto = 'OPERATING' | 'INVESTING' | 'FINANCING' | 'UNCLASSIFIED';

/**
 * One line on either presentation.
 *
 * Every figure is SIGNED in cash terms — positive is money arriving,
 * negative is money leaving — on lines, subtotals and totals alike, so a
 * reader adding a column down reaches the section total without working out
 * which rows to subtract. `display` already carries the parentheses
 * convention (RS-11); the client never re-decides it.
 *
 * `accountId` is null on a line that is not one account: net income, and
 * the adjustment blocks that reconcile it to cash.
 */
export interface CashFlowLineDto {
  accountId: string | null;
  accountCode: string | null;
  label: string;
  figure: StatementFigureDto;
}

export interface CashFlowSectionDto {
  activity: CashFlowActivityDto;
  title: string;
  lines: CashFlowLineDto[];
  total: StatementFigureDto;
  /** Rendered verbatim where present — an empty unclassified section says
   * every taka was placed, rather than reading as missing data. */
  note: string | null;
}

/** FR-154's default presentation: the money that moved, and what each
 * amount was for. */
export interface DirectCashFlowDto {
  /** What this presentation is, in one paragraph — carried WITH the
   * presentation so a page showing one never prints the other's
   * explanation. */
  presentationNote: string;
  operating: CashFlowSectionDto;
  investing: CashFlowSectionDto;
  financing: CashFlowSectionDto;
  unclassified: CashFlowSectionDto;
  netChangeInCash: StatementFigureDto;
}

/**
 * FR-154's Accounting-Mode presentation: profit for the period, reconciled
 * back to the money.
 *
 * Derived on the server from account movements alone, with no knowledge of
 * how the direct presentation reached its answer — which is what makes
 * `presentationsAgree` an assertion rather than a tautology.
 */
export interface IndirectCashFlowDto {
  /** See `DirectCashFlowDto.presentationNote`. */
  presentationNote: string;
  netIncome: StatementFigureDto;
  /** Charges inside profit that moved no money, added back. */
  nonCashAdjustments: CashFlowSectionDto;
  /** Income and costs inside profit whose money effect is reported under
   * investing or financing instead. */
  reclassifiedItems: CashFlowSectionDto;
  workingCapitalChanges: CashFlowSectionDto;
  operatingTotal: StatementFigureDto;
  investing: CashFlowSectionDto;
  financing: CashFlowSectionDto;
  unclassified: CashFlowSectionDto;
  netChangeInCash: StatementFigureDto;
}

/**
 * TR-RPT-01, section by section as well as in total.
 *
 * The `TOTAL` row is the requirement and must always agree. A difference on
 * one of the activity rows while the total agrees is information rather
 * than a fault, and `explanation` says which of the two the reader is
 * looking at — computed by the server (A6), never inferred from the sign.
 */
export interface CashFlowPresentationComparisonDto {
  activity: CashFlowActivityDto | 'TOTAL';
  label: string;
  direct: StatementFigureDto;
  indirect: StatementFigureDto;
  difference: StatementFigureDto;
  explanation: string;
}

export interface CashFlowStatementDto {
  header: StatementHeaderDto;
  beginningCash: StatementFigureDto;
  endingCash: StatementFigureDto;
  direct: DirectCashFlowDto;
  indirect: IndirectCashFlowDto;
  comparison: CashFlowPresentationComparisonDto[];
  /** TR-RPT-01: the two presentations agree on the net change in cash. */
  presentationsAgree: StatementTieOutDto;
  /** Beginning cash plus the change this statement reports equals ending
   * cash — the sections account for everything the cash accounts did. */
  movementTieOut: StatementTieOutDto;
  /** TR-RPT-02 / INV-10's third leg: ending cash here equals the sum of the
   * money locations, which the Balance Sheet asserts its own cash against
   * as well. */
  endingCashTieOut: StatementTieOutDto;
  notes: string[];
}
