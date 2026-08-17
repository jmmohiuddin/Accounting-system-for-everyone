import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  NOT_MEANINGFUL_LABEL,
  NO_INVENTORY_LABEL,
  RATIO_COPY,
} from '../../../src/services/ratio-service/ratio-copy.js';
import { buildRatios, buildLeverage } from '../../../src/services/ratio-service/ratio-math.js';
import type { Ratio, RatioInputs, RatioKey } from '../../../src/services/ratio-service/types.js';

/**
 * THE SCENARIO TEST FOR THE ELEVEN RATIOS (rule R-07: no report ships
 * without a scenario test with hand-computed expected figures).
 *
 * ── THE BOOKS ───────────────────────────────────────────────────────────
 *
 * One retail year, 1 January to 31 December 2026, chosen as a FULL year so
 * that the two 365-day figures mean what they appear to mean.
 *
 * BALANCE SHEET at 31 Dec 2026 (closing)   at 31 Dec 2025 (opening)
 *   Current assets              500,000
 *     of which owed by customers  120,000                     80,000
 *     of which stock held          80,000                     60,000
 *     of which paid in advance     20,000
 *   Current liabilities         200,000
 *   TOTAL ASSETS                900,000                      700,000
 *   TOTAL LIABILITIES           360,000
 *   TOTAL EQUITY                540,000                      460,000
 *
 * INCOME STATEMENT, the whole of 2026
 *   Net sales                 1,000,000
 *   Cost of goods sold          600,000
 *   GROSS PROFIT                400,000
 *   NET INCOME                  160,000
 *
 * ── THE HAND-COMPUTED ANSWERS ───────────────────────────────────────────
 *
 *  1  Current ratio          500,000 ÷ 200,000                    = 2.50
 *  2  Quick ratio            (500,000 − 80,000 − 20,000) ÷ 200,000
 *                          = 400,000 ÷ 200,000                    = 2.00
 *  3  Return on assets       160,000 ÷ ((700,000+900,000)÷2)
 *                          = 160,000 ÷ 800,000 = 0.20             = 20.0%
 *  4  Return on equity       160,000 ÷ ((460,000+540,000)÷2)
 *                          = 160,000 ÷ 500,000 = 0.32             = 32.0%
 *  5  Gross profit margin    400,000 ÷ 1,000,000 = 0.40           = 40.0%
 *  6  Debt ratio             360,000 ÷ 900,000                    = 0.40
 *  7  Debt-to-equity         360,000 ÷ 540,000 = 0.6666…          = 0.67
 *  8  Inventory turnover     600,000 ÷ ((60,000+80,000)÷2)
 *                          = 600,000 ÷ 70,000 = 8.571428…         = 8.57 times
 *  9  Inventory period       365 ÷ 8.57 = 42.590431…              = 42.6 days
 * 10  Receivables turnover   1,000,000 ÷ ((80,000+120,000)÷2)
 *                          = 1,000,000 ÷ 100,000                  = 10.00 times
 * 11  Collection period      365 ÷ 10.00                          = 36.5 days
 *
 * Figures 9 and 11 are worked from the ROUNDED turnover above each of
 * them, deliberately, so a reader can reproduce the arithmetic from the two
 * numbers the screen shows them.
 */

const d = (value: string): Prisma.Decimal => new Prisma.Decimal(value);

const HEALTHY_RETAIL: RatioInputs = {
  currentAssets: d('500000'),
  currentLiabilities: d('200000'),
  totalAssets: d('900000'),
  totalLiabilities: d('360000'),
  totalEquity: d('540000'),
  receivables: d('120000'),
  inventory: d('80000'),
  prepaidExpenses: d('20000'),

  openingTotalAssets: d('700000'),
  openingTotalEquity: d('460000'),
  openingReceivables: d('80000'),
  openingInventory: d('60000'),

  netSales: d('1000000'),
  grossProfit: d('400000'),
  costOfGoodsSold: d('600000'),
  netIncome: d('160000'),

  inventoryTracked: true,
};

function byKey(ratios: Ratio[]): Map<RatioKey, Ratio> {
  return new Map(ratios.map((ratio) => [ratio.key, ratio]));
}

function valueOf(ratios: Ratio[], key: RatioKey): string | null {
  const ratio = byKey(ratios).get(key);
  if (!ratio) throw new Error(`No ratio ${key}`);
  return ratio.value === null ? null : ratio.value.toString();
}

