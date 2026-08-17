import { describe, expect, it } from 'vitest';
import { toRatioReportDto } from '../../../src/api-contracts/ratio.js';
import { buildBalanceSheet } from '../../../src/services/report-service/balance-sheet.js';
import { buildIncomeStatement } from '../../../src/services/report-service/income-statement.js';
import { instantBefore } from '../../../src/services/report-service/statement-support.js';
import { unavailableLoanSplitProvider } from '../../../src/services/report-service/statement-support.js';
import { extractRatioInputs } from '../../../src/services/ratio-service/ratio-inputs.js';
import { buildRatioReport } from '../../../src/services/ratio-service/ratio-math.js';
import {
  RatioServiceImpl,
  monthSpanOf,
  shiftPeriodByMonths,
} from '../../../src/services/ratio-service/ratio.service.js';
import type { RatioKey } from '../../../src/services/ratio-service/types.js';
import { makeFakeLedger, type FakeAccountSpec } from './statement-fakes.js';

/**
 * The ratios against REAL statements (M17 wired to M16).
 *
 * `ratio-math.test.ts` proves the arithmetic. This proves the wiring, and
 * the one property that matters most about it: the figures a ratio divides
 * are the figures the Balance Sheet and the Income Statement PUBLISH, not a
 * second derivation that happens to agree today. Every expectation below is
 * asserted against the statement object as well as against a hand-computed
 * number, so a change that made the two disagree fails here rather than
 * producing quietly wrong ratios.
 *
 * ── THE BOOKS ───────────────────────────────────────────────────────────
 *
 * A retailer's year, 1 Jan – 31 Dec 2026. The opening column is 31 Dec 2025.
 *
 *                                  31 Dec 2025      31 Dec 2026
 *   Bank                              200,000          280,000
 *   Owed by customers                  80,000          120,000
 *   Stock held                         60,000           80,000
 *   Paid in advance                    10,000           20,000
 *   CURRENT ASSETS                    350,000          500,000
 *   Equipment                         350,000          400,000
 *   TOTAL ASSETS                      700,000          900,000
 *   Owed to suppliers (current)       160,000          200,000
 *   Loan (long-term)                  160,000          160,000
 *   TOTAL LIABILITIES                 320,000          360,000
 *   Owner capital                     300,000          300,000
 *   Earnings not yet closed            80,000          240,000
 *   TOTAL EQUITY                      380,000          540,000
 *
 *   2026: sales 1,000,000 · cost of goods sold 600,000 · rent 240,000
 *         GROSS PROFIT 400,000 · NET INCOME 160,000
 *         (and 240,000 − 80,000 = 160,000, so the books tie out)
 *
 * ── THE HAND-COMPUTED ANSWERS ───────────────────────────────────────────
 *
 *   Current ratio            500,000 ÷ 200,000                 = 2.50
 *   Quick ratio              400,000 ÷ 200,000                 = 2.00
 *   Return on assets         160,000 ÷ 800,000                 = 20.0%
 *   Return on equity         160,000 ÷ 460,000 = 0.347826…     = 34.8%
 *   Gross profit margin      400,000 ÷ 1,000,000               = 40.0%
 *   Debt ratio               360,000 ÷ 900,000                 = 0.40
 *   Debt-to-equity           360,000 ÷ 540,000 = 0.6666…       = 0.67
 *   Inventory turnover       600,000 ÷ 70,000 = 8.571428…      = 8.57 times
 *   Inventory period         365 ÷ 8.57 = 42.590431…           = 42.6 days
 *   Receivables turnover     1,000,000 ÷ 100,000               = 10.00 times
 *   Collection period        365 ÷ 10.00                       = 36.5 days
 *
 * The loan is presented entirely as long-term, because these suites inject
 * `unavailableLoanSplitProvider` — the register that answers "I cannot tell
 * you". That is deliberate: it is the state the Balance Sheet itself warns
 * about, and the current ratio computed on it is therefore the OPTIMISTIC
 * one. The note on the statement says so, and so does a test below.
 */

const PERIOD_START = new Date('2026-01-01T00:00:00.000Z');
const PERIOD_END = new Date('2026-12-31T23:59:59.999Z');
const OPENING_AS_OF = instantBefore(PERIOD_START);

