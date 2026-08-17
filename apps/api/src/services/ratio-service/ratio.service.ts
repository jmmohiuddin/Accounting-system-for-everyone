import type { Account } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import { buildBalanceSheet } from '../report-service/balance-sheet.js';
import { buildIncomeStatement } from '../report-service/income-statement.js';
import { loanRegisterSplitProvider } from '../report-service/loan-split-provider.js';
import type { StatementDataDeps } from '../report-service/statement-data.js';
import { instantBefore } from '../report-service/statement-support.js';
import type { BalanceSheetReport, LoanSplitProvider } from '../report-service/types.js';
import { extractRatioInputs } from './ratio-inputs.js';
import { buildRatioReport, displayOf } from './ratio-math.js';
import { RATIO_COPY } from './ratio-copy.js';
import type {
  RatioKey,
  RatioPeriodInput,
  RatioReport,
  RatioService,
  RatioTrendPoint,
  RatioTrendReport,
} from './types.js';

/**
 * Financial ratios (M17).
 *
 * ── This service fetches nothing it can ask a statement for ─────────────
 *
 * It calls `buildBalanceSheet` and `buildIncomeStatement` directly, exactly
 * as `financial-statements.ts` does, rather than going through
 * `ReportService`. Two reasons, and the second is the real one:
 *
 *   1. `ReportService` publishes a `report.generated` event per statement,
 *      and a ratio screen is one report, not three (or, on the trend
 *      endpoint, thirty-six).
 *   2. The statements must come from ONE ledger at ONE moment. Fetching
 *      them separately through a public API would let a posting land
 *      between the Income Statement and the Balance Sheet, and the return
 *      on assets would then divide one period's profit by a different
 *      period's assets — a ratio that is wrong in a way no tie-out on
 *      either statement can see.
 *
 * ── Rule A6 ─────────────────────────────────────────────────────────────
 *
 * Every division happens on this side of the wire, in `Prisma.Decimal`, and
 * the client receives a value or a reason. See `ratio-math.ts`.
 */
export class RatioServiceImpl implements RatioService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly founders: FounderRepository = founderRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    private readonly loanSplit: LoanSplitProvider = loanRegisterSplitProvider,
  ) {}

  private get statementDeps(): StatementDataDeps {
    return {
      accounts: this.accounts,
      founders: this.founders,
      balances: this.balances,
      journalLines: this.journalLines,
    };
  }

  async getRatios(input: RatioPeriodInput): Promise<RatioReport> {
    assertOrderedPeriod(input);

    const generatedAt = new Date();
    const openingAsOf = instantBefore(input.startDate);

    // One moment, one ledger: the three statements and the chart are all
    // read inside this single call before anything is divided.
    const [incomeStatement, closing, opening, accounts] = await Promise.all([
      buildIncomeStatement(
        this.statementDeps,
        { startDate: input.startDate, endDate: input.endDate },
        generatedAt,
      ),
      this.balanceSheetAt(input.endDate, generatedAt),
      this.balanceSheetAt(openingAsOf, generatedAt),
      this.chart(),
    ]);

    const inputs = extractRatioInputs({ closing, opening, incomeStatement, accounts });
    return buildRatioReport(inputs, input, openingAsOf, generatedAt);
  }

  /**
   * FR-163 — the same ratios over the last twelve periods, values only.
   *
   * Its own endpoint rather than part of `getRatios`, because it costs
   * roughly a dozen times as much: a client asks for the trend when a
   * reader wants it, and the ratio screen itself stays as fast as one
   * period's statements.
   *
   * The step is the period's own length in whole calendar months, so a
   * monthly period walks back month by month and an annual one walks back
   * year by year — "the last twelve periods", not "the last twelve months
   * regardless of what you asked for".
   */
  async getRatioTrend(input: RatioPeriodInput & { periods?: number }): Promise<RatioTrendReport> {
    assertOrderedPeriod(input);
    const periods = input.periods ?? 12;
    if (!Number.isInteger(periods) || periods < 1 || periods > 24) {
      throw new ValidationError(
        'The number of periods to show must be a whole number between 1 and 24. Beyond that ' +
          'the chart stops being readable and every extra point costs another set of ' +
          'statements to produce.',
      );
    }

    const generatedAt = new Date();
    const accounts = await this.chart();
    const step = monthSpanOf(input.startDate, input.endDate);

    // Consecutive periods share a boundary — one period's opening date is
    // the instant before the next one's start, which is the previous
    // period's end give or take a millisecond. Memoising by timestamp turns
    // roughly two Balance Sheets per period into roughly one.
    const balanceSheets = new Map<number, Promise<BalanceSheetReport>>();
    const balanceSheetAt = (asOf: Date): Promise<BalanceSheetReport> => {
      const key = asOf.getTime();
      const existing = balanceSheets.get(key);
      if (existing) return existing;
      const built = this.balanceSheetAt(asOf, generatedAt);
      balanceSheets.set(key, built);
      return built;
    };

    const points: RatioTrendPoint[] = [];
    // Oldest first, so a chart reads left to right with no reversal at the
    // far end of the wire.
    for (let back = periods - 1; back >= 0; back -= 1) {
      const period = shiftPeriodByMonths(input, -back * step);
      const openingAsOf = instantBefore(period.startDate);
      const [incomeStatement, closingSheet, openingSheet] = await Promise.all([
        buildIncomeStatement(this.statementDeps, period, generatedAt),
        balanceSheetAt(period.endDate),
        balanceSheetAt(openingAsOf),
      ]);

      const report = buildRatioReport(
        extractRatioInputs({
          closing: closingSheet,
          opening: openingSheet,
          incomeStatement,
          accounts,
        }),
        period,
        openingAsOf,
        generatedAt,
      );

      points.push({
        periodStart: period.startDate,
        periodEnd: period.endDate,
        label: monthLabel(period.endDate),
        values: report.ratios.map((ratio) => ({
          key: ratio.key as RatioKey,
          value: ratio.value,
          display: ratio.value === null ? null : displayOf(ratio.value, RATIO_COPY[ratio.key].unit),
          unavailableLabel: ratio.unavailable?.label ?? null,
        })),
      });
    }

    return { generatedAt, points };
  }

  private balanceSheetAt(asOf: Date, generatedAt: Date): Promise<BalanceSheetReport> {
    return buildBalanceSheet(this.statementDeps, this.loanSplit, { asOf }, generatedAt);
  }

  /** Archived accounts included, matching the statements: an account
   * retired from the pickers can still hold a balance, and the role index
   * has to see it. */
  private chart(): Promise<Account[]> {
    return this.accounts.findMany({ includeArchived: true });
  }
}

