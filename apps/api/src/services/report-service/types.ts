import type { AccountType, JournalEntryType, Prisma } from '@prisma/client';
import type { CashFlowStatementReport } from './cash-flow/types.js';

// ─────────────────────────────────────────────────────────────────────────
// Shared statement scaffolding (M16 / FR-150…FR-158)
//
// The four primary statements share three things, and each of them is a
// stated requirement rather than a convenience, so they are modelled once
// here instead of being re-invented per statement:
//
//   1. A HEADER stating the basis, the date or period, and the moment the
//      statement was generated (§16.6, INV-18, TR-RPT-03). A statement that
//      does not say what it is measuring or when is not auditable.
//   2. A FIGURE that carries its own comparative and variance (FR-150's
//      comparative column, FR-152's comparative periods). Modelled at the
//      figure level, not the report level, so a subtotal can never quietly
//      lose its comparative while its lines keep theirs.
//   3. A TIE-OUT — a two-sided assertion with an explicit verdict. The
//      product requirement is that the statement ASSERTS the equality
//      rather than laying the numbers out and leaving the reader to add
//      them up (§16.6, FR-150, INV-02, INV-10).
// ─────────────────────────────────────────────────────────────────────────

/**
 * TR-RPT-03 / INV-18: every report states its basis. Only `ACCRUAL` is
 * produced today — the cash-basis filter is Phase 5.8 and does not exist
 * yet. The union carries `CASH` so the field is honest about what it will
 * one day distinguish, but nothing in this build ever emits it: a report
 * must never claim a basis it did not actually apply.
 */
export type ReportBasis = 'ACCRUAL' | 'CASH';

export type StatementKind =
  | 'TRIAL_BALANCE'
  | 'BALANCE_SHEET'
  | 'INCOME_STATEMENT'
  | 'STATEMENT_OF_RETAINED_EARNINGS'
  /** FR-154. Its own kind rather than a variant of anything else: it is the
   * only statement whose subject is the movement of cash, and the only one
   * that ships two presentations of the same period. */
  | 'CASH_FLOW_STATEMENT';

export interface StatementHeader {
  statement: StatementKind;
  title: string;
  basis: ReportBasis;
  /** Plain-language explanation of what that basis includes and excludes. */
  basisNote: string;
  /** Set on the point-in-time statements (Balance Sheet, Trial Balance);
   * null on the period statements, which use `periodStart`/`periodEnd`. */
  asOf: Date | null;
  comparativeAsOf: Date | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  comparativePeriodStart: Date | null;
  comparativePeriodEnd: Date | null;
  /** When this particular rendering was produced. Reports are pure
   * functions of the ledger (A2), so two renderings of the same date
   * differ only by what was posted in between — which is exactly why the
   * reader needs this timestamp. */
  generatedAt: Date;
}

/**
 * One figure on a statement, with its comparative and the variance between
 * them. `comparativeAmount` and `variance` are null — not zero — when no
 * comparative was requested: zero would read as "unchanged", which is a
 * different and much stronger claim than "not asked for".
 */
export interface StatementFigure {
  amount: Prisma.Decimal;
  comparativeAmount: Prisma.Decimal | null;
  /** `amount − comparativeAmount`. */
  variance: Prisma.Decimal | null;
}

/**
 * A two-sided equality the statement asserts about itself. `verdict` is the
 * sentence the report prints — the requirement in §16.6 is that the
 * statement states the outcome in words, not that it merely exposes two
 * numbers that happen to match.
 */
export interface StatementTieOut {
  label: string;
  left: Prisma.Decimal;
  leftLabel: string;
  right: Prisma.Decimal;
  rightLabel: string;
  /** `left − right`. Zero when the tie-out holds. */
  difference: Prisma.Decimal;
  agrees: boolean;
  verdict: string;
}

// ─────────────────────────────────────────────────────────────────────────
// Trial Balance (FR-60…FR-64, AC-075…AC-079)
// ─────────────────────────────────────────────────────────────────────────

/**
 * FR-61 / AC-079. `UNADJUSTED` excludes every entry flagged
 * `isAdjusting` — accruals, prepaid releases, deferred-revenue
 * recognition, depreciation. `ADJUSTED` is the whole ledger and is the
 * default, because it is what the three primary statements are built from:
 * a trial balance that silently disagreed with the Balance Sheet beside it
 * would be worse than no toggle at all.
 */