describe('financial ratios — the eleven, hand-computed (FR-160)', () => {
  const ratios = buildRatios(HEALTHY_RETAIL);

  it('produces exactly the eleven ratios Document 1 §M15 names, once each', () => {
    expect(ratios).toHaveLength(11);
    expect(ratios.map((ratio) => ratio.key)).toEqual([
      'CURRENT_RATIO',
      'QUICK_RATIO',
      'RETURN_ON_ASSETS',
      'RETURN_ON_EQUITY',
      'GROSS_PROFIT_MARGIN',
      'DEBT_RATIO',
      'DEBT_TO_EQUITY',
      'INVENTORY_TURNOVER',
      'INVENTORY_PERIOD',
      'RECEIVABLES_TURNOVER',
      'AVERAGE_COLLECTION_PERIOD',
    ]);
  });

  it('current ratio is 2.50 — AC-168 / F-30', () => {
    expect(valueOf(ratios, 'CURRENT_RATIO')).toBe('2.5');
  });

  it('quick ratio takes out BOTH stock and prepayments (C-10) and is 2.00 — AC-169 / F-31', () => {
    expect(valueOf(ratios, 'QUICK_RATIO')).toBe('2');
    // The deliberate departure from the source, worth asserting rather than
    // trusting: excluding stock alone would give 420,000 ÷ 200,000 = 2.10.
    expect(valueOf(ratios, 'QUICK_RATIO')).not.toBe('2.1');
  });

  it('return on assets is 20.0% on AVERAGE assets, not closing — AC-170 / FR-165', () => {
    expect(valueOf(ratios, 'RETURN_ON_ASSETS')).toBe('20');
    // Closing-only would be 160,000 ÷ 900,000 = 17.8%.
    expect(valueOf(ratios, 'RETURN_ON_ASSETS')).not.toBe('17.8');
  });

  it('return on equity is 32.0% on AVERAGE equity — AC-171 / FR-165', () => {
    expect(valueOf(ratios, 'RETURN_ON_EQUITY')).toBe('32');
  });

  it('gross profit margin is 40.0%, on NET sales — AC-172 / F-34', () => {
    expect(valueOf(ratios, 'GROSS_PROFIT_MARGIN')).toBe('40');
  });

  it('debt ratio is 0.40 — AC-173 / F-35', () => {
    expect(valueOf(ratios, 'DEBT_RATIO')).toBe('0.4');
  });

  it('debt-to-equity is 0.67 — AC-174 / F-36', () => {
    expect(valueOf(ratios, 'DEBT_TO_EQUITY')).toBe('0.67');
  });

  it('inventory turnover is 8.57 times on AVERAGE stock — AC-176 + AC-177 / F-37 + F-38', () => {
    expect(valueOf(ratios, 'INVENTORY_TURNOVER')).toBe('8.57');
  });

  it('inventory period is 42.6 days, worked from the rounded turnover — AC-178 / F-39', () => {
    expect(valueOf(ratios, 'INVENTORY_PERIOD')).toBe('42.6');
  });

  it('receivables turnover is 10.00 times on AVERAGE receivables — AC-179 / F-39a + F-40', () => {
    expect(valueOf(ratios, 'RECEIVABLES_TURNOVER')).toBe('10');
  });

  it('average collection period is 36.5 days — AC-180a / F-41', () => {
    expect(valueOf(ratios, 'AVERAGE_COLLECTION_PERIOD')).toBe('36.5');
  });
});