const RETAIL_CHART: FakeAccountSpec[] = [
  {
    code: '1100',
    name: 'Bank',
    type: 'ASSET',
    systemRole: 'BANK',
    liquidityClass: 'CURRENT',
    opening: '200000',
    closing: '280000',
  },
  {
    code: '1200',
    name: 'Accounts Receivable',
    type: 'ASSET',
    systemRole: 'ACCOUNTS_RECEIVABLE',
    liquidityClass: 'CURRENT',
    opening: '80000',
    closing: '120000',
  },
  {
    code: '1300',
    name: 'Inventory',
    type: 'ASSET',
    systemRole: 'INVENTORY',
    liquidityClass: 'CURRENT',
    opening: '60000',
    closing: '80000',
  },
  {
    code: '1400',
    name: 'Prepaid Expenses',
    type: 'ASSET',
    systemRole: 'PREPAID_EXPENSE',
    liquidityClass: 'CURRENT',
    opening: '10000',
    closing: '20000',
  },
  {
    code: '1500',
    name: 'Equipment',
    type: 'ASSET',
    systemRole: 'FIXED_ASSET',
    liquidityClass: 'NON_CURRENT',
    opening: '350000',
    closing: '400000',
  },
  {
    code: '2100',
    name: 'Accounts Payable',
    type: 'LIABILITY',
    systemRole: 'ACCOUNTS_PAYABLE',
    liquidityClass: 'CURRENT',
    opening: '160000',
    closing: '200000',
  },
  {
    code: '2500',
    name: 'Loan Payable',
    type: 'LIABILITY',
    systemRole: 'NOTES_PAYABLE',
    liquidityClass: 'NON_CURRENT',
    opening: '160000',
    closing: '160000',
  },
  {
    code: '3100',
    name: 'Owner Capital',
    type: 'EQUITY',
    systemRole: 'OWNER_CAPITAL',
    opening: '300000',
    closing: '300000',
  },
  {
    code: '4100',
    name: 'Sales',
    type: 'REVENUE',
    systemRole: 'SALES_REVENUE',
    incomeStatementClass: 'OPERATING',
    opening: '600000',
    closing: '1600000',
    movement: '1000000',
  },
  {
    code: '5100',
    name: 'Cost of Goods Sold',
    type: 'EXPENSE',
    systemRole: 'COST_OF_GOODS_SOLD',
    incomeStatementClass: 'OPERATING',
    opening: '360000',
    closing: '960000',
    movement: '600000',
  },
  {
    code: '6100',
    name: 'Rent',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    opening: '160000',
    closing: '400000',
    movement: '240000',
  },
];

/** The same books with the stock account taken out of the chart entirely —
 * a service business, which is what this product's own seed produces
 * today. Bank absorbs the stock so the equation still holds. */
const SERVICE_CHART: FakeAccountSpec[] = RETAIL_CHART.filter(
  (spec) => spec.systemRole !== 'INVENTORY',
).map((spec) => (spec.code === '1100' ? { ...spec, opening: '260000', closing: '360000' } : spec));

async function reportFor(chart: FakeAccountSpec[]) {
  const { deps, accounts } = makeFakeLedger(chart, OPENING_AS_OF);
  const generatedAt = new Date('2026-12-31T12:00:00.000Z');
  const incomeStatement = await buildIncomeStatement(
    deps,
    { startDate: PERIOD_START, endDate: PERIOD_END },
    generatedAt,
  );
  const closing = await buildBalanceSheet(
    deps,
    unavailableLoanSplitProvider,
    { asOf: PERIOD_END },
    generatedAt,
  );
  const opening = await buildBalanceSheet(
    deps,
    unavailableLoanSplitProvider,
    { asOf: OPENING_AS_OF },
    generatedAt,
  );
  const inputs = extractRatioInputs({ closing, opening, incomeStatement, accounts });
  return {
    incomeStatement,
    closing,
    opening,
    inputs,
    report: buildRatioReport(
      inputs,
      { startDate: PERIOD_START, endDate: PERIOD_END },
      OPENING_AS_OF,
      generatedAt,
    ),
  };
}

function value(report: Awaited<ReturnType<typeof reportFor>>['report'], key: RatioKey) {
  const ratio = report.ratios.find((r) => r.key === key);
  if (!ratio) throw new Error(`No ratio ${key}`);
  return ratio;
}