export type TrialBalanceScope = 'ADJUSTED' | 'UNADJUSTED';

export interface TrialBalanceOptions {
  /** Omitted means "as of now" — the pre-existing behaviour (AUD-28 asked
   * for the dated variant; nothing required the undated one to change). */
  asOf?: Date;
  scope?: TrialBalanceScope;
  /** FR-155. Defaults to ACCRUAL. `CASH` is REFUSED here, by name and with
   * the reason — see `refuseCashBasis`. */
  basis?: ReportBasis;
}

export interface TrialBalanceLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  type: AccountType;
  /** Exactly one of these is non-zero, per the account's normal balance
   * side — never both, matching standard trial-balance presentation. */
  debitBalance: Prisma.Decimal;
  creditBalance: Prisma.Decimal;
  /** FR-62: the account is sitting on the opposite side from the one its
   * type normally occupies. Deliberately false for a contra account, which
   * carries the opposite side BY DESIGN (AC-030) — flagging Accumulated
   * Depreciation as abnormal on every report would train the reader to
   * ignore the flag, which is the only thing that makes it useful. */
  isAbnormal: boolean;
  /** FR-62: what an abnormal balance in THIS account type usually means,
   * in plain language. Null when the balance is normal. */
  abnormalExplanation: string | null;
}

/**
 * FR-63 / AC-078 — the honesty section, and a required feature rather than
 * a nicety. A trial balance proves exactly one thing, and three of the most
 * common bookkeeping mistakes leave it perfectly balanced. The report says
 * so itself rather than letting a balanced verdict be read as "the books
 * are correct".
 */
export interface TrialBalanceLimitation {
  mistake: string;
  whyItStillBalances: string;
}

export interface TrialBalanceLimitations {
  summary: string;
  cannotCatch: TrialBalanceLimitation[];
  whatCatchesThem: string;
}

export interface TrialBalanceReport {
  header: StatementHeader;
  asOf: Date;
  scope: TrialBalanceScope;
  lines: TrialBalanceLine[];
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  balanced: boolean;
  /** FR-60: the explicit balanced/not-balanced verdict, in words. */
  verdict: string;
  limitations: TrialBalanceLimitations;
}

export interface FounderEquityStatementLine {
  date: Date;
  referenceNumber: string;
  entryType: JournalEntryType;
  /** Signed — this line's own contribution to the running balance. */
  amount: Prisma.Decimal;
  runningBalance: Prisma.Decimal;
}

export interface FounderEquityStatement {
  founderId: string;
  founderName: string;
  capitalEntries: FounderEquityStatementLine[];
  profitShareEntries: FounderEquityStatementLine[];
  closingCapital: Prisma.Decimal;
  closingProfitShare: Prisma.Decimal;
}

export interface ProfitAndLossLine {
  accountCode: string;
  accountName: string;
  /** Signed, in the account's own normal-balance direction for this
   * period — positive in the ordinary case, negative only if the account
   * sat in an abnormal position for this specific period (e.g. a
   * reversal outweighing new activity). Never pre-absoluted, so a
   * negative line is an honest number, not a hidden one. */
  amount: Prisma.Decimal;
}

/**
 * Architecture §26 / founder decisions (2026-07-27):
 * - Computed directly from REVENUE/EXPENSE account movements for the
 *   period — never from Profit Share balances, `3900 P&L Summary
 *   (Clearing)`, or the (currently unwired) Profit/Loss Allocation
 *   sweep. `3900` is unconditionally excluded from every section.
 * - Non-operating accounts (e.g. `7100 Gain on Asset Disposal`, `7300
 *   Interest Income`, `6250 Interest Expense`) are their own two sections
 *   below Operating Profit, never folded into Revenue/Expense. The
 *   discriminator is `incomeStatementClass = NON_OPERATING`, the same
 *   column `buildIncomeStatement` reads — not the account type, and not a
 *   hardcoded list, so a new non-operating account is classified correctly
 *   with zero code changes.
 *
 *   It was the account TYPE, back when a sixth type `OTHER` existed. That
 *   type was retired (TRD §4.3) because it also decided whether the period
 *   close swept the account, and the close and this report answered that
 *   question differently — a gain reported here as profit that retained
 *   earnings never received. Placement and closure are separate questions
 *   and are now read from separate columns.
 */
