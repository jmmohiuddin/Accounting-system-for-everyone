import { Prisma } from '@prisma/client';
import {
  BASIS_NOTE,
  LEVERAGE_DOWNSIDE,
  LEVERAGE_HEADING,
  LEVERAGE_UPSIDE,
  NOT_MEANINGFUL_LABEL,
  NO_INVENTORY_LABEL,
  RATIO_COPY,
  REPORT_NOTES,
  dependsOnSentence,
  leverageWorked,
  negativeDenominatorSentence,
  noInventorySentence,
  readingFor,
  zeroDenominatorSentence,
} from './ratio-copy.js';
import type {
  Ratio,
  RatioAverageEndpoints,
  RatioInputFigure,
  RatioInputs,
  RatioKey,
  RatioPeriodInput,
  RatioReport,
  RatioUnavailable,
  RatioUnit,
} from './types.js';

/**
 * The eleven ratios (FR-160), computed. Pure: it takes figures and returns
 * figures, so the arithmetic that decides whether a number is meaningful
 * can be reasoned about, and tested, with no database and no statements.
 *
 * ── Rule A6, in the place it matters most ────────────────────────────────
 *
 * Every division on this screen happens HERE, in `Prisma.Decimal`, on the
 * server. This is the likeliest place in the whole product for a
 * `Number(a) / Number(b)` to appear in a component and put the literal
 * string "Infinity" in front of a founder, and the defence is not vigilance
 * — it is that the client is never given two numbers to divide. It is given
 * a value or a reason, already decided.
 */

/** F-39 / F-41. The standard formulas use a year; see REPORT_NOTES for what
 * that means on a shorter period, which is stated to the reader rather than
 * quietly corrected. */
const DAYS_IN_YEAR = new Prisma.Decimal(365);

const ZERO = new Prisma.Decimal(0);
const TWO = new Prisma.Decimal(2);
const HUNDRED = new Prisma.Decimal(100);

type Quotient =
  | { ok: true; value: Prisma.Decimal }
  | { ok: false; code: 'ZERO_DENOMINATOR' | 'NEGATIVE_DENOMINATOR' };

/**
 * The one division in this module, and the reason there is only one.
 *
 * A zero denominator is refused, which is FR-164 as written. A NEGATIVE
 * denominator is refused too, which FR-164 does not say and which matters
 * more: it produces a finite, plausible, wrong-signed number that no
 * `isFinite` check anywhere downstream will ever catch. Equity really can
 * be negative — losses and withdrawals exceeding what was put in — so this
 * is a live case on real books, not a theoretical one.
 *
 * Every ratio goes through here, including the ones whose denominator
 * cannot realistically go negative. A guard applied to only the two ratios
 * someone remembered is a guard that stops holding the moment a twelfth
 * ratio is added.
 */
function divide(numerator: Prisma.Decimal, denominator: Prisma.Decimal): Quotient {
  if (denominator.isZero()) return { ok: false, code: 'ZERO_DENOMINATOR' };
  if (denominator.isNegative()) return { ok: false, code: 'NEGATIVE_DENOMINATOR' };
  return { ok: true, value: numerator.dividedBy(denominator) };
}

/** AC-176 / F-37, and the same shape for receivables (F-39a) and for the
 * two position figures FR-165 asks to be averaged: (opening + closing) ÷ 2,
 * with both endpoints kept so they can be shown. */
function averageOf(opening: Prisma.Decimal, closing: Prisma.Decimal): Prisma.Decimal {
  return opening.plus(closing).dividedBy(TWO);
}

/**
 * Rounding happens ONCE, here, and the display string is built from the
 * rounded value — so the number a reader sees and the number the API ships
 * are the same number, and a client that re-formats cannot disagree with a
 * client that does not.
 *
 * Two decimals for a ratio or a turnover and one for a percentage or a
 * count of days: a debt ratio at one decimal loses the difference between
 * 0.45 and 0.54, and a collection period at two implies an accuracy that a
 * figure built from two month-end snapshots does not have.
 */