describe('the books tie out before any ratio is computed', () => {
  it('the Balance Sheet balances at both dates, so the ratios divide real figures', async () => {
    const { closing, opening } = await reportFor(RETAIL_CHART);
    expect(closing.equation.agrees).toBe(true);
    expect(opening.equation.agrees).toBe(true);
    expect(closing.totalAssets.amount.toString()).toBe('900000');
    expect(opening.totalAssets.amount.toString()).toBe('700000');
  });
});

describe('the ratios read the statements rather than re-deriving them', () => {
  it('every position input IS the figure the Balance Sheet published', async () => {
    const { closing, opening, inputs } = await reportFor(RETAIL_CHART);
    expect(inputs.totalAssets.toString()).toBe(closing.totalAssets.amount.toString());
    expect(inputs.totalLiabilities.toString()).toBe(closing.totalLiabilities.amount.toString());
    expect(inputs.totalEquity.toString()).toBe(closing.totalEquity.amount.toString());
    expect(inputs.currentAssets.toString()).toBe(closing.currentAssets.total.amount.toString());
    expect(inputs.currentLiabilities.toString()).toBe(
      closing.currentLiabilities.total.amount.toString(),
    );
    expect(inputs.openingTotalAssets.toString()).toBe(opening.totalAssets.amount.toString());
    expect(inputs.openingTotalEquity.toString()).toBe(opening.totalEquity.amount.toString());
  });

  it('every earnings input IS the figure the Income Statement published', async () => {
    const { incomeStatement, inputs } = await reportFor(RETAIL_CHART);
    expect(inputs.netSales.toString()).toBe(incomeStatement.netSales.amount.toString());
    expect(inputs.grossProfit.toString()).toBe(incomeStatement.grossProfit.amount.toString());
    expect(inputs.netIncome.toString()).toBe(incomeStatement.netIncome.amount.toString());
    expect(inputs.costOfGoodsSold.toString()).toBe(
      incomeStatement.costOfGoodsSold.total.amount.toString(),
    );
  });

  it('the role figures are picked off the statement lines, netted as the statement nets them', async () => {
    const { inputs } = await reportFor(RETAIL_CHART);
    expect(inputs.receivables.toString()).toBe('120000');
    expect(inputs.openingReceivables.toString()).toBe('80000');
    expect(inputs.inventory.toString()).toBe('80000');
    expect(inputs.openingInventory.toString()).toBe('60000');
    expect(inputs.prepaidExpenses.toString()).toBe('20000');
  });

  it('gross margin agrees with the Income Statement own margin, to the last place', async () => {
    // The one ratio the Income Statement also computes. This module divides
    // the two published figures itself, so that a NEGATIVE net sales is
    // refused rather than reported — and that freedom is only safe if the
    // ordinary case still agrees exactly.
    const { incomeStatement, report } = await reportFor(RETAIL_CHART);
    expect(incomeStatement.grossProfitMargin).not.toBeNull();
    expect(value(report, 'GROSS_PROFIT_MARGIN').value!.toString()).toBe(
      incomeStatement.grossProfitMargin!.toDecimalPlaces(1).toString(),
    );
  });
});

describe('the eleven, against these books', () => {
  it.each([
    ['CURRENT_RATIO', '2.5'],
    ['QUICK_RATIO', '2'],
    ['RETURN_ON_ASSETS', '20'],
    ['RETURN_ON_EQUITY', '34.8'],
    ['GROSS_PROFIT_MARGIN', '40'],
    ['DEBT_RATIO', '0.4'],
    ['DEBT_TO_EQUITY', '0.67'],
    ['INVENTORY_TURNOVER', '8.57'],
    ['INVENTORY_PERIOD', '42.6'],
    ['RECEIVABLES_TURNOVER', '10'],
    ['AVERAGE_COLLECTION_PERIOD', '36.5'],
  ])('%s is %s', async (key, expected) => {
    const { report } = await reportFor(RETAIL_CHART);
    expect(value(report, key as RatioKey).value?.toString()).toBe(expected);
  });

  it('all eleven present, because all five parts are there', async () => {
    const { report } = await reportFor(RETAIL_CHART);
    expect(report.ratios.filter((ratio) => ratio.presented)).toHaveLength(11);
  });
});