export interface ProfitAndLossReport {
  startDate: Date;
  endDate: Date;
  revenueLines: ProfitAndLossLine[];
  totalRevenue: Prisma.Decimal;
  expenseLines: ProfitAndLossLine[];
  totalExpense: Prisma.Decimal;
  operatingProfit: Prisma.Decimal;
  otherIncomeLines: ProfitAndLossLine[];
  totalOtherIncome: Prisma.Decimal;
  otherExpenseLines: ProfitAndLossLine[];
  totalOtherExpense: Prisma.Decimal;
  /** Operating Profit + Other Income − Other Expense. */
  netProfit: Prisma.Decimal;
}

/**
 * Tax/VAT Tracking (Architecture M14, founder decision 2026-08-10): V1
 * minimal scope is this one read-only report — no tax-provision tracker,
 * no VAT remittance workflow, no multi-rate engine. `vatCollected` is the
 * `2300 VAT Payable` account's period movement (same
 * `getAccountMovementForPeriod` primitive the P&L Report already uses);
 * `vatPayableBalance` is that account's current since-inception balance
 * (same `getAccountBalance` primitive the Trial Balance already uses).
 * Both are the account's own normal (credit) direction — positive is the
 * ordinary case.
 */
export interface VatSummaryReport {
  startDate: Date;
  endDate: Date;
  vatCollected: Prisma.Decimal;
  vatPayableBalance: Prisma.Decimal;
}

// ─────────────────────────────────────────────────────────────────────────
// Balance Sheet (FR-150, FR-151, AC-148…AC-156, INV-02, INV-10)
// ─────────────────────────────────────────────────────────────────────────

/**
 * Why a line ended up in the section it is in. Placement is the single
 * most misreadable thing about a Balance Sheet — a liability in the wrong
 * section changes the current ratio without changing any total — so every
 * line says how it got there rather than leaving it to be inferred.
 */
export type BalanceSheetPlacement =
  /** The account's own `liquidityClass` said so (FR-14, AC-150…AC-153). */
  | 'CLASSIFIED'
  /** The account carries no `liquidityClass`; AC-151/AC-153's "everything
   * else, by default" put it in the non-current section. */
  | 'DEFAULTED'
  /** Placed by the loan register's current-vs-long-term split (FR-151). */
  | 'LOAN_SPLIT'
  /** Not an account at all — a figure derived from other accounts, such as
   * earnings that have not yet been closed into equity. */
  | 'DERIVED';

export interface BalanceSheetContraLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  /** Expressed in the COMPANION account's direction, so it is ordinarily
   * negative — an accumulated-depreciation line reduces the asset it hangs
   * off. Netting is therefore a plain addition, with no sign flip to get
   * wrong (AC-030). */
  figure: StatementFigure;
}

export interface BalanceSheetLine {
  /** Null on a derived line (see `BalanceSheetPlacement.DERIVED`). */
  accountId: string | null;
  accountCode: string | null;
  accountName: string;
  /** Net of every contra account bound to this one. This is the figure the
   * section total is built from. */
  figure: StatementFigure;
  /** Before contra netting. Equal to `figure` when there are no contras —
   * shown so the reader can see what was netted rather than only its
   * result. */
  grossFigure: StatementFigure;
  contraLines: BalanceSheetContraLine[];
  placement: BalanceSheetPlacement;
  /**
   * FR-11 — where this line sits in the account hierarchy. 0 at the top.
   * A renderer indents by it; no figure depends on it.
   */
  depth: number;
  /**
   * FR-11 — own balance plus every descendant's, within this section.
   *
   * Deliberately BESIDE `figure` rather than replacing it. The section
   * total is built from `figure`, so every account contributes exactly
   * once and the rollup cannot double-count a child. Equal to `figure` on
   * a line with no children, which is most of them.
   */
  rolledUpFigure: StatementFigure;
}

export interface BalanceSheetSection {
  title: string;
  lines: BalanceSheetLine[];
  total: StatementFigure;
}