export function decimalsFor(unit: RatioUnit): number {
  return unit === 'RATIO' || unit === 'TIMES' ? 2 : 1;
}

function quantize(value: Prisma.Decimal, unit: RatioUnit): Prisma.Decimal {
  return value.toDecimalPlaces(decimalsFor(unit));
}

export function displayOf(value: Prisma.Decimal, unit: RatioUnit): string {
  const figure = value.toFixed(decimalsFor(unit));
  switch (unit) {
    case 'RATIO':
      return figure;
    case 'TIMES':
      return `${figure} times`;
    case 'PERCENT':
      return `${figure}%`;
    case 'DAYS':
      return `${figure} days`;
  }
}

// ── Input figures ────────────────────────────────────────────────────────

function figure(
  label: string,
  amount: Prisma.Decimal,
  source: RatioInputFigure['source'],
  moment: RatioInputFigure['moment'],
  statementLine: string,
): RatioInputFigure {
  return { label, amount, source, moment, statementLine, endpoints: null };
}

/** FR-165 in one function: an averaged input always carries the two
 * endpoints it averaged, so "average of what you own" is never a figure the
 * reader has to take on trust. */
function averagedFigure(
  label: string,
  endpoints: RatioAverageEndpoints,
  source: RatioInputFigure['source'],
  statementLine: string,
): RatioInputFigure {
  return {
    label,
    amount: averageOf(endpoints.opening, endpoints.closing),
    source,
    moment: 'NONE',
    statementLine,
    endpoints,
  };
}

function endpointsOf(
  opening: Prisma.Decimal,
  closing: Prisma.Decimal,
  what: string,
): RatioAverageEndpoints {
  return {
    openingLabel: `${what} at the start`,
    opening,
    closingLabel: `${what} at the end`,
    closing,
  };
}

// ── Assembling one ratio, with the §28 gate applied ──────────────────────

function unavailableOf(
  key: RatioKey,
  code: RatioUnavailable['code'],
  denominator: Prisma.Decimal,
): RatioUnavailable {
  switch (code) {
    case 'ZERO_DENOMINATOR':
      return {
        code,
        label: NOT_MEANINGFUL_LABEL,
        sentence: zeroDenominatorSentence(key),
      };
    case 'NEGATIVE_DENOMINATOR':
      return {
        code,
        label: NOT_MEANINGFUL_LABEL,
        sentence: negativeDenominatorSentence(key, denominator),
      };
    case 'NO_INVENTORY_TRACKED':
      return {
        code,
        // NOT `NOT_MEANINGFUL_LABEL`. See types.ts.
        label: NO_INVENTORY_LABEL,
        sentence: noInventorySentence(key),
      };
  }
}

/**
 * A "days" ratio is 365 ÷ the turnover above it, so when that turnover has
 * no value this one cannot have one either — and the reason it inherits is
 * the turnover's OWN reason, not a fresh "the denominator was zero" that
 * would be untrue. Null when the turnover computed fine, in which case the
 * ordinary division runs.
 */
function inheritedUnavailable(upstream: Ratio): RatioUnavailable | undefined {
  if (upstream.value !== null || upstream.unavailable === null) return undefined;
  return {
    code: upstream.unavailable.code,
    label: upstream.unavailable.label,
    sentence: dependsOnSentence(upstream.name, upstream.unavailable.sentence),
  };
}

/**
 * PRD §28's gate, in code: a ratio renders only when all five parts are
 * present, and this is the single place that decides it.
 *
 * `presented` is computed from the parts rather than set by each call site,
 * so a ratio assembled without a limitation cannot be shipped by a caller
 * that forgot — it simply fails to present, and the test that asserts all
 * eleven present on healthy books catches it immediately.
 */
