import type { IsoDateString, MoneyString } from '../common.js';
import type { AccountType, JournalEntryType } from '../enums.js';

// ─────────────────────────────────────────────────────────────────────────
// The primary financial statements (M16, FR-150…FR-158)
// ─────────────────────────────────────────────────────────────────────────

/**
 * Every money figure on a statement, in both the machine form and the form
 * a financial statement prints.
 *
 * `display` exists because RS-11 / GAC-11 require negative figures to
 * render in PARENTHESES on every statement, and because the backend is the
 * only thing allowed to decide what a figure looks like (A6: the client
 * computes nothing, and formatting a number is a computation the two sides
 * could disagree about). `value` stays a plain signed 2-decimal string so
 * anything downstream that needs the number still has it, unparenthesised
 * and parseable.
 *
 * The comparative and variance fields are null — never "0.00" — when no
 * comparative period or date was requested: zero would read as "unchanged",
 * a much stronger claim than "not asked for".
 */
export interface StatementFigureDto {
  value: MoneyString;
  display: string;
  comparativeValue: MoneyString | null;
  comparativeDisplay: string | null;
  variance: MoneyString | null;
  varianceDisplay: string | null;
}

/** A single figure with no comparative — used inside tie-outs and notes. */
export interface PresentedMoneyDto {
  value: MoneyString;
  display: string;
}

export type ReportBasisDto = 'ACCRUAL' | 'CASH';

export type StatementKindDto =
  | 'TRIAL_BALANCE'
  | 'BALANCE_SHEET'
  | 'INCOME_STATEMENT'
  | 'STATEMENT_OF_RETAINED_EARNINGS'
  /** FR-154 — see `dto/cash-flow.ts`. */
  | 'CASH_FLOW_STATEMENT';

/** §16.6 / INV-18: every statement states its basis, its date or period,
 * and when it was generated. */
export interface StatementHeaderDto {
  statement: StatementKindDto;
  title: string;
  basis: ReportBasisDto;
  basisNote: string;
  asOf: IsoDateString | null;
  comparativeAsOf: IsoDateString | null;
  periodStart: IsoDateString | null;
  periodEnd: IsoDateString | null;
  comparativePeriodStart: IsoDateString | null;
  comparativePeriodEnd: IsoDateString | null;
  generatedAt: IsoDateString;
}

/** A two-sided equality the statement asserts about itself, with the
 * verdict written out — §16.6 requires the statement to state the outcome,
 * not merely expose two numbers that happen to match. */
export interface StatementTieOutDto {
  label: string;
  left: PresentedMoneyDto;
  leftLabel: string;
  right: PresentedMoneyDto;
  rightLabel: string;
  difference: PresentedMoneyDto;
  agrees: boolean;
  verdict: string;
}

export type TrialBalanceScopeDto = 'ADJUSTED' | 'UNADJUSTED';

export interface TrialBalanceLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  type: AccountType;
  debitBalance: MoneyString;
  creditBalance: MoneyString;
  /** FR-62. False for a contra account, which carries the opposite side by
   * design. */
  isAbnormal: boolean;
  abnormalExplanation: string | null;
}

/** FR-63 / AC-078 — what a trial balance cannot catch. A required honesty
 * feature: a balanced trial balance is routinely read as "the books are
 * correct", and three of the commonest mistakes pass it cleanly. */
export interface TrialBalanceLimitationDto {
  mistake: string;
  whyItStillBalances: string;
}

export interface TrialBalanceLimitationsDto {
  summary: string;
  cannotCatch: TrialBalanceLimitationDto[];
  whatCatchesThem: string;
}

export interface TrialBalanceDto {
  header: StatementHeaderDto;
  asOf: IsoDateString;
  scope: TrialBalanceScopeDto;
  lines: TrialBalanceLineDto[];
  totalDebit: MoneyString;
  totalCredit: MoneyString;
  balanced: boolean;
  verdict: string;
  limitations: TrialBalanceLimitationsDto;
}

export type BalanceSheetPlacementDto = 'CLASSIFIED' | 'DEFAULTED' | 'LOAN_SPLIT' | 'DERIVED';

export interface BalanceSheetContraLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  figure: StatementFigureDto;
}

export interface BalanceSheetLineDto {
  /** Null on a line that is not a single account — a loan portion placed by
   * the register, or a figure derived from several accounts at once. */
  accountId: string | null;
  accountCode: string | null;
  accountName: string;
  figure: StatementFigureDto;
  grossFigure: StatementFigureDto;
  contraLines: BalanceSheetContraLineDto[];
  placement: BalanceSheetPlacementDto;
  /** FR-11 — depth in the account hierarchy; 0 at the top. Indent by it. */
  depth: number;
  /**
   * FR-11 — own balance plus every descendant's, within this section.
   *
   * Beside `figure`, never instead of it: the section total is built from
   * `figure`, so a renderer that ignores this field gets exactly the
   * statement it got before rollup existed, and one that reads it cannot
   * produce a different total.
   */
  rolledUpFigure: StatementFigureDto;
}

