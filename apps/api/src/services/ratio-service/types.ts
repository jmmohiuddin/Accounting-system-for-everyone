import type { Prisma } from '@prisma/client';

/**
 * Financial ratios (M17, FR-160…FR-166, AC-168…AC-180a, F-30…F-41).
 *
 * ── The shape of this module is the requirement, not a style choice ──────
 *
 * PRD §28 states the design constraint in one sentence: **a ratio is never
 * shipped as a bare number.** Every ratio renders with five things — the
 * value, the formula, the input figures with links to their source lines, a
 * one-sentence reading, and its limitation — and *"if any of those five is
 * unavailable, the ratio does not render — it says why instead."*
 *
 * That is why `Ratio` carries all five as REQUIRED fields and a `presented`
 * flag computed from them, rather than carrying a number and leaving a
 * renderer to decorate it. A ratio type that can hold a value without a
 * limitation is a type that permits the exact failure §28 exists to
 * prevent, and no amount of care in a React component substitutes for the
 * shape refusing it.
 */

export type RatioKey =
  | 'CURRENT_RATIO'
  | 'QUICK_RATIO'
  | 'RETURN_ON_ASSETS'
  | 'RETURN_ON_EQUITY'
  | 'GROSS_PROFIT_MARGIN'
  | 'DEBT_RATIO'
  | 'DEBT_TO_EQUITY'
  | 'INVENTORY_TURNOVER'
  | 'INVENTORY_PERIOD'
  | 'RECEIVABLES_TURNOVER'
  | 'AVERAGE_COLLECTION_PERIOD';

/** The four groupings Document 1 §CM-15 puts the eleven ratios into. */
export type RatioCategory = 'LIQUIDITY' | 'PROFITABILITY' | 'LEVERAGE' | 'ACTIVITY';

/**
 * What kind of quantity the value is, which decides both how many decimal
 * places it carries and what word follows it.
 *
 * A `TIMES` and a `RATIO` are arithmetically the same object and are kept
 * apart deliberately: "1.85" and "1.85 times" answer different questions,
 * and a reader who sees a turnover rendered as a bare ratio has been given
 * a number with its unit removed.
 */
export type RatioUnit = 'RATIO' | 'PERCENT' | 'TIMES' | 'DAYS';

/**
 * ── FR-164, and the distinction it is easiest to collapse ────────────────
 *
 * `ZERO_DENOMINATOR` and `NEGATIVE_DENOMINATOR` both mean *the answer
 * cannot be computed*, and both render as "not meaningful".
 *
 * `NO_INVENTORY_TRACKED` means something else entirely: *the question does
 * not apply to this business.* No inventory engine exists in this build and
 * no account carries the `INVENTORY` role, so an inventory turnover is not
 * an unanswerable division — there is no stock to turn over. Rendering that
 * as "not meaningful" would tell a service business that a figure about
 * their books failed, when in truth the figure is about a kind of business
 * they are not. The two sentences are deliberately different, and
 * `NOT_MEANINGFUL_LABEL` / `NO_INVENTORY_LABEL` are separate constants so
 * that a well-meaning tidy-up cannot merge them.
 *
 * The NEGATIVE case is the one a plain finite-check misses. Equity can
 * legitimately be negative — a business that has distributed or lost more
 * than the owners put in — and `netIncome ÷ negativeEquity` is a perfectly
 * finite number that points the wrong way: a loss over negative equity
 * comes out POSITIVE and reads as a healthy return. Nothing about the
 * arithmetic flags it. It has to be refused by the type of check below.
 */
export type RatioUnavailableCode =
  'ZERO_DENOMINATOR' | 'NEGATIVE_DENOMINATOR' | 'NO_INVENTORY_TRACKED';

export interface RatioUnavailable {
  code: RatioUnavailableCode;
  /** The short phrase that stands exactly where the number would have been.
   * Never a zero, never a dash, never blank (FR-164). */
  label: string;
  /** Why, in the reader's own terms. Composed on the server (A6) so the
   * client never has to decide what an unavailable ratio says. */
  sentence: string;
}

/** Which statement, and at which moment, an input figure was read from —
 * everything the click-through in FR-161 needs to land the reader on the
 * line the figure actually is. */
export type RatioInputSource = 'BALANCE_SHEET' | 'INCOME_STATEMENT' | 'DERIVED';

/** `CLOSING` is the Balance Sheet at the period end, `OPENING` the one at
 * the instant before the period starts, `PERIOD` the Income Statement over
 * the whole period. A derived input (an average) has no single moment. */
export type RatioInputMoment = 'CLOSING' | 'OPENING' | 'PERIOD' | 'NONE';

/**
 * FR-165 — the two endpoints behind an average, shown rather than folded
 * away. "Average total assets of 400,000" is not traceable; "270,000 at the
 * start, 530,000 at the end, averaged" is.
 */
export interface RatioAverageEndpoints {
  openingLabel: string;
  opening: Prisma.Decimal;
  closingLabel: string;
  closing: Prisma.Decimal;
}

export interface RatioInputFigure {
  label: string;
  amount: Prisma.Decimal;
  source: RatioInputSource;
  moment: RatioInputMoment;
  /** The line on that statement this figure IS, named as the statement
   * names it, so a reader arriving there can find it. */
  statementLine: string;
  /** Non-null only when this input is an average (FR-165). */
  endpoints: RatioAverageEndpoints | null;
}