function assemble(params: {
  key: RatioKey;
  quotient: Quotient;
  inputs: RatioInputFigure[];
  /** Supplied only so a negative-denominator sentence can quote it. */
  denominator: Prisma.Decimal;
  /** Set when the ratio is unavailable for a reason that is not a division
   * at all (FR-164's inventory case). Takes precedence over `quotient`. */
  structural?: RatioUnavailable;
  /** PERCENT ratios are a proportion multiplied out; everything else is
   * used as the quotient came. */
  asPercent?: boolean;
}): Ratio {
  const copy = RATIO_COPY[params.key];

  let value: Prisma.Decimal | null = null;
  let unavailable: RatioUnavailable | null = params.structural ?? null;

  if (unavailable === null) {
    if (params.quotient.ok) {
      const raw = params.asPercent ? params.quotient.value.times(HUNDRED) : params.quotient.value;
      value = quantize(raw, copy.unit);
    } else {
      unavailable = unavailableOf(params.key, params.quotient.code, params.denominator);
    }
  }

  const reading =
    value === null ? null : readingFor(params.key, value, displayOf(value, copy.unit));

  const presented =
    value !== null &&
    reading !== null &&
    reading.length > 0 &&
    copy.formula.length > 0 &&
    copy.limitation.length > 0 &&
    params.inputs.length > 0;

  return {
    key: params.key,
    name: copy.name,
    plainName: copy.plainName,
    category: copy.category,
    unit: copy.unit,
    formula: copy.formula,
    inputs: params.inputs,
    value,
    reading,
    limitation: copy.limitation,
    unavailable,
    presented,
  };
}

// ── The eleven ────────────────────────────────────────────────────────────

const BS_CURRENT_ASSETS = 'Total current assets';
const BS_CURRENT_LIABILITIES = 'Total current liabilities';
const BS_TOTAL_ASSETS = 'Total assets';
const BS_TOTAL_LIABILITIES = 'Total liabilities';
const BS_TOTAL_EQUITY = "Total owners' equity";
const IS_NET_SALES = 'Net sales';
const IS_GROSS_PROFIT = 'Gross profit';
const IS_COGS = 'Cost of goods sold';
const IS_NET_INCOME = 'Net income';