export interface BalanceSheetSectionDto {
  title: string;
  lines: BalanceSheetLineDto[];
  total: StatementFigureDto;
}

/** FR-151 / AC-154. `available: false` means the loan register could not
 * split the balance and the whole of it is shown as long-term — a
 * presentation limit stated as a flag AND in words, because an unsplit loan
 * looks exactly like a loan with nothing due within twelve months. */
export interface LoanClassificationDto {
  available: boolean;
  currentPortion: StatementFigureDto;
  longTermPortion: StatementFigureDto;
  total: StatementFigureDto;
  note: string;
}

export interface BalanceSheetDto {
  header: StatementHeaderDto;
  currentAssets: BalanceSheetSectionDto;
  nonCurrentAssets: BalanceSheetSectionDto;
  totalAssets: StatementFigureDto;
  currentLiabilities: BalanceSheetSectionDto;
  longTermLiabilities: BalanceSheetSectionDto;
  totalLiabilities: StatementFigureDto;
  loans: LoanClassificationDto;
  equity: BalanceSheetSectionDto;
  retainedEarningsBlock: StatementFigureDto;
  totalEquity: StatementFigureDto;
  totalLiabilitiesAndEquity: StatementFigureDto;
  /** INV-02, asserted in the footer (FR-150). */
  equation: StatementTieOutDto;
  /** INV-10. */
  cashTieOut: StatementTieOutDto;
}

export interface IncomeStatementLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  figure: StatementFigureDto;
  /** FR-11 — depth in the account hierarchy; 0 at the top. Indent by it. */
  depth: number;
  /**
   * FR-11 — own balance plus every descendant's, within this section.
   *
   * Beside `figure`, never instead of it: the section total is built from
   * `figure`, so a renderer that ignores this field gets exactly the
   * statement it got before rollup existed, and one that reads it cannot
   * produce a different total.
   */
  rolledUpFigure: StatementFigureDto;
}

export interface IncomeStatementSectionDto {
  title: string;
  lines: IncomeStatementLineDto[];
  total: StatementFigureDto;
}

/** AC-158's structure in full. Two sections are structurally empty in this
 * build and each says so on one line (`cogsNote`, `incomeTaxNote`) rather
 * than rendering an empty section or inventing a figure. */
/**
 * FR-155's "one-line explanation of what changed", as figures. Every amount
 * is a fixed-2dp string (Architecture §31) in its own family's natural
 * direction — revenue positive for revenue, expense positive for expense —
 * so a reader adds them without working out a sign.
 */
export interface BasisAdjustmentSummaryDto {
  revenueRemoved: string;
  revenueAddedBack: string;
  expenseRemoved: string;
  expenseAddedBack: string;
  /** Depreciation and amortization. The only PERMANENT part of the
   * difference between the two bases — everything else above is timing. */
  nonCashExpenseExcluded: string;
  /** Accruals removed from the cash view and not yet re-timed to the date
   * their cash leg lands. The cash view understates by this much, and says
   * so rather than absorbing it. */
  notYetReTimed: string;
  /** Money that moved against a recognition which posted no income or cost
   * account at all, so it could not be attributed to a line. */
  unattributed: string;
}

export interface CashBasisExplanationDto {
  adjustments: BasisAdjustmentSummaryDto;
  notes: string[];
}

export interface IncomeStatementDto {
  header: StatementHeaderDto;
  /**
   * Present only when `header.basis` is `CASH` — what the filter removed,
   * what it brought in, and what it cannot do.
   *
   * NULL on an accrual statement rather than a zeroed summary: zeroes would
   * read as "the filter ran and changed nothing", which is a claim. Null is
   * the truth — no filter was applied.
   */
  cashBasis: CashBasisExplanationDto | null;
  revenue: IncomeStatementSectionDto;
  salesReturns: StatementFigureDto;
  salesDiscounts: StatementFigureDto;
  netSales: StatementFigureDto;
  netSalesNote: string;
  costOfGoodsSold: IncomeStatementSectionDto;
  cogsNote: string;
  grossProfit: StatementFigureDto;
  /** Gross Profit ÷ NET Sales, as a percentage to two decimals (AC-172).
   * Null when net sales are zero — a margin on nothing is undefined. */
  grossProfitMarginPercent: string | null;
  operatingExpenses: IncomeStatementSectionDto;
  operatingIncome: StatementFigureDto;
  otherIncome: IncomeStatementSectionDto;
  otherExpenses: IncomeStatementSectionDto;
  incomeBeforeTax: StatementFigureDto;
  /** RS-12: its own line before net income, whether or not a tax module is
   * enabled. */
  incomeTaxExpense: StatementFigureDto;
  incomeTaxNote: string;
  netIncome: StatementFigureDto;
}

export interface OwnerRetainedEarningsLineDto {
  founderId: string;
  founderName: string;
  beginningBalance: StatementFigureDto;
  earningsAllocated: StatementFigureDto;
  distributions: StatementFigureDto;
  otherMovements: StatementFigureDto;
  endingBalance: StatementFigureDto;
}