export interface Ratio {
  key: RatioKey;
  /** The caption in Accounting Mode. */
  name: string;
  /** The caption in Simple mode (V-01). Same figure, different vocabulary —
   * the mode never reaches a number (D4/RS-08). */
  plainName: string;
  category: RatioCategory;
  unit: RatioUnit;
  /** Part 2 of the five. Always present, value or no value: the reader of
   * an unavailable ratio still needs to know what was being attempted. */
  formula: string;
  /** Part 3 of the five. Always non-empty for the same reason. */
  inputs: RatioInputFigure[];
  /** Part 1 of the five. Null exactly when `unavailable` is non-null. */
  value: Prisma.Decimal | null;
  /** Part 4 of the five. Null exactly when `value` is null — a reading of a
   * number that does not exist would be a sentence about nothing. */
  reading: string | null;
  /** Part 5 of the five. NEVER null. A ratio whose limitation could not be
   * stated is a ratio this product does not ship (§28). */
  limitation: string;
  unavailable: RatioUnavailable | null;
  /**
   * The §28 gate, decided here and not by a renderer: true only when all
   * five parts are present. A client renders the ratio when this is true
   * and renders `unavailable.sentence` when it is false.
   */
  presented: boolean;
}

/**
 * FR-166 / AC-175 — leverage is a relationship, not a ratio, and it is
 * presented as a genuine trade-off with BOTH sides stated.
 *
 * The two sides are separate fields rather than one paragraph precisely so
 * that neither can be dropped in a layout pass. "Less debt is better" is
 * the sentence this structure exists to make impossible to write.
 */
export interface LeverageTradeOff {
  heading: string;
  /** What borrowing does FOR the owners. */
  upside: string;
  /** What it does TO them, in the same breath. */
  downside: string;
  /** The trade-off worked through on this business's own figures, when
   * both sides of it can be computed. Null — not an invented example —
   * when they cannot. */
  worked: string | null;
}

export interface RatioReport {
  /** The Income Statement period every flow figure covers. */
  periodStart: Date;
  periodEnd: Date;
  /** The Balance Sheet date the closing position is read at (= periodEnd). */
  asOf: Date;
  /** The instant before `periodStart`: the opening endpoint of every
   * average (FR-165). */
  openingAsOf: Date;
  /** Always ACCRUAL. A ratio mixes a period's earnings with a position's
   * balances, and a cash-basis Balance Sheet is a thing this system refuses
   * to produce (TR-RPT-03) — so there is no cash-basis ratio to offer. */
  basis: 'ACCRUAL';
  basisNote: string;
  generatedAt: Date;
  ratios: Ratio[];
  leverage: LeverageTradeOff;
  /** Report-level caveats that apply to more than one ratio, so they are
   * not repeated eleven times. */
  notes: string[];
}

/**
 * Every figure the eleven ratios are built from, extracted from the
 * statements that OWN them.
 *
 * Nothing in this module re-derives any of these. Total assets is whatever
 * the Balance Sheet says total assets is; net income is whatever the Income
 * Statement says net income is. Two computations of total assets that could
 * disagree would break the ratios in the one way nobody notices — the
 * ratios would look fine and simply be wrong.
 */
export interface RatioInputs {
  // ── Balance Sheet at the period end ──────────────────────────────────
  currentAssets: Prisma.Decimal;
  currentLiabilities: Prisma.Decimal;
  totalAssets: Prisma.Decimal;
  totalLiabilities: Prisma.Decimal;
  totalEquity: Prisma.Decimal;
  /** Net of any account bound to it as a reduction, because that is the
   * figure the Balance Sheet itself carries on the line. */
  receivables: Prisma.Decimal;
  inventory: Prisma.Decimal;
  prepaidExpenses: Prisma.Decimal;

  // ── Balance Sheet at the instant before the period starts (FR-165) ───
  openingTotalAssets: Prisma.Decimal;
  openingTotalEquity: Prisma.Decimal;
  openingReceivables: Prisma.Decimal;
  openingInventory: Prisma.Decimal;

  // ── Income Statement for the period ──────────────────────────────────
  netSales: Prisma.Decimal;
  grossProfit: Prisma.Decimal;
  costOfGoodsSold: Prisma.Decimal;
  netIncome: Prisma.Decimal;

  /**
   * True when the chart of accounts binds the `INVENTORY` role at all —
   * NOT when the inventory balance happens to be non-zero.
   *
   * The distinction is the whole of FR-164's second case. A retailer whose
   * stock is genuinely zero on the reporting date has an inventory turnover
   * that cannot be computed ("not meaningful"). A service business has no
   * stock to have ("no inventory is tracked"). A balance test cannot tell
   * those apart; a role binding can.
   */
  inventoryTracked: boolean;
}

/** One period's worth of ratio values for the twelve-period trend (FR-163).
 * Values only — the prose does not change from period to period, and
 * shipping eleven readings twelve times over would be twelve times the
 * payload for one screen's worth of sparkline. */
export interface RatioTrendPoint {
  periodStart: Date;
  periodEnd: Date;
  label: string;
  values: RatioTrendValue[];
}

export interface RatioTrendValue {
  key: RatioKey;
  value: Prisma.Decimal | null;
  display: string | null;
  unavailableLabel: string | null;
}

export interface RatioTrendReport {
  generatedAt: Date;
  /** Oldest first, so a chart reads left to right without reversing. */
  points: RatioTrendPoint[];
}

export interface RatioPeriodInput {
  startDate: Date;
  endDate: Date;
}

export interface RatioService {
  getRatios(input: RatioPeriodInput): Promise<RatioReport>;
  getRatioTrend(input: RatioPeriodInput & { periods?: number }): Promise<RatioTrendReport>;
}