export function buildRatios(inputs: RatioInputs): Ratio[] {
  const ratios: Ratio[] = [];

  // ── AC-168 / F-30 ──────────────────────────────────────────────────────
  ratios.push(
    assemble({
      key: 'CURRENT_RATIO',
      quotient: divide(inputs.currentAssets, inputs.currentLiabilities),
      denominator: inputs.currentLiabilities,
      inputs: [
        figure(
          'What you own that turns into money within a year',
          inputs.currentAssets,
          'BALANCE_SHEET',
          'CLOSING',
          BS_CURRENT_ASSETS,
        ),
        figure(
          'What you owe within a year',
          inputs.currentLiabilities,
          'BALANCE_SHEET',
          'CLOSING',
          BS_CURRENT_LIABILITIES,
        ),
      ],
    }),
  );

  // ── AC-169 / F-31, including conflict C-10 ─────────────────────────────
  //
  // Stock and prepayments are deducted from CURRENT assets only, because
  // that is the figure being narrowed. An inventory or prepayment that some
  // chart has classified as non-current is not inside the numerator to
  // begin with, so subtracting it would take the same amount out twice and
  // understate the ratio by exactly that.
  const quickAssets = inputs.currentAssets.minus(inputs.inventory).minus(inputs.prepaidExpenses);
  ratios.push(
    assemble({
      key: 'QUICK_RATIO',
      quotient: divide(quickAssets, inputs.currentLiabilities),
      denominator: inputs.currentLiabilities,
      inputs: [
        figure(
          'What you own that turns into money within a year',
          inputs.currentAssets,
          'BALANCE_SHEET',
          'CLOSING',
          BS_CURRENT_ASSETS,
        ),
        figure('Less: stock held', inputs.inventory, 'BALANCE_SHEET', 'CLOSING', 'Inventory'),
        figure(
          'Less: amounts paid in advance',
          inputs.prepaidExpenses,
          'BALANCE_SHEET',
          'CLOSING',
          'Prepaid expenses',
        ),
        figure(
          'What you owe within a year',
          inputs.currentLiabilities,
          'BALANCE_SHEET',
          'CLOSING',
          BS_CURRENT_LIABILITIES,
        ),
      ],
    }),
  );

  // ── AC-170 / F-32, averaged per FR-165 ─────────────────────────────────
  //
  // Document 1 states the formula as "Net Income ÷ Total Assets". FR-165
  // requires an average where a ratio needs one, and this one does: net
  // income is a whole period's flow and total assets is one day's position,
  // so dividing by the closing figure alone charges a full period of profit
  // against whatever the business happened to own on its last day. The two
  // endpoints are shown, so a reader who wants the closing-only version can
  // see it.
  const averageAssets = endpointsOf(inputs.openingTotalAssets, inputs.totalAssets, 'What you own');
  const averageAssetsAmount = averageOf(averageAssets.opening, averageAssets.closing);
  const returnOnAssets = assemble({
    key: 'RETURN_ON_ASSETS',
    quotient: divide(inputs.netIncome, averageAssetsAmount),
    denominator: averageAssetsAmount,
    asPercent: true,
    inputs: [
      figure(
        'Profit for the period',
        inputs.netIncome,
        'INCOME_STATEMENT',
        'PERIOD',
        IS_NET_INCOME,
      ),
      averagedFigure('Average of what you own', averageAssets, 'BALANCE_SHEET', BS_TOTAL_ASSETS),
    ],
  });
  ratios.push(returnOnAssets);

  // ── AC-171 / F-33 ──────────────────────────────────────────────────────
  //
  // The negative-denominator case lives here in practice. Equity below zero
  // is a real position — distributions and losses exceeding what the owners
  // put in — and `divide` refuses it rather than shipping the finite,
  // sign-flipped number it would otherwise produce.
  const averageEquity = endpointsOf(
    inputs.openingTotalEquity,
    inputs.totalEquity,
    "The owners' share",
  );
  const averageEquityAmount = averageOf(averageEquity.opening, averageEquity.closing);
  const returnOnEquity = assemble({
    key: 'RETURN_ON_EQUITY',
    quotient: divide(inputs.netIncome, averageEquityAmount),
    denominator: averageEquityAmount,
    asPercent: true,
    inputs: [
      figure(
        'Profit for the period',
        inputs.netIncome,
        'INCOME_STATEMENT',
        'PERIOD',
        IS_NET_INCOME,
      ),
      averagedFigure(
        "Average of the owners' share",
        averageEquity,
        'BALANCE_SHEET',
        BS_TOTAL_EQUITY,
      ),
    ],
  });
  ratios.push(returnOnEquity);

  // ── AC-172 / F-34 ──────────────────────────────────────────────────────
  //
  // Net sales, never gross: a discount given is income that was never
  // earned, and the Income Statement has already done that subtraction.
  // This divides the two figures the statement publishes rather than
  // reading its `grossProfitMargin` directly, for one reason — that field
  // guards a ZERO denominator only, and negative net sales (returns
  // exceeding sales) would come through it as a finite margin. A test
  // asserts the two agree wherever both exist.
  ratios.push(
    assemble({
      key: 'GROSS_PROFIT_MARGIN',
      quotient: divide(inputs.grossProfit, inputs.netSales),
      denominator: inputs.netSales,
      asPercent: true,
      inputs: [
        figure(
          'Sales less what those sales cost you',
          inputs.grossProfit,
          'INCOME_STATEMENT',
          'PERIOD',
          IS_GROSS_PROFIT,
        ),
        figure(
          'Sales after returns and discounts',
          inputs.netSales,
          'INCOME_STATEMENT',
          'PERIOD',
          IS_NET_SALES,
        ),
      ],
    }),
  );

  // ── AC-173 / F-35 ──────────────────────────────────────────────────────
  const debtRatio = assemble({
    key: 'DEBT_RATIO',
    quotient: divide(inputs.totalLiabilities, inputs.totalAssets),
    denominator: inputs.totalAssets,
    inputs: [
      figure(
        'Everything you owe',
        inputs.totalLiabilities,
        'BALANCE_SHEET',
        'CLOSING',
        BS_TOTAL_LIABILITIES,
      ),
      figure('Everything you own', inputs.totalAssets, 'BALANCE_SHEET', 'CLOSING', BS_TOTAL_ASSETS),
    ],
  });
  ratios.push(debtRatio);

  // ── AC-174 / F-36 ──────────────────────────────────────────────────────
  //
  // Not averaged: this is a statement of position at one date on both
  // sides, and averaging one half of an accounting-equation relationship
  // would leave the two halves describing different days.
  ratios.push(
    assemble({
      key: 'DEBT_TO_EQUITY',
      quotient: divide(inputs.totalLiabilities, inputs.totalEquity),
      denominator: inputs.totalEquity,
      inputs: [
        figure(
          'Everything you owe',
          inputs.totalLiabilities,
          'BALANCE_SHEET',
          'CLOSING',
          BS_TOTAL_LIABILITIES,
        ),
        figure(
          "The owners' share",
          inputs.totalEquity,
          'BALANCE_SHEET',
          'CLOSING',
          BS_TOTAL_EQUITY,
        ),
      ],
    }),
  );

  // ── AC-176 + AC-177 / F-37 + F-38 ──────────────────────────────────────
  //
  // The average-inventory input formula is not a twelfth ratio; it is an
  // INPUT, and it appears as one — an averaged figure carrying both
  // endpoints, exactly as AC-176 describes it.
  const averageInventory = endpointsOf(inputs.openingInventory, inputs.inventory, 'Stock held');
  const averageInventoryAmount = averageOf(averageInventory.opening, averageInventory.closing);
  const noInventory = inputs.inventoryTracked
    ? undefined
    : unavailableOf('INVENTORY_TURNOVER', 'NO_INVENTORY_TRACKED', ZERO);
  const inventoryTurnover = assemble({
    key: 'INVENTORY_TURNOVER',
    quotient: divide(inputs.costOfGoodsSold, averageInventoryAmount),
    denominator: averageInventoryAmount,
    ...(noInventory ? { structural: noInventory } : {}),
    inputs: [
      figure(
        'What your sales cost you',
        inputs.costOfGoodsSold,
        'INCOME_STATEMENT',
        'PERIOD',
        IS_COGS,
      ),
      averagedFigure('Average stock held', averageInventory, 'BALANCE_SHEET', 'Inventory'),
    ],
  });
  ratios.push(inventoryTurnover);

  // ── AC-178 / F-39 ──────────────────────────────────────────────────────
  //
  // Derived from the turnover ABOVE, and from its ROUNDED value, so that a
  // reader can reproduce the arithmetic from the two figures on the screen.
  // The structural reason travels with it: if there is no stock to turn
  // over there is no period for stock to sit for, and that must arrive as
  // "no inventory is tracked" and not as "not meaningful" — the one says
  // the sum failed, the other says the question is not about this business.
  const inventoryPeriodStructural = inputs.inventoryTracked
    ? inheritedUnavailable(inventoryTurnover)
    : unavailableOf('INVENTORY_PERIOD', 'NO_INVENTORY_TRACKED', ZERO);
  ratios.push(
    assemble({
      key: 'INVENTORY_PERIOD',
      quotient: divide(DAYS_IN_YEAR, inventoryTurnover.value ?? ZERO),
      denominator: inventoryTurnover.value ?? ZERO,
      ...(inventoryPeriodStructural ? { structural: inventoryPeriodStructural } : {}),
      inputs: [
        figure('Days in a year', DAYS_IN_YEAR, 'DERIVED', 'NONE', 'A fixed 365'),
        figure(
          'How often your stock sells through',
          inventoryTurnover.value ?? ZERO,
          'DERIVED',
          'NONE',
          RATIO_COPY.INVENTORY_TURNOVER.name,
        ),
      ],
    }),
  );

  // ── AC-179 / F-39a + F-40 ──────────────────────────────────────────────
  //
  // The formula asks for sales made for later payment. This build cannot
  // separate those from sales settled on the spot, so net sales stands in —
  // stated in the ratio's own limitation rather than left for the reader to
  // discover, because the substitution moves the figure in a known
  // direction (upwards, wherever customers pay immediately).
  const averageReceivables = endpointsOf(
    inputs.openingReceivables,
    inputs.receivables,
    'Owed by customers',
  );
  const averageReceivablesAmount = averageOf(
    averageReceivables.opening,
    averageReceivables.closing,
  );
  const receivablesTurnover = assemble({
    key: 'RECEIVABLES_TURNOVER',
    quotient: divide(inputs.netSales, averageReceivablesAmount),
    denominator: averageReceivablesAmount,
    inputs: [
      figure(
        'Sales after returns and discounts',
        inputs.netSales,
        'INCOME_STATEMENT',
        'PERIOD',
        IS_NET_SALES,
      ),
      averagedFigure(
        'Average owed by customers',
        averageReceivables,
        'BALANCE_SHEET',
        'Accounts receivable',
      ),
    ],
  });
  ratios.push(receivablesTurnover);

  // ── AC-180a / F-41 ─────────────────────────────────────────────────────
  const collectionStructural = inheritedUnavailable(receivablesTurnover);
  ratios.push(
    assemble({
      key: 'AVERAGE_COLLECTION_PERIOD',
      quotient: divide(DAYS_IN_YEAR, receivablesTurnover.value ?? ZERO),
      denominator: receivablesTurnover.value ?? ZERO,
      ...(collectionStructural ? { structural: collectionStructural } : {}),
      inputs: [
        figure('Days in a year', DAYS_IN_YEAR, 'DERIVED', 'NONE', 'A fixed 365'),
        figure(
          'How many times customers cleared what they owed',
          receivablesTurnover.value ?? ZERO,
          'DERIVED',
          'NONE',
          RATIO_COPY.RECEIVABLES_TURNOVER.name,
        ),
      ],
    }),
  );

  return ratios;
}