describe('a service business — this product own chart today', () => {
  it('carries no stock account at all, which is not the same as carrying an empty one', async () => {
    const { inputs } = await reportFor(SERVICE_CHART);
    expect(inputs.inventoryTracked).toBe(false);
    expect(inputs.inventory.toString()).toBe('0');
  });

  it('reports "no inventory is tracked" on both stock ratios, and nine ratios otherwise', async () => {
    const { report } = await reportFor(SERVICE_CHART);
    expect(value(report, 'INVENTORY_TURNOVER').unavailable?.code).toBe('NO_INVENTORY_TRACKED');
    expect(value(report, 'INVENTORY_PERIOD').unavailable?.code).toBe('NO_INVENTORY_TRACKED');
    expect(value(report, 'INVENTORY_TURNOVER').unavailable?.label).toBe('no inventory is tracked');
    expect(report.ratios.filter((ratio) => ratio.presented)).toHaveLength(9);
  });

  it('the quick ratio is unaffected by there being no stock line to deduct', async () => {
    // 500,000 current assets (bank absorbed the stock) − 0 − 20,000 = 480,000
    // over 200,000 = 2.40. The point is that a missing INVENTORY role
    // deducts nothing rather than throwing or defaulting.
    const { report } = await reportFor(SERVICE_CHART);
    expect(value(report, 'QUICK_RATIO').value?.toString()).toBe('2.4');
  });
});

describe('the loan split the Balance Sheet could not make', () => {
  it('leaves the whole loan long-term, which makes the current ratio the optimistic one', async () => {
    const { closing } = await reportFor(RETAIL_CHART);
    expect(closing.loans.available).toBe(false);
    expect(closing.currentLiabilities.total.amount.toString()).toBe('200000');
    // The Balance Sheet says so in words. The ratio inherits the figure and
    // therefore the caveat; nothing here silently improves on it.
    expect(closing.loans.note).toContain('current ratio computed from them is overstated');
  });
});

describe('the wire contract', () => {
  it('ships a value and a display together, or neither, and never a bare number', async () => {
    const { report } = await reportFor(SERVICE_CHART);
    const dto = toRatioReportDto(report);
    expect(dto.ratios).toHaveLength(11);
    for (const ratio of dto.ratios) {
      expect(ratio.value === null).toBe(ratio.display === null);
      expect(ratio.value === null).toBe(ratio.unavailable !== null);
      expect(ratio.limitation.length).toBeGreaterThan(0);
      expect(ratio.formula.length).toBeGreaterThan(0);
      expect(ratio.inputs.length).toBeGreaterThan(0);
    }
  });

  it('formats each unit the way that unit reads', async () => {
    const dto = toRatioReportDto((await reportFor(RETAIL_CHART)).report);
    const display = (key: RatioKey) => dto.ratios.find((r) => r.key === key)?.display;
    expect(display('CURRENT_RATIO')).toBe('2.50');
    expect(display('RETURN_ON_ASSETS')).toBe('20.0%');
    expect(display('INVENTORY_TURNOVER')).toBe('8.57 times');
    expect(display('AVERAGE_COLLECTION_PERIOD')).toBe('36.5 days');
  });

  it('presents an input figure the way every financial statement presents one', async () => {
    const dto = toRatioReportDto((await reportFor(RETAIL_CHART)).report);
    const current = dto.ratios.find((r) => r.key === 'CURRENT_RATIO')!;
    expect(current.inputs[0]?.value).toBe('500000.00');
    expect(current.inputs[0]?.display).toBe('500000.00');
    expect(current.inputs[0]?.moment).toBe('CLOSING');
    expect(current.inputs[0]?.source).toBe('BALANCE_SHEET');
  });

  it('ships both endpoints of every average (FR-165)', async () => {
    const dto = toRatioReportDto((await reportFor(RETAIL_CHART)).report);
    const roa = dto.ratios.find((r) => r.key === 'RETURN_ON_ASSETS')!;
    const averaged = roa.inputs.find((input) => input.endpoints !== null)!;
    expect(averaged.endpoints!.opening).toBe('700000.00');
    expect(averaged.endpoints!.closing).toBe('900000.00');
  });
});