/** AC-165 — this statement consumes net income from the Income Statement
 * and produces the equity figure the Balance Sheet needs. The framing is
 * the requirement, not decoration. */
export interface RetainedEarningsBridgeDto {
  fromStatement: 'INCOME_STATEMENT';
  fromPeriodStart: IsoDateString;
  fromPeriodEnd: IsoDateString;
  netIncomeConsumed: PresentedMoneyDto;
  toStatement: 'BALANCE_SHEET';
  toAsOf: IsoDateString;
  retainedEarningsProduced: PresentedMoneyDto;
  explanation: string;
}

export interface StatementOfRetainedEarningsDto {
  header: StatementHeaderDto;
  beginningRetainedEarnings: StatementFigureDto;
  netIncome: StatementFigureDto;
  distributions: StatementFigureDto;
  otherMovements: StatementFigureDto;
  endingRetainedEarnings: StatementFigureDto;
  /** F-10 with this period's own figures substituted in. */
  formula: string;
  rollForwardTiesOut: boolean;
  owners: OwnerRetainedEarningsLineDto[];
  bridge: RetainedEarningsBridgeDto;
  /** AC-166: distributions are not an expense, and retained earnings is not
   * cash. */
  notes: string[];
}

export interface StatementTieOutsDto {
  netIncome: StatementTieOutDto;
  equityMovement: StatementTieOutDto;
  cash: StatementTieOutDto;
  balanceSheet: StatementTieOutDto;
  allAgree: boolean;
}

export interface FinancialStatementsDto {
  incomeStatement: IncomeStatementDto;
  statementOfRetainedEarnings: StatementOfRetainedEarningsDto;
  balanceSheet: BalanceSheetDto;
  tieOuts: StatementTieOutsDto;
}

export interface FounderEquityStatementLineDto {
  date: IsoDateString;
  referenceNumber: string;
  entryType: JournalEntryType;
  amount: MoneyString;
  runningBalance: MoneyString;
}

export interface FounderEquityStatementDto {
  founderId: string;
  founderName: string;
  capitalEntries: FounderEquityStatementLineDto[];
  profitShareEntries: FounderEquityStatementLineDto[];
  closingCapital: MoneyString;
  closingProfitShare: MoneyString;
}

export interface ProfitAndLossLineDto {
  accountCode: string;
  accountName: string;
  amount: MoneyString;
}

/**
 * Computed directly from Revenue/Expense/Other account movements for the
 * period (Architecture §26, founder decisions 2026-07-27) — never from
 * Profit Share balances or the P&L clearing account, both deliberately
 * independent of the (currently unwired) Profit/Loss Allocation sweep.
 */
export interface ProfitAndLossDto {
  startDate: IsoDateString;
  endDate: IsoDateString;
  revenueLines: ProfitAndLossLineDto[];
  totalRevenue: MoneyString;
  expenseLines: ProfitAndLossLineDto[];
  totalExpense: MoneyString;
  operatingProfit: MoneyString;
  otherIncomeLines: ProfitAndLossLineDto[];
  totalOtherIncome: MoneyString;
  otherExpenseLines: ProfitAndLossLineDto[];
  totalOtherExpense: MoneyString;
  netProfit: MoneyString;
}

/** Tax/VAT Tracking (Architecture M14, founder decision 2026-08-10) — V1
 * minimal scope. `vatCollected` is `2300 VAT Payable`'s movement for the
 * chosen period; `vatPayableBalance` is that account's current
 * since-inception balance. Both figures come straight from the backend's
 * existing Balance Engine primitives — nothing here is computed by the
 * frontend. */
export interface VatSummaryDto {
  startDate: IsoDateString;
  endDate: IsoDateString;
  vatCollected: MoneyString;
  vatPayableBalance: MoneyString;
}

// ── FR-156: cash versus accrual, side by side ────────────────────────────

export interface BasisComparisonLineDto {
  label: string;
  accrual: string;
  cash: string;
  /** `accrual − cash`. Positive means the accrual basis reports more. */
  difference: string;
  /** What that difference IS, in one sentence and in the user's language.
   * Computed on the server (A6) — the browser renders it, and never derives
   * a figure or an explanation of its own. */
  explanation: string;
}

export interface BasisComparisonDto {
  /** Stamped ACCRUAL: it describes the BOOKS both columns are drawn from.
   * Each column states its own basis; the report as a whole is not on one. */
  header: StatementHeaderDto;
  periodStart: string;
  periodEnd: string;
  /** The full statement behind each column, so a client can drill into
   * either without asking again and without re-deriving anything. */
  accrualStatement: IncomeStatementDto;
  cashStatement: IncomeStatementDto;
  lines: BasisComparisonLineDto[];
  /** Accrual net income − cash net income. */
  netIncomeDifference: string;
  /** The named parts of that difference. They sum to it EXACTLY — the
   * identity the whole screen rests on. */
  reconciliation: BasisComparisonLineDto[];
  adjustments: BasisAdjustmentSummaryDto;
  notes: string[];
}