/** FR-166 / AC-175. Both sides are constants that always ship; only the
 * worked example depends on the figures, and it is null rather than
 * invented when they are not there. */
export function buildLeverage(ratios: Ratio[]): RatioReport['leverage'] {
  const displayFor = (key: RatioKey): string | null => {
    const found = ratios.find((ratio) => ratio.key === key);
    if (!found || found.value === null) return null;
    return displayOf(found.value, found.unit);
  };

  return {
    heading: LEVERAGE_HEADING,
    upside: LEVERAGE_UPSIDE,
    downside: LEVERAGE_DOWNSIDE,
    worked: leverageWorked(
      displayFor('DEBT_RATIO'),
      displayFor('RETURN_ON_ASSETS'),
      displayFor('RETURN_ON_EQUITY'),
    ),
  };
}

export function buildRatioReport(
  inputs: RatioInputs,
  period: RatioPeriodInput,
  openingAsOf: Date,
  generatedAt: Date,
): RatioReport {
  const ratios = buildRatios(inputs);
  return {
    periodStart: period.startDate,
    periodEnd: period.endDate,
    asOf: period.endDate,
    openingAsOf,
    basis: 'ACCRUAL',
    basisNote: BASIS_NOTE,
    generatedAt,
    ratios,
    leverage: buildLeverage(ratios),
    notes: [...REPORT_NOTES],
  };
}