/**
 * FR-151 / AC-154. A term loan's next twelve months of principal is a
 * CURRENT liability and the remainder is long-term. That split is the loan
 * register's job, not this report's — see `LoanSplitProvider`.
 *
 * `available: false` means the register could not answer, and the whole
 * `NOTES_PAYABLE` balance has been presented as long-term. It is stated as
 * a flag AND in `note` precisely because the failure is invisible in the
 * numbers themselves: an unsplit loan understates current liabilities and
 * overstates the current ratio, and looks exactly like a loan with nothing
 * due in the next twelve months. Reporting a zero current portion without
 * saying why is the misstatement FR-151 exists to prevent.
 *
 * A zero loan balance reports `available: true` with a "nothing to split"
 * note: the register is never asked, because a split of nothing is known
 * without asking. `note` always says which of the three situations this is,
 * so the flag is never read on its own.
 *
 * `currentPortion + longTermPortion` always equals `total`, in every one of
 * those three cases — see `classifyLoans` for why the total comes from the
 * ledger and only the split comes from the register.
 */
export interface LoanClassification {
  available: boolean;
  currentPortion: StatementFigure;
  longTermPortion: StatementFigure;
  total: StatementFigure;
  note: string;
}

export interface BalanceSheetReport {
  header: StatementHeader;

  currentAssets: BalanceSheetSection;
  nonCurrentAssets: BalanceSheetSection;
  totalAssets: StatementFigure;

  currentLiabilities: BalanceSheetSection;
  longTermLiabilities: BalanceSheetSection;
  totalLiabilities: StatementFigure;

  /** The FR-151 split, called out on its own as well as being reflected in
   * the two liability sections above. */
  loans: LoanClassification;

  equity: BalanceSheetSection;
  /** The undistributed-earnings slice of equity: the Retained Earnings
   * account, every owner's Profit Share account, and any earnings not yet
   * closed out of the temporary accounts. This is the figure the Statement
   * of Retained Earnings produces, and the one the cross-statement tie-out
   * compares against (AC-165). */
  retainedEarningsBlock: StatementFigure;
  totalEquity: StatementFigure;
  totalLiabilitiesAndEquity: StatementFigure;

  /** INV-02, asserted in the footer rather than left to the reader
   * (FR-150, §16.6). */
  equation: StatementTieOut;
  /** INV-10: cash on the Balance Sheet equals the sum of money-location
   * balances. */
  cashTieOut: StatementTieOut;
}

// ─────────────────────────────────────────────────────────────────────────
// Income Statement (FR-152, AC-157…AC-163, AC-172, RS-12)
// ─────────────────────────────────────────────────────────────────────────

export interface IncomeStatementLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  figure: StatementFigure;
  /**
   * FR-11 — where this line sits in the account hierarchy. 0 at the top.
   * A renderer indents by it; no figure depends on it.
   */
  depth: number;
  /**
   * FR-11 — own balance plus every descendant's, within this section.
   *
   * Deliberately BESIDE `figure` rather than replacing it. The section
   * total is built from `figure`, so every account contributes exactly
   * once and the rollup cannot double-count a child. Equal to `figure` on
   * a line with no children, which is most of them.
   */
  rolledUpFigure: StatementFigure;
}

export interface IncomeStatementSection {
  title: string;
  lines: IncomeStatementLine[];
  total: StatementFigure;
}

/**
 * AC-158's structure, in order: Revenue → COGS → Gross Profit → Operating
 * Expenses → Operating Income → Other Income → Other Expenses → Income Tax
 * Expense → Net Income.
 *
 * Two of those sections are structurally empty in this build, and each is
 * handled by SAYING SO on one line rather than by rendering an empty
 * section or, worse, inventing a figure:
 *
 *   - COGS (`cogsNote`). No inventory engine exists, so nothing can post to
 *     a cost-of-sales account and the total is zero. For a service business
 *     that is not a gap at all — there is no cost of goods, and gross
 *     profit simply equals net sales (FR-152).
 *   - Income tax expense (`incomeTaxNote`). RS-12: the line exists whether
 *     or not a tax module is enabled. The core provides the line; only a
 *     tax module ever computes the amount.
 */
export interface IncomeStatementReport {
  header: StatementHeader;

  /**
   * Present only on a cash-basis statement — what the filter removed, what
   * it brought in, and what it cannot do (FR-155, TR-RPT-03).
   *
   * NULL on an accrual statement, deliberately, rather than a zeroed
   * summary: zeroes would read as "the basis filter ran and changed
   * nothing", which is a claim, where null is the truth — no filter was
   * applied at all.
   */
  cashBasis: CashBasisExplanation | null;