function assertOrderedPeriod(input: RatioPeriodInput): void {
  if (input.startDate > input.endDate) {
    throw new ValidationError('The start date comes after the end date. Swap the two.');
  }
}

/** Whole calendar months the period covers: one for a single month, three
 * for a quarter, twelve for a year — and at least one, so a period inside a
 * single month still steps. */
export function monthSpanOf(startDate: Date, endDate: Date): number {
  const months =
    (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
    (endDate.getUTCMonth() - startDate.getUTCMonth()) +
    1;
  return Math.max(1, months);
}

/**
 * The same period, shifted by whole calendar months.
 *
 * The end date is snapped back to the last instant of its own month when
 * the original end was the last instant of its month — otherwise a period
 * ending 31 March would walk back to 31 February, which JavaScript quietly
 * turns into 3 March and would drop four weeks out of the period without
 * failing anything.
 */
export function shiftPeriodByMonths(period: RatioPeriodInput, months: number): RatioPeriodInput {
  return {
    startDate: shiftMonths(period.startDate, months, false),
    endDate: shiftMonths(period.endDate, months, isLastInstantOfMonth(period.endDate)),
  };
}

function shiftMonths(date: Date, months: number, snapToMonthEnd: boolean): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  if (snapToMonthEnd) {
    // Day 0 of the following month is the last day of this one.
    return new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
  }
  const day = Math.min(date.getUTCDate(), daysInUtcMonth(year, month));
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
}

function daysInUtcMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function isLastInstantOfMonth(date: Date): boolean {
  const lastDay = daysInUtcMonth(date.getUTCFullYear(), date.getUTCMonth());
  return (
    date.getUTCDate() === lastDay &&
    date.getUTCHours() === 23 &&
    date.getUTCMinutes() === 59 &&
    date.getUTCSeconds() === 59
  );
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** The label a trend point carries. Composed here (A6) so a chart never has
 * to decide how to name a period. */
export function monthLabel(endDate: Date): string {
  return `${MONTH_NAMES[endDate.getUTCMonth()]} ${endDate.getUTCFullYear()}`;
}

export const ratioService = new RatioServiceImpl();