describe('PRD §28 — a ratio is never shipped as a bare number', () => {
  const ratios = buildRatios(HEALTHY_RETAIL);

  it('every ratio that presents carries all five parts', () => {
    for (const ratio of ratios) {
      expect(ratio.presented, `${ratio.key} should present on healthy books`).toBe(true);
      expect(ratio.value).not.toBeNull();
      expect(ratio.formula.length).toBeGreaterThan(0);
      expect(ratio.inputs.length).toBeGreaterThan(0);
      expect(ratio.reading).not.toBeNull();
      expect(ratio.reading?.length ?? 0).toBeGreaterThan(0);
      expect(ratio.limitation.length).toBeGreaterThan(0);
    }
  });

  it('carries a limitation even when there is no value at all', () => {
    const noLiabilities = buildRatios({ ...HEALTHY_RETAIL, currentLiabilities: d('0') });
    const current = byKey(noLiabilities).get('CURRENT_RATIO')!;
    expect(current.presented).toBe(false);
    expect(current.value).toBeNull();
    // The four parts that survive the loss of the fifth. A reader who
    // cannot get a number is precisely the reader who needs to see what was
    // being attempted, with what, and what it would not have told them.
    expect(current.formula.length).toBeGreaterThan(0);
    expect(current.inputs.length).toBeGreaterThan(0);
    expect(current.limitation.length).toBeGreaterThan(0);
    expect(current.unavailable?.sentence.length ?? 0).toBeGreaterThan(0);
  });

  it('value and reading are null together, and never one without the other', () => {
    const stressed = buildRatios({
      ...HEALTHY_RETAIL,
      currentLiabilities: d('0'),
      totalEquity: d('-100000'),
      openingTotalEquity: d('-50000'),
      netSales: d('0'),
      inventoryTracked: false,
      receivables: d('0'),
      openingReceivables: d('0'),
    });
    for (const ratio of stressed) {
      expect(ratio.value === null, ratio.key).toBe(ratio.reading === null);
      expect(ratio.value === null, ratio.key).toBe(ratio.unavailable !== null);
      expect(ratio.presented, ratio.key).toBe(ratio.value !== null);
    }
  });

  it('every ratio has a limitation written, for all eleven — §28 part five', () => {
    for (const key of Object.keys(RATIO_COPY) as RatioKey[]) {
      expect(RATIO_COPY[key].limitation.trim().length, key).toBeGreaterThan(40);
    }
  });
});

describe('FR-164 — a division that cannot be done says so, never zero or infinity', () => {
  it('a zero denominator gives no value and the reason, on both liquidity ratios', () => {
    const ratios = byKey(buildRatios({ ...HEALTHY_RETAIL, currentLiabilities: d('0') }));
    for (const key of ['CURRENT_RATIO', 'QUICK_RATIO'] as RatioKey[]) {
      const ratio = ratios.get(key)!;
      expect(ratio.value).toBeNull();
      expect(ratio.unavailable?.code).toBe('ZERO_DENOMINATOR');
      expect(ratio.unavailable?.label).toBe(NOT_MEANINGFUL_LABEL);
      expect(ratio.unavailable?.sentence).toContain('nothing can be divided by zero');
    }
  });

  it('never emits a zero, an infinity or a blank in place of a value', () => {
    const ratios = buildRatios({
      ...HEALTHY_RETAIL,
      currentLiabilities: d('0'),
      totalAssets: d('0'),
      openingTotalAssets: d('0'),
      netSales: d('0'),
    });
    for (const ratio of ratios) {
      if (ratio.value !== null) continue;
      expect(ratio.unavailable).not.toBeNull();
      expect(ratio.unavailable!.label).not.toBe('');
      expect(ratio.unavailable!.label).not.toBe('0');
      expect(ratio.unavailable!.label).not.toContain('Infinity');
      expect(ratio.unavailable!.label).not.toBe('—');
    }
  });
});

describe('FR-164 — a NEGATIVE denominator is refused too, and this is the case a finite check misses', () => {
  /**
   * The whole point, in one fixture: a LOSS of 50,000 over an average
   * owners' share of −75,000 divides to +0.6666…, which is +66.7% and
   * reads as an outstanding return. It is finite. It is not NaN. Nothing
   * downstream would ever flag it. It is also the exact opposite of the
   * truth about this business.
   */
  const negativeEquity: RatioInputs = {
    ...HEALTHY_RETAIL,
    totalEquity: d('-100000'),
    openingTotalEquity: d('-50000'),
    netIncome: d('-50000'),
  };

  it('return on equity is withheld rather than reported as a healthy positive', () => {
    const roe = byKey(buildRatios(negativeEquity)).get('RETURN_ON_EQUITY')!;
    expect(roe.value).toBeNull();
    expect(roe.unavailable?.code).toBe('NEGATIVE_DENOMINATOR');
    expect(roe.unavailable?.label).toBe(NOT_MEANINGFUL_LABEL);
    // Not merely absent: the sentence names the trap, because a founder
    // whose books are in this state is the one who most needs to know why
    // the figure is missing.
    expect(roe.unavailable?.sentence).toContain('below zero');
  });

  it('debt-to-equity is withheld rather than reported as very low borrowing', () => {
    const de = byKey(buildRatios(negativeEquity)).get('DEBT_TO_EQUITY')!;
    // 360,000 ÷ −100,000 = −3.60, which would sit in the table looking
    // like less than no borrowing at all.
    expect(de.value).toBeNull();
    expect(de.unavailable?.code).toBe('NEGATIVE_DENOMINATOR');
    expect(de.unavailable?.label).toBe(NOT_MEANINGFUL_LABEL);
  });

  it('a negative denominator is refused on every ratio, not only the two equity ones', () => {
    const negativeSales = byKey(buildRatios({ ...HEALTHY_RETAIL, netSales: d('-20000') })).get(
      'GROSS_PROFIT_MARGIN',
    )!;
    expect(negativeSales.value).toBeNull();
    expect(negativeSales.unavailable?.code).toBe('NEGATIVE_DENOMINATOR');
  });
});