  /** Gross sales — every operating revenue account except the
   * contra-revenue ones deducted below. */
  revenue: IncomeStatementSection;
  /** Deductions, stated positive in the ordinary case: a sales return
   * debits a credit-normal revenue account, and this reports the magnitude
   * of that deduction rather than its raw signed balance. */
  salesReturns: StatementFigure;
  salesDiscounts: StatementFigure;
  /** Gross sales − returns − discounts. Every margin below is computed on
   * THIS figure, never on gross sales (AC-172). */
  netSales: StatementFigure;
  netSalesNote: string;

  costOfGoodsSold: IncomeStatementSection;
  cogsNote: string;
  /** Net sales − cost of goods sold. */
  grossProfit: StatementFigure;
  /** Gross Profit ÷ Net Sales, as a percentage (F-34, AC-172). Null when
   * net sales are zero — a margin on nothing is undefined, not zero. */
  grossProfitMargin: Prisma.Decimal | null;

  operatingExpenses: IncomeStatementSection;
  /** Gross profit − operating expenses (AC-160). */
  operatingIncome: StatementFigure;

  otherIncome: IncomeStatementSection;
  otherExpenses: IncomeStatementSection;
  /** Operating income + other income − other expenses. */
  incomeBeforeTax: StatementFigure;

  incomeTaxExpense: StatementFigure;
  incomeTaxNote: string;

  /** Income before tax − income tax expense (AC-162). */
  netIncome: StatementFigure;
}

// ─────────────────────────────────────────────────────────────────────────
// Statement of Retained Earnings (FR-153, AC-164…AC-166, F-10)
// ─────────────────────────────────────────────────────────────────────────

export interface OwnerRetainedEarningsLine {
  founderId: string;
  founderName: string;
  beginningBalance: StatementFigure;
  /** Earnings credited to this owner during the period — an allocation, or
   * the closing entry that moves Income Summary into their share. */
  earningsAllocated: StatementFigure;
  /** Withdrawn during the period. A distribution of profit, never an
   * expense (AC-166). */
  distributions: StatementFigure;
  /** Anything else that moved this account, signed. Zero in the ordinary
   * case; non-zero makes the roll-forward's residual visible instead of
   * burying it in one of the named lines. */
  otherMovements: StatementFigure;
  endingBalance: StatementFigure;
}

/**
 * AC-165 — the framing IS the requirement. This statement consumes net
 * income from the Income Statement and produces the retained-earnings
 * figure the Balance Sheet needs; presenting it as a standalone table of
 * four numbers would satisfy the arithmetic and miss the point.
 */
export interface RetainedEarningsBridge {
  fromStatement: 'INCOME_STATEMENT';
  fromPeriodStart: Date;
  fromPeriodEnd: Date;
  netIncomeConsumed: Prisma.Decimal;
  toStatement: 'BALANCE_SHEET';
  toAsOf: Date;
  retainedEarningsProduced: Prisma.Decimal;
  explanation: string;
}

export interface StatementOfRetainedEarningsReport {
  header: StatementHeader;

  beginningRetainedEarnings: StatementFigure;
  /** Taken from the Income Statement for the same period — the identical
   * computation, not a second one that could drift (§16.6). */
  netIncome: StatementFigure;
  distributions: StatementFigure;
  otherMovements: StatementFigure;
  endingRetainedEarnings: StatementFigure;

  /** F-10, written out with this period's own figures substituted in. */
  formula: string;
  /** True when `otherMovements` is zero, i.e. the pure F-10 roll-forward
   * explains the whole movement with nothing left over. */
  rollForwardTiesOut: boolean;

  /** FR-153: per owner where there are several. */
  owners: OwnerRetainedEarningsLine[];

  bridge: RetainedEarningsBridge;
  /** AC-166's two explanations — distributions are not an expense, and
   * retained earnings is not cash. Both belong on this statement
   * specifically, because this is where both are most often misread. */
  notes: string[];
}

// ─────────────────────────────────────────────────────────────────────────
// The three statements together, with their cross-statement tie-outs
// (FR-158, §16.6, INV-02, INV-10)
// ─────────────────────────────────────────────────────────────────────────