describe('the service refuses a period it cannot report on', () => {
  it('a start date after the end date is refused, by name', async () => {
    const { deps } = makeFakeLedger(RETAIL_CHART, OPENING_AS_OF);
    const service = new RatioServiceImpl(
      deps.accounts,
      deps.founders,
      deps.balances,
      deps.journalLines,
      unavailableLoanSplitProvider,
    );
    await expect(
      service.getRatios({ startDate: PERIOD_END, endDate: PERIOD_START }),
    ).rejects.toThrow('The start date comes after the end date');
  });

  it('produces the same eleven ratios end to end as the pieces do', async () => {
    const { deps } = makeFakeLedger(RETAIL_CHART, OPENING_AS_OF);
    const service = new RatioServiceImpl(
      deps.accounts,
      deps.founders,
      deps.balances,
      deps.journalLines,
      unavailableLoanSplitProvider,
    );
    const report = await service.getRatios({ startDate: PERIOD_START, endDate: PERIOD_END });
    expect(report.ratios).toHaveLength(11);
    expect(report.basis).toBe('ACCRUAL');
    expect(value(report, 'CURRENT_RATIO').value?.toString()).toBe('2.5');
    // FR-165's opening endpoint is the instant before the period, not the
    // day before — an off-by-one here would silently drop a day of postings
    // out of every average.
    expect(report.openingAsOf.toISOString()).toBe('2025-12-31T23:59:59.999Z');
  });
});

describe('FR-163 — the trend steps by the period own length', () => {
  it('a single month steps a month at a time', () => {
    const period = {
      startDate: new Date('2026-09-01T00:00:00.000Z'),
      endDate: new Date('2026-09-30T23:59:59.999Z'),
    };
    expect(monthSpanOf(period.startDate, period.endDate)).toBe(1);
    const back = shiftPeriodByMonths(period, -1);
    expect(back.startDate.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    expect(back.endDate.toISOString()).toBe('2026-08-31T23:59:59.999Z');
  });

  it('a year steps a year at a time', () => {
    expect(monthSpanOf(PERIOD_START, PERIOD_END)).toBe(12);
    const back = shiftPeriodByMonths({ startDate: PERIOD_START, endDate: PERIOD_END }, -12);
    expect(back.startDate.toISOString()).toBe('2025-01-01T00:00:00.000Z');
    expect(back.endDate.toISOString()).toBe('2025-12-31T23:59:59.999Z');
  });

  it('a month-end never walks back into a month that does not have that day', () => {
    // 31 March back one month is 28 February in 2026, not "31 February"
    // silently rolling forward into March and losing four weeks.
    const period = {
      startDate: new Date('2026-03-01T00:00:00.000Z'),
      endDate: new Date('2026-03-31T23:59:59.999Z'),
    };
    const back = shiftPeriodByMonths(period, -1);
    expect(back.endDate.toISOString()).toBe('2026-02-28T23:59:59.999Z');
  });

  it('produces twelve points, oldest first, each with all eleven ratios', async () => {
    const { deps } = makeFakeLedger(RETAIL_CHART, OPENING_AS_OF);
    const service = new RatioServiceImpl(
      deps.accounts,
      deps.founders,
      deps.balances,
      deps.journalLines,
      unavailableLoanSplitProvider,
    );
    const trend = await service.getRatioTrend({
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T23:59:59.999Z'),
    });
    expect(trend.points).toHaveLength(12);
    expect(trend.points[0]!.label).toBe('Jan 2026');
    expect(trend.points[11]!.label).toBe('Dec 2026');
    for (const point of trend.points) {
      expect(point.values).toHaveLength(11);
      for (const entry of point.values) {
        // A point with no figure still says which kind of "no figure" it
        // is, so a gap in a line is never a mystery.
        expect(entry.value === null).toBe(entry.unavailableLabel !== null);
      }
    }
  });

  it('refuses an unreasonable number of periods rather than melting the database', async () => {
    const { deps } = makeFakeLedger(RETAIL_CHART, OPENING_AS_OF);
    const service = new RatioServiceImpl(
      deps.accounts,
      deps.founders,
      deps.balances,
      deps.journalLines,
      unavailableLoanSplitProvider,
    );
    await expect(
      service.getRatioTrend({ startDate: PERIOD_START, endDate: PERIOD_END, periods: 500 }),
    ).rejects.toThrow('between 1 and 24');
  });
});