describe('FR-164 — "no inventory is tracked" is a different sentence from "not meaningful"', () => {
  const serviceBusiness: RatioInputs = {
    ...HEALTHY_RETAIL,
    inventory: d('0'),
    openingInventory: d('0'),
    costOfGoodsSold: d('0'),
    inventoryTracked: false,
  };

  it('the two labels are not the same string', () => {
    expect(NO_INVENTORY_LABEL).not.toBe(NOT_MEANINGFUL_LABEL);
  });

  it('a business with no stock account gets "no inventory is tracked" on both stock ratios', () => {
    const ratios = byKey(buildRatios(serviceBusiness));
    for (const key of ['INVENTORY_TURNOVER', 'INVENTORY_PERIOD'] as RatioKey[]) {
      const ratio = ratios.get(key)!;
      expect(ratio.value).toBeNull();
      expect(ratio.unavailable?.code).toBe('NO_INVENTORY_TRACKED');
      expect(ratio.unavailable?.label).toBe(NO_INVENTORY_LABEL);
      expect(ratio.unavailable?.label).not.toBe(NOT_MEANINGFUL_LABEL);
      // It says the question does not apply, not that a sum failed.
      expect(ratio.unavailable?.sentence).toContain('does not keep stock');
      expect(ratio.unavailable?.sentence).not.toContain('divided by zero');
    }
  });

  it('a RETAILER whose shelves are empty gets "not meaningful" instead — the case a balance test collapses', () => {
    // Same zero balances as the service business above; the only difference
    // is that the chart binds a stock account. A test on the BALANCE alone
    // could not tell these two fixtures apart, and would label this
    // retailer a service business.
    const emptyShelves = buildRatios({ ...serviceBusiness, inventoryTracked: true });
    const turnover = byKey(emptyShelves).get('INVENTORY_TURNOVER')!;
    expect(turnover.value).toBeNull();
    expect(turnover.unavailable?.code).toBe('ZERO_DENOMINATOR');
    expect(turnover.unavailable?.label).toBe(NOT_MEANINGFUL_LABEL);
    expect(turnover.unavailable?.label).not.toBe(NO_INVENTORY_LABEL);
  });

  it('inventory period inherits the REASON above it, not a fresh and untrue one', () => {
    const emptyShelves = byKey(buildRatios({ ...serviceBusiness, inventoryTracked: true }));
    const period = emptyShelves.get('INVENTORY_PERIOD')!;
    expect(period.value).toBeNull();
    expect(period.unavailable?.label).toBe(NOT_MEANINGFUL_LABEL);
    expect(period.unavailable?.sentence).toContain('Inventory Turnover');
  });
});

describe('FR-164 — the collection figures when nobody owes anything', () => {
  const paidOnTheSpot: RatioInputs = {
    ...HEALTHY_RETAIL,
    receivables: d('0'),
    openingReceivables: d('0'),
  };

  it('receivables turnover is withheld and says what a zero there means', () => {
    const turnover = byKey(buildRatios(paidOnTheSpot)).get('RECEIVABLES_TURNOVER')!;
    expect(turnover.value).toBeNull();
    expect(turnover.unavailable?.code).toBe('ZERO_DENOMINATOR');
    expect(turnover.unavailable?.sentence).toContain('paid on the spot');
  });

  it('the collection period inherits that reason rather than inventing one', () => {
    const collection = byKey(buildRatios(paidOnTheSpot)).get('AVERAGE_COLLECTION_PERIOD')!;
    expect(collection.value).toBeNull();
    expect(collection.unavailable?.label).toBe(NOT_MEANINGFUL_LABEL);
    expect(collection.unavailable?.sentence).toContain('Receivables Turnover');
  });
});