export interface StatementTieOuts {
  /** Net income on the Income Statement equals the net income the
   * Statement of Retained Earnings consumed. */
  netIncome: StatementTieOut;
  /** Ending retained earnings on the Statement of Retained Earnings equals
   * the undistributed-earnings block of Balance Sheet equity (AC-165). */
  equityMovement: StatementTieOut;
  /** INV-10. */
  cash: StatementTieOut;
  /** INV-02. */
  balanceSheet: StatementTieOut;
  allAgree: boolean;
}

export interface FinancialStatementsReport {
  incomeStatement: IncomeStatementReport;
  statementOfRetainedEarnings: StatementOfRetainedEarningsReport;
  balanceSheet: BalanceSheetReport;
  tieOuts: StatementTieOuts;
}

// ─────────────────────────────────────────────────────────────────────────
// Inputs
// ─────────────────────────────────────────────────────────────────────────

export interface BalanceSheetInput {
  asOf: Date;
  /** FR-150's comparative column. Any prior (or later) date. */
  comparativeAsOf?: Date;
  /** FR-155. Defaults to ACCRUAL. `CASH` is REFUSED — what a business owns
   * and owes on a given day is the same fact on either basis, and a Balance
   * Sheet with the money owed to it removed is a different report nobody has
   * specified. See `refuseCashBasis`. */
  basis?: ReportBasis;
}

export interface PeriodStatementInput {
  startDate: Date;
  endDate: Date;
  /** FR-152's comparative periods. Both ends are required together — half
   * a period is not a period. */
  comparativeStartDate?: Date;
  comparativeEndDate?: Date;
  /** FR-155. Defaults to ACCRUAL — the basis the books are kept on, and the
   * answer every existing caller already meant, so nothing had to change to
   * keep working. */
  basis?: ReportBasis;
}

/**
 * FR-155's "one-line explanation of what changed", as figures rather than
 * prose — the raw material both the cash-basis Income Statement and the
 * FR-156 comparison are built from.
 *
 * Every amount is stated in its own family's natural direction (revenue
 * positive for revenue, expense positive for expense), so a reader adding
 * them up gets the difference between the two bases without having to work
 * out a sign.
 */
export interface BasisAdjustmentSummary {
  revenueRemoved: Prisma.Decimal;
  revenueAddedBack: Prisma.Decimal;
  expenseRemoved: Prisma.Decimal;
  expenseAddedBack: Prisma.Decimal;
  /** Depreciation and amortization. Removed and never coming back — the
   * only permanent component of the difference, which is why it is reported
   * apart from the timing ones. */
  nonCashExpenseExcluded: Prisma.Decimal;
  /** Accruals this build removes but does not yet re-time to the date their
   * cash leg lands. Cash basis understates by exactly this much, and the
   * statement says so rather than absorbing it. */
  notYetReTimed: Prisma.Decimal;
  /** Cash that moved against a recognition which posted no revenue or
   * expense account at all, so it could not be attributed to a line. */
  unattributed: Prisma.Decimal;
}

/**
 * What a cash-basis Income Statement carries in addition to the accrual
 * one's fields. Present only when `header.basis` is `CASH`; null otherwise,
 * never an empty object — a report that has not been re-timed must not carry
 * a set of zeroes that read as "nothing changed".
 */
export interface CashBasisExplanation {
  adjustments: BasisAdjustmentSummary;
  /** Why there is no gross profit line, why depreciation is gone, and why
   * owner movements are absent on both bases (TR-RPT-03's category table). */
  notes: readonly string[];
}

export interface FinancialStatementsInput extends PeriodStatementInput {
  /** Defaults to `endDate` — the Balance Sheet date the period's Income
   * Statement and Statement of Retained Earnings lead up to. */
  balanceSheetAsOf?: Date;
  comparativeBalanceSheetAsOf?: Date;
}

// ── FR-156: the same period, both ways, with the differences itemized ────

/**
 * The comparison view. FR-156 calls it "the screen that teaches the
 * concept", and the shape follows from that: it is not two reports side by
 * side with the reader left to subtract, it is the two figures AND the
 * difference AND the reason, computed here (A6 — the client computes
 * nothing).
 */
export interface BasisComparisonLine {
  label: string;
  accrual: Prisma.Decimal;
  cash: Prisma.Decimal;
  /** `accrual − cash`. Positive means the accrual basis reports more. */
  difference: Prisma.Decimal;
  /** One sentence saying what that difference IS, in the user's language.
   * A comparison that shows two numbers and their gap without naming the
   * cause teaches nothing, which is the one thing FR-156 asks it to do. */
  explanation: string;
}

