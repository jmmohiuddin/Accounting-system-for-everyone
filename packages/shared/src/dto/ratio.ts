import type { IsoDateString, MoneyString } from '../common.js';

/**
 * Financial ratios (M17, FR-160…FR-166) on the wire.
 *
 * PRD §28: **a ratio is never shipped as a bare number.** Every ratio
 * carries the value, the formula, the input figures with their source, a
 * one-sentence reading and its limitation — and when any of those five is
 * missing, `presented` is false and the client renders
 * `unavailable.sentence` instead of a figure.
 *
 * Every string below is written by the server (A6). Nothing on this
 * contract requires a client to divide, round, decide what a number means,
 * or decide what to say when there is no number.
 */

export type RatioKeyDto =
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

export type RatioCategoryDto = 'LIQUIDITY' | 'PROFITABILITY' | 'LEVERAGE' | 'ACTIVITY';

export type RatioUnitDto = 'RATIO' | 'PERCENT' | 'TIMES' | 'DAYS';

/**
 * `ZERO_DENOMINATOR` and `NEGATIVE_DENOMINATOR` both carry the label
 * "not meaningful" — the answer cannot be worked out.
 * `NO_INVENTORY_TRACKED` carries "no inventory is tracked" — the question
 * does not apply to this business. They are deliberately different
 * sentences, and merging them would tell every service business that a
 * figure about their books had failed.
 */
export type RatioUnavailableCodeDto =
  'ZERO_DENOMINATOR' | 'NEGATIVE_DENOMINATOR' | 'NO_INVENTORY_TRACKED';

export interface RatioUnavailableDto {
  code: RatioUnavailableCodeDto;
  /** Stands exactly where the number would have been. Never "0", never
   * "∞", never blank (FR-164). */
  label: string;
  sentence: string;
}

export type RatioInputSourceDto = 'BALANCE_SHEET' | 'INCOME_STATEMENT' | 'DERIVED';

export type RatioInputMomentDto = 'CLOSING' | 'OPENING' | 'PERIOD' | 'NONE';

/** FR-165 — the two endpoints behind an average, shown rather than folded
 * away. */
export interface RatioAverageEndpointsDto {
  openingLabel: string;
  opening: MoneyString;
  openingDisplay: string;
  closingLabel: string;
  closing: MoneyString;
  closingDisplay: string;
}

export interface RatioInputFigureDto {
  label: string;
  value: MoneyString;
  display: string;
  source: RatioInputSourceDto;
  moment: RatioInputMomentDto;
  /** The line on that statement this figure is, so the click-through in
   * FR-161 lands somewhere a reader can find it. */
  statementLine: string;
  endpoints: RatioAverageEndpointsDto | null;
}

export interface RatioDto {
  key: RatioKeyDto;
  /** Accounting Mode caption. */
  name: string;
  /** Simple mode caption (V-01). Same figure either way — the mode never
   * reaches a number. */
  plainName: string;
  category: RatioCategoryDto;
  unit: RatioUnitDto;
  formula: string;
  inputs: RatioInputFigureDto[];
  /** Machine-readable, unrounded no further than the server rounded it.
   * Null exactly when `unavailable` is non-null. */
  value: string | null;
  /** What the reader sees — "1.85", "12.4%", "3.20 times", "45.2 days".
   * Built by the server so two screens cannot format one ratio two ways. */
  display: string | null;
  reading: string | null;
  /** Never null. A ratio whose limitation could not be stated is a ratio
   * this product does not ship. */
  limitation: string;
  unavailable: RatioUnavailableDto | null;
  /** True only when all five parts of §28 are present. */
  presented: boolean;
}

/** FR-166 / AC-175 — both sides of the trade-off, as separate fields so
 * neither can be dropped in a layout pass. */
export interface LeverageTradeOffDto {
  heading: string;
  upside: string;
  downside: string;
  /** The trade-off on this business's own figures, or null rather than an
   * invented illustration. */
  worked: string | null;
}

export interface RatioReportDto {
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  asOf: IsoDateString;
  openingAsOf: IsoDateString;
  basis: 'ACCRUAL';
  basisNote: string;
  generatedAt: IsoDateString;
  ratios: RatioDto[];
  leverage: LeverageTradeOffDto;
  notes: string[];
}

// ── FR-163: the twelve-period trend ──────────────────────────────────────

export interface RatioTrendValueDto {
  key: RatioKeyDto;
  value: string | null;
  display: string | null;
  /** "not meaningful" or "no inventory is tracked" — a point with no value
   * still says which of the two it is, so a gap in a line is never a
   * mystery. */
  unavailableLabel: string | null;
}

export interface RatioTrendPointDto {
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  label: string;
  values: RatioTrendValueDto[];
}

export interface RatioTrendReportDto {
  generatedAt: IsoDateString;
  /** Oldest first, so a chart reads left to right. */
  points: RatioTrendPointDto[];
}