describe('FR-165 — a ratio that averages shows both endpoints', () => {
  const ratios = byKey(buildRatios(HEALTHY_RETAIL));

  it.each([
    ['RETURN_ON_ASSETS', '700000', '900000'],
    ['RETURN_ON_EQUITY', '460000', '540000'],
    ['INVENTORY_TURNOVER', '60000', '80000'],
    ['RECEIVABLES_TURNOVER', '80000', '120000'],
  ])('%s shows the two figures it averaged', (key, opening, closing) => {
    const ratio = ratios.get(key as RatioKey)!;
    const averaged = ratio.inputs.find((input) => input.endpoints !== null);
    expect(averaged, `${key} has no averaged input`).toBeDefined();
    expect(averaged!.endpoints!.opening.toString()).toBe(opening);
    expect(averaged!.endpoints!.closing.toString()).toBe(closing);
    // And the average really is the average of the two shown, not a third
    // figure that happens to sit between them.
    expect(averaged!.amount.toString()).toBe(
      new Prisma.Decimal(opening).plus(closing).dividedBy(2).toString(),
    );
  });

  it('the two ratios that are NOT averages do not pretend to be', () => {
    for (const key of ['CURRENT_RATIO', 'DEBT_TO_EQUITY'] as RatioKey[]) {
      const ratio = ratios.get(key)!;
      expect(ratio.inputs.every((input) => input.endpoints === null)).toBe(true);
    }
  });
});

describe('FR-161 — every input names the statement line it came from', () => {
  it('no input is unattributed', () => {
    for (const ratio of buildRatios(HEALTHY_RETAIL)) {
      for (const input of ratio.inputs) {
        expect(input.label.length, `${ratio.key} input label`).toBeGreaterThan(0);
        expect(input.statementLine.length, `${ratio.key} statement line`).toBeGreaterThan(0);
        expect(['BALANCE_SHEET', 'INCOME_STATEMENT', 'DERIVED']).toContain(input.source);
      }
    }
  });
});

describe('FR-166 — the leverage trade-off states both sides', () => {
  const leverage = buildLeverage(buildRatios(HEALTHY_RETAIL));

  it('carries an upside and a downside, each substantial, as separate fields', () => {
    expect(leverage.upside.length).toBeGreaterThan(80);
    expect(leverage.downside.length).toBeGreaterThan(80);
    expect(leverage.upside).not.toBe(leverage.downside);
  });

  it('never says less debt is better', () => {
    const whole = `${leverage.heading} ${leverage.upside} ${leverage.downside} ${
      leverage.worked ?? ''
    }`.toLowerCase();
    expect(whole).not.toContain('less debt is better');
    expect(whole).not.toContain('lower is better');
    expect(whole).not.toContain('should be reduced');
    // The upside must actually be an upside: it says borrowing RAISES what
    // the owners earn, which is the half a cautious edit would drop.
    expect(leverage.upside.toLowerCase()).toContain('larger return');
    expect(leverage.downside.toLowerCase()).toContain('loss');
  });

  it('works the trade-off on the real figures when it can', () => {
    expect(leverage.worked).toContain('0.40');
    expect(leverage.worked).toContain('20.0%');
    expect(leverage.worked).toContain('32.0%');
  });

  it('offers no worked example rather than an invented one when a figure is missing', () => {
    const withoutEquity = buildLeverage(
      buildRatios({ ...HEALTHY_RETAIL, totalEquity: d('0'), openingTotalEquity: d('0') }),
    );
    expect(withoutEquity.worked).toBeNull();
    // Both sides still ship. The trade-off is a fact about borrowing, not a
    // fact about this period's figures.
    expect(withoutEquity.upside.length).toBeGreaterThan(80);
    expect(withoutEquity.downside.length).toBeGreaterThan(80);
  });
});

describe('C-01 — nothing decides for the reader', () => {
  it('no reading calls a figure good, bad, healthy or poor', () => {
    const banned = ['healthy', 'unhealthy', 'poor', 'excellent', 'worrying', 'danger', 'too high'];
    for (const ratio of buildRatios(HEALTHY_RETAIL)) {
      const reading = (ratio.reading ?? '').toLowerCase();
      for (const word of banned) {
        expect(reading, `${ratio.key} reading`).not.toContain(word);
      }
    }
  });
});