export interface BasisComparisonReport {
  /** Stamped ACCRUAL — the header describes the books this comparison is
   * drawn from, and both columns come from them. Each COLUMN states its own
   * basis; the report as a whole is not on one. */
  header: StatementHeader;
  periodStart: Date;
  periodEnd: Date;
  /** The full statement behind each column, so a client can drill into
   * either without asking again and without re-deriving anything. */
  accrualStatement: IncomeStatementReport;
  cashStatement: IncomeStatementReport;
  lines: BasisComparisonLine[];
  /** Accrual net income − cash net income, and the itemized reasons it is
   * that number. The reasons sum to the difference exactly; a test asserts
   * it, because a comparison whose parts do not add to its whole is the one
   * failure mode that would make this screen teach the wrong thing. */
  netIncomeDifference: Prisma.Decimal;
  reconciliation: BasisComparisonLine[];
  adjustments: BasisAdjustmentSummary;
  notes: readonly string[];
}

/**
 * FR-151's dependency, expressed as the narrowest interface this report
 * can be built against.
 *
 * The loan register (`loan-service`) answers the split PER LOAN, as
 * `getCurrentLongTermSplit(loanId, asOfDate)`. A Balance Sheet needs the
 * total across every outstanding loan, so the adapter that wires the two
 * together sums the register's per-loan answers and implements this. The
 * report depends on this interface and nothing else, so it compiles and
 * runs whether or not the register exists yet.
 *
 * Returning `null` means "the register cannot answer as of this date" and
 * is deliberately distinct from returning a zero current portion, which
 * would be indistinguishable from a loan with nothing due within twelve
 * months. See `LoanClassification` for what the report then does and says.
 */
export interface LoanCurrentLongTermSplit {
  currentPortion: Prisma.Decimal;
  longTermPortion: Prisma.Decimal;
}

export interface LoanSplitProvider {
  getLoanSplit(asOf: Date): Promise<LoanCurrentLongTermSplit | null>;
}

/**
 * Built entirely on Balance Engine's live totals plus Journal Query
 * Service's line-level history — never a second, independently-maintained
 * report figure (Architecture §31: reports are always live derivations,
 * never their own source of truth).
 *
 * Scope note: `getFounderEquityStatement` covers full since-inception
 * history (no partial-period opening/closing) — an honest, real reduction
 * in scope, not a silent approximation. `getProfitAndLoss` is the Phase 1A
 * two-section P&L and is kept as-is; `getIncomeStatement` is the AC-158
 * rebuild that supersedes it for statement purposes.
 */
export interface ReportService {
  getTrialBalance(options?: TrialBalanceOptions): Promise<TrialBalanceReport>;
  getFounderEquityStatement(founderId: string): Promise<FounderEquityStatement>;
  getProfitAndLoss(startDate: Date, endDate: Date): Promise<ProfitAndLossReport>;
  getVatSummary(startDate: Date, endDate: Date): Promise<VatSummaryReport>;

  getBalanceSheet(input: BalanceSheetInput): Promise<BalanceSheetReport>;
  getIncomeStatement(input: PeriodStatementInput): Promise<IncomeStatementReport>;
  /** FR-154. Both presentations come back together, always: the requirement
   * is that they are generated from the same classified data and agree, and
   * an endpoint that produced one at a time could not assert that. */
  getCashFlowStatement(input: PeriodStatementInput): Promise<CashFlowStatementReport>;
  /** FR-156. The same period on both bases with the differences itemized —
   * a distinct report, not a variant of the Income Statement, because what
   * it produces is the RECONCILIATION between the two. */
  getBasisComparison(input: PeriodStatementInput): Promise<BasisComparisonReport>;
  getStatementOfRetainedEarnings(
    input: PeriodStatementInput,
  ): Promise<StatementOfRetainedEarningsReport>;
  /** All three at once, with the cross-statement tie-outs FR-158 and §16.6
   * require. Building them together is what makes the tie-outs meaningful:
   * three separately-fetched statements could each be internally consistent
   * and still disagree with one another. */
  getFinancialStatements(input: FinancialStatementsInput): Promise<FinancialStatementsReport>;
}
