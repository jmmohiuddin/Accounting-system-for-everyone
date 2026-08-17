import { Prisma, type JournalEntryType } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { toBalanceSheetDto } from '../../../src/api-contracts/report.js';
import { eventBus } from '../../../src/events/event-bus.js';
import { generateId } from '../../../src/lib/id.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { ReportServiceImpl } from '../../../src/services/report-service/report.service.js';
import { unavailableLoanSplitProvider } from '../../../src/services/report-service/statement-support.js';
import type {
  BalanceSheetSection,
  IncomeStatementSection,
  LoanSplitProvider,
} from '../../../src/services/report-service/types.js';
import {
  checkDeferredConstraintsNow,
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * THE SCENARIO TEST FOR THE PRIMARY FINANCIAL STATEMENTS (rule R-07: no
 * report ships without a scenario test with hand-computed expected
 * figures).
 *
 * It builds one small but COMPLETE set of books — two owners, two months,
 * capital, revenue, a sales return, a discount, operating and
 * non-operating costs, an asset with its contra, an adjusting entry, a
 * loan, an accrued bill, an allocation of earnings to owners and a
 * withdrawal — and then checks every figure on all four statements against
 * a number worked out by hand below, not against whatever the code
 * happens to produce.
 *
 * ── THE BOOKS ──────────────────────────────────────────────────────────
 *
 * JULY 2026 (the comparative period)
 *   07-05  Capital — Maruf            Dr 1100 Bank 200,000  Cr 3100 200,000
 *   07-10  Capital — Mohiuddin        Dr 1100 Bank 100,000  Cr 3200 100,000
 *   07-20  Project revenue             Dr 1100 Bank  80,000  Cr 4100  80,000
 *   07-25  Facilities paid             Dr 6100       30,000  Cr 1100  30,000
 *
 * AUGUST 2026, 1st–15th (the reporting period)
 *   08-03  Project revenue             Dr 1100 Bank 120,000  Cr 4100 120,000
 *   08-04  Sales return refunded       Dr 4910       10,000  Cr 1100  10,000
 *   08-05  Discount refunded           Dr 4900        5,000  Cr 1100   5,000
 *   08-06  Facilities paid             Dr 6100       20,000  Cr 1100  20,000
 *   08-07  Marketing paid              Dr 6300       15,000  Cr 1100  15,000
 *   08-08  Interest expense paid       Dr 6250        2,000  Cr 1100   2,000
 *   08-09  Interest income received    Dr 1100 Bank   3,000  Cr 7300   3,000
 *   08-10  Equipment bought            Dr 1500       60,000  Cr 1100  60,000
 *   08-11  Depreciation  [ADJUSTING]   Dr 6700        5,000  Cr 1550   5,000
 *   08-12  Loan from a founder         Dr 1100 Bank  50,000  Cr 2500  50,000
 *   08-13  Vendor bill accrued         Dr 6400        8,000  Cr 2100   8,000
 *   08-14  Earnings allocated to owners
 *                                      Dr 3300       50,000  Cr 3110  25,000
 *                                                            Cr 3210  25,000
 *   08-15  Maruf withdraws profit      Dr 3110       12,000  Cr 1100  12,000
 *
 * 1550 Accumulated Depreciation comes from the SEED: M12 binds it to the
 * ACCUMULATED_DEPRECIATION role as a contra of 1500, so contra netting
 * (AC-030) is exercised here against the account a real installation has.
 *
 * ── THE HAND-COMPUTED ANSWERS ──────────────────────────────────────────
 *
 * BANK / MONEY LOCATION at 15 Aug
 *   July:   200,000 + 100,000 + 80,000 − 30,000                = 350,000
 *   August: +120,000 −10,000 −5,000 −20,000 −15,000 −2,000
 *           +3,000 −60,000 +50,000 −12,000                     =  49,000
 *                                                       TOTAL  = 399,000
 *
 * INCOME STATEMENT, 1–15 August (July comparative in brackets)
 *   Gross sales                    120,000   [ 80,000]
 *   less sales returns              10,000   [      0]
 *   less sales discounts             5,000   [      0]
 *   NET SALES                      105,000   [ 80,000]
 *   Cost of goods sold                   0   [      0]  (no inventory engine)
 *   GROSS PROFIT                   105,000   [ 80,000]   margin 100.00%
 *   Operating expenses              48,000   [ 30,000]
 *     6100 Facilities  20,000 [30,000] · 6300 Marketing 15,000
 *     6400 Professional 8,000 · 6700 Depreciation 5,000
 *   OPERATING INCOME                57,000   [ 50,000]
 *   Other income (7300)              3,000   [      0]
 *   Other expenses (6250)            2,000   [      0]
 *   INCOME BEFORE TAX               58,000   [ 50,000]
 *   Income tax expense                   0   [      0]  (no tax module — RS-12)
 *   NET INCOME                      58,000   [ 50,000]   variance +8,000
 *
 * STATEMENT OF RETAINED EARNINGS, 1–15 August
 *   Beginning (at 31 July)   0 + 0 + 0 + 80,000 − 30,000       =  50,000
 *   + Net income                                                =  58,000
 *   − Distributions (Maruf's withdrawal)                        =  12,000
 *   = ENDING                                                    =  96,000
 *   and the ledger agrees: 3300 (50,000) + 3110 13,000 + 3210 25,000
 *                        + unclosed earnings 108,000            =  96,000
 *   Per owner — Maruf:      0 + 25,000 − 12,000 = 13,000
 *               Mohiuddin:  0 + 25,000 −      0 = 25,000
 *
 * BALANCE SHEET at 15 August
 *   Current assets      1100 Bank                     399,000
 *   Non-current assets  1500 Equipment 60,000
 *                       less 1550 Accum. dep. (5,000)  55,000
 *   TOTAL ASSETS                                      454,000
 *
 *   Current liabilities 2100 Accounts payable           8,000
 *                       loan current portion                0  (split unavailable)
 *   Long-term           loan long-term portion         50,000  (whole balance)
 *   TOTAL LIABILITIES                                  58,000
 *
 *   Equity  3100 200,000 · 3110 13,000 · 3200 100,000
 *           3210 25,000 · 3300 (50,000)
 *           earnings not yet closed 108,000
 *   TOTAL EQUITY                                      396,000
 *   TOTAL LIABILITIES + EQUITY                        454,000  = TOTAL ASSETS
 *
 * TRIAL BALANCE at 15 August
 *   Adjusted:   debits 604,000 = credits 604,000
 *   Unadjusted: debits 599,000 = credits 599,000  (the 5,000 depreciation
 *               adjusting entry and its contra both drop out)
 */

const JULY_START = new Date('2026-07-01T00:00:00.000Z');
const JULY_END = new Date('2026-07-31T23:59:59.999Z');
const AUGUST_START = new Date('2026-08-01T00:00:00.000Z');
const AUGUST_END = new Date('2026-08-15T23:59:59.999Z');

interface LineInput {
  code: string;
  debit?: string;
  credit?: string;
  onMoneyAccount?: boolean;
  founderId?: string;
}

/** Builds the books above and returns a ReportService scoped to the test
 * transaction. `loanSplit` defaults to the production default — the
 * provider that answers "I cannot tell you" (FR-151). */
async function buildBooks(
  tx: Prisma.TransactionClient,
  options: { loanSplit?: LoanSplitProvider } = {},
) {
  const { maruf, mohiuddin } = await getSeededFounders(tx);
  const money = await createTestMoneyAccount(tx, { name: 'Statements Test Bank' });
  const repos = txRepositories(tx);

  // AC-030: contra netting cannot be tested without a real contra account,
  // and Accumulated Depreciation is the archetype — an ASSET-typed account
  // deliberately carrying a credit balance, bound to the asset it reduces.
  //
  // This test used to CREATE that account itself, as `1590`, because the
  // seed shipped no contra account at all. M12 changed that: the seed now
  // ships `1550 Accumulated Depreciation`, contra of `1500`, because the
  // depreciation engine needs it bound to the ACCUMULATED_DEPRECIATION role
  // to post anything. `Account.systemRole` is UNIQUE, so a second account
  // claiming the same role is not a duplicate fixture — it is a constraint
  // violation, and it took all ten cases in this file down with it.
  //
  // So the account is READ rather than built. That is also the better test:
  // contra netting is now exercised against the account a real installation
  // actually has, instead of one that only ever existed inside this file.
  const accumulatedDepreciation = await getSeededAccount(tx, '1550');

  const codeToId = new Map<string, string>([
    [accumulatedDepreciation.code, accumulatedDepreciation.id],
  ]);
  async function accountId(code: string): Promise<string> {
    const cached = codeToId.get(code);
    if (cached) return cached;
    const account = await tx.account.findUniqueOrThrow({ where: { code } });
    codeToId.set(code, account.id);
    return account.id;
  }

  async function post(params: {
    date: string;
    entryType: JournalEntryType;
    isAdjusting?: boolean;
    lines: LineInput[];
  }): Promise<void> {
    const entry = await tx.journalEntry.create({
      data: {
        id: generateId(),
        entryType: params.entryType,
        entryDate: new Date(params.date),
        createdByFounderId: maruf.id,
        isAdjusting: params.isAdjusting ?? false,
      },
    });
    for (const line of params.lines) {
      await tx.journalLine.create({
        data: {
          id: generateId(),
          journalEntryId: entry.id,
          accountId: await accountId(line.code),
          debit: line.debit ?? '0',
          credit: line.credit ?? '0',
          ...(line.onMoneyAccount ? { moneyAccountId: money.id } : {}),
          ...(line.founderId ? { founderId: line.founderId } : {}),
        },
      });
    }
  }

  // ── July ──
  await post({
    date: '2026-07-05',
    entryType: 'CAPITAL_CONTRIBUTION',
    lines: [
      { code: '1100', debit: '200000', onMoneyAccount: true },
      { code: '3100', credit: '200000', founderId: maruf.id },
    ],
  });
  await post({
    date: '2026-07-10',
    entryType: 'CAPITAL_CONTRIBUTION',
    lines: [
      { code: '1100', debit: '100000', onMoneyAccount: true },
      { code: '3200', credit: '100000', founderId: mohiuddin.id },
    ],
  });
  await post({
    date: '2026-07-20',
    entryType: 'REVENUE',
    lines: [
      { code: '1100', debit: '80000', onMoneyAccount: true },
      { code: '4100', credit: '80000' },
    ],
  });
  await post({
    date: '2026-07-25',
    entryType: 'EXPENSE',
    lines: [
      { code: '6100', debit: '30000' },
      { code: '1100', credit: '30000', onMoneyAccount: true },
    ],
  });

  // ── August 1–15 ──
  await post({
    date: '2026-08-03',
    entryType: 'REVENUE',
    lines: [
      { code: '1100', debit: '120000', onMoneyAccount: true },
      { code: '4100', credit: '120000' },
    ],
  });
  await post({
    date: '2026-08-04',
    entryType: 'REVENUE',
    lines: [
      { code: '4910', debit: '10000' },
      { code: '1100', credit: '10000', onMoneyAccount: true },
    ],
  });
  await post({
    date: '2026-08-05',
    entryType: 'REVENUE',
    lines: [
      { code: '4900', debit: '5000' },
      { code: '1100', credit: '5000', onMoneyAccount: true },
    ],
  });
  await post({
    date: '2026-08-06',
    entryType: 'EXPENSE',
    lines: [
      { code: '6100', debit: '20000' },
      { code: '1100', credit: '20000', onMoneyAccount: true },
    ],
  });
  await post({
    date: '2026-08-07',
    entryType: 'EXPENSE',
    lines: [
      { code: '6300', debit: '15000' },
      { code: '1100', credit: '15000', onMoneyAccount: true },
    ],
  });
  await post({
    date: '2026-08-08',
    entryType: 'EXPENSE',
    lines: [
      { code: '6250', debit: '2000' },
      { code: '1100', credit: '2000', onMoneyAccount: true },
    ],
  });
  await post({
    date: '2026-08-09',
    entryType: 'REVENUE',
    lines: [
      { code: '1100', debit: '3000', onMoneyAccount: true },
      { code: '7300', credit: '3000' },
    ],
  });
  await post({
    date: '2026-08-10',
    entryType: 'ASSET_CONVERSION',
    lines: [
      { code: '1500', debit: '60000' },
      { code: '1100', credit: '60000', onMoneyAccount: true },
    ],
  });
  await post({
    date: '2026-08-11',
    entryType: 'EXPENSE',
    isAdjusting: true,
    lines: [
      { code: '6700', debit: '5000' },
      { code: '1550', credit: '5000' },
    ],
  });
  await post({
    date: '2026-08-12',
    entryType: 'FOUNDER_LOAN',
    lines: [
      { code: '1100', debit: '50000', onMoneyAccount: true },
      { code: '2500', credit: '50000' },
    ],
  });
  await post({
    date: '2026-08-13',
    entryType: 'EXPENSE',
    lines: [
      { code: '6400', debit: '8000' },
      { code: '2100', credit: '8000' },
    ],
  });
  // FR-142 step 4's shape: debit Retained Earnings, credit each owner's
  // share. Both accounts sit inside the retained-earnings block, so this
  // moves earnings BETWEEN owners' pockets without changing the block —
  // which is exactly why the roll-forward below still ties out.
  await post({
    date: '2026-08-14',
    entryType: 'FORMAL_EQUITY_ADJUSTMENT',
    lines: [
      { code: '3300', debit: '50000' },
      { code: '3110', credit: '25000', founderId: maruf.id },
      { code: '3210', credit: '25000', founderId: mohiuddin.id },
    ],
  });
  await post({
    date: '2026-08-15',
    entryType: 'PROFIT_WITHDRAWAL',
    lines: [
      { code: '3110', debit: '12000', founderId: maruf.id },
      { code: '1100', credit: '12000', onMoneyAccount: true },
    ],
  });

  await checkDeferredConstraintsNow(tx);

  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  const reports = new ReportServiceImpl(
    repos.accounts,
    repos.accountResolver,
    repos.founders,
    repos.reports,
    balances,
    eventBus,
    repos.journalLines,
    // Defaults to the production default — the provider that answers "I
    // cannot tell you" (FR-151).
    options.loanSplit ?? unavailableLoanSplitProvider,
  );

  return { reports, maruf, mohiuddin, money };
}

function bsLine(section: BalanceSheetSection, code: string) {
  return section.lines.find((line) => line.accountCode === code);
}

function isLine(section: IncomeStatementSection, code: string) {
  return section.lines.find((line) => line.accountCode === code);
}

const AUGUST_PERIOD = {
  startDate: AUGUST_START,
  endDate: AUGUST_END,
  comparativeStartDate: JULY_START,
  comparativeEndDate: JULY_END,
};

describe.runIf(dbAvailable)('Financial statements — full scenario (M16, FR-150…FR-158)', () => {
  it('Trial Balance: balances at a date, states its verdict, flags the abnormal balance only', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const tb = await reports.getTrialBalance({ asOf: AUGUST_END });

      expect(tb.totalDebit.toFixed(2)).toBe('604000.00');
      expect(tb.totalCredit.toFixed(2)).toBe('604000.00');
      expect(tb.balanced).toBe(true);
      expect(tb.verdict).toContain('Balanced');
      expect(tb.scope).toBe('ADJUSTED');

      const byCode = new Map(tb.lines.map((line) => [line.accountCode, line]));
      expect(byCode.get('1100')?.debitBalance.toFixed(2)).toBe('399000.00');
      expect(byCode.get('4100')?.creditBalance.toFixed(2)).toBe('200000.00');

      // FR-62: 3300 Retained Earnings was debited 50,000 to allocate
      // earnings that have not been closed into it yet, so it genuinely
      // sits on the wrong side. Flagged, with the explanation for its type.
      const retainedEarnings = byCode.get('3300');
      expect(retainedEarnings?.debitBalance.toFixed(2)).toBe('50000.00');
      expect(retainedEarnings?.isAbnormal).toBe(true);
      expect(retainedEarnings?.abnormalExplanation).toContain('normally holds a credit balance');

      // Contra accounts carry the opposite side BY DESIGN and must NOT be
      // flagged — a badge on Accumulated Depreciation every single month
      // trains the reader to ignore the badge.
      expect(byCode.get('1550')?.isAbnormal).toBe(false);
      expect(byCode.get('4910')?.isAbnormal).toBe(false);
      expect(byCode.get('4900')?.isAbnormal).toBe(false);

      // FR-63 / AC-078 — the honesty section travels with the report.
      expect(tb.limitations.cannotCatch).toHaveLength(3);
      expect(tb.limitations.summary).toContain('not evidence that the books are correct');

      // §16.6: basis, date, generation time.
      expect(tb.header.basis).toBe('ACCRUAL');
      expect(tb.header.asOf).toEqual(AUGUST_END);
      expect(tb.header.generatedAt).toBeInstanceOf(Date);
    });
  });

  it('Trial Balance: the Unadjusted view drops the adjusting entry and still balances (FR-61, AC-079)', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const unadjusted = await reports.getTrialBalance({
        asOf: AUGUST_END,
        scope: 'UNADJUSTED',
      });

      // 604,000 less the 5,000 depreciation adjusting entry on both sides.
      expect(unadjusted.totalDebit.toFixed(2)).toBe('599000.00');
      expect(unadjusted.totalCredit.toFixed(2)).toBe('599000.00');
      expect(unadjusted.balanced).toBe(true);
      expect(unadjusted.scope).toBe('UNADJUSTED');

      const codes = unadjusted.lines.map((line) => line.accountCode);
      expect(codes).not.toContain('6700');
      expect(codes).not.toContain('1550');
    });
  });

  it('Trial Balance: as-of slices, so the same books read differently at July month-end (FR-60, AUD-28)', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const july = await reports.getTrialBalance({ asOf: JULY_END });

      // At 31 July only the four July entries exist:
      //   debits  1100 350,000 + 6100 30,000            = 380,000
      //   credits 3100 200,000 + 3200 100,000 + 4100 80,000 = 380,000
      expect(july.totalDebit.toFixed(2)).toBe('380000.00');
      expect(july.totalCredit.toFixed(2)).toBe('380000.00');
      expect(july.balanced).toBe(true);
      expect(july.lines.map((line) => line.accountCode)).not.toContain('2500');
    });
  });

  it('Income Statement: every AC-158 subtotal, on NET sales, with the July comparative', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const is = await reports.getIncomeStatement(AUGUST_PERIOD);

      expect(is.revenue.total.amount.toFixed(2)).toBe('120000.00');
      expect(is.revenue.total.comparativeAmount?.toFixed(2)).toBe('80000.00');
      expect(isLine(is.revenue, '4100')?.figure.amount.toFixed(2)).toBe('120000.00');

      // Deductions are reported as the magnitude deducted, not as the raw
      // negative balance of a credit-normal account.
      expect(is.salesReturns.amount.toFixed(2)).toBe('10000.00');
      expect(is.salesDiscounts.amount.toFixed(2)).toBe('5000.00');
      expect(is.netSales.amount.toFixed(2)).toBe('105000.00');
      expect(is.netSales.comparativeAmount?.toFixed(2)).toBe('80000.00');

      // No inventory engine exists, so COGS is structurally zero and the
      // statement says so in one line instead of rendering an empty
      // section (FR-152).
      expect(is.costOfGoodsSold.lines).toHaveLength(0);
      expect(is.costOfGoodsSold.total.amount.toFixed(2)).toBe('0.00');
      expect(is.cogsNote).toContain('gross profit equals net sales');

      expect(is.grossProfit.amount.toFixed(2)).toBe('105000.00');
      // AC-172: margin on NET sales. 105,000 / 105,000 = 100.00%.
      expect(is.grossProfitMargin?.toFixed(2)).toBe('100.00');

      expect(is.operatingExpenses.total.amount.toFixed(2)).toBe('48000.00');
      expect(is.operatingExpenses.total.comparativeAmount?.toFixed(2)).toBe('30000.00');
      expect(isLine(is.operatingExpenses, '6700')?.figure.amount.toFixed(2)).toBe('5000.00');
      expect(is.operatingIncome.amount.toFixed(2)).toBe('57000.00');

      // 6250 Interest Expense is NON_OPERATING in the chart, so it belongs
      // below operating income, not in operating expenses (AC-161).
      expect(isLine(is.operatingExpenses, '6250')).toBeUndefined();
      expect(isLine(is.otherExpenses, '6250')?.figure.amount.toFixed(2)).toBe('2000.00');
      expect(is.otherIncome.total.amount.toFixed(2)).toBe('3000.00');
      expect(is.otherExpenses.total.amount.toFixed(2)).toBe('2000.00');

      expect(is.incomeBeforeTax.amount.toFixed(2)).toBe('58000.00');
      // RS-12: the line exists whether or not a tax module is enabled.
      expect(is.incomeTaxExpense.amount.toFixed(2)).toBe('0.00');
      expect(is.incomeTaxNote).toContain('whether or not a tax module is enabled');

      expect(is.netIncome.amount.toFixed(2)).toBe('58000.00');
      expect(is.netIncome.comparativeAmount?.toFixed(2)).toBe('50000.00');
      expect(is.netIncome.variance?.toFixed(2)).toBe('8000.00');

      expect(is.header.periodStart).toEqual(AUGUST_START);
      expect(is.header.periodEnd).toEqual(AUGUST_END);
    });
  });

  it('Statement of Retained Earnings: F-10 rolls forward exactly, per owner and company-wide', async () => {
    await withRollback(async (tx) => {
      const { reports, maruf, mohiuddin } = await buildBooks(tx);
      const sre = await reports.getStatementOfRetainedEarnings(AUGUST_PERIOD);

      expect(sre.beginningRetainedEarnings.amount.toFixed(2)).toBe('50000.00');
      expect(sre.netIncome.amount.toFixed(2)).toBe('58000.00');
      expect(sre.distributions.amount.toFixed(2)).toBe('12000.00');
      expect(sre.endingRetainedEarnings.amount.toFixed(2)).toBe('96000.00');
      // 50,000 + 58,000 − 12,000 = 96,000, with nothing left over.
      expect(sre.otherMovements.amount.toFixed(2)).toBe('0.00');
      expect(sre.rollForwardTiesOut).toBe(true);
      expect(sre.formula).toContain('50000.00');
      expect(sre.formula).toContain('96000.00');

      const marufLine = sre.owners.find((owner) => owner.founderId === maruf.id);
      expect(marufLine?.beginningBalance.amount.toFixed(2)).toBe('0.00');
      expect(marufLine?.earningsAllocated.amount.toFixed(2)).toBe('25000.00');
      expect(marufLine?.distributions.amount.toFixed(2)).toBe('12000.00');
      expect(marufLine?.endingBalance.amount.toFixed(2)).toBe('13000.00');
      expect(marufLine?.otherMovements.amount.toFixed(2)).toBe('0.00');

      const mohiuddinLine = sre.owners.find((owner) => owner.founderId === mohiuddin.id);
      expect(mohiuddinLine?.earningsAllocated.amount.toFixed(2)).toBe('25000.00');
      expect(mohiuddinLine?.distributions.amount.toFixed(2)).toBe('0.00');
      expect(mohiuddinLine?.endingBalance.amount.toFixed(2)).toBe('25000.00');

      // AC-165: presented as the bridge, naming both neighbours.
      expect(sre.bridge.fromStatement).toBe('INCOME_STATEMENT');
      expect(sre.bridge.toStatement).toBe('BALANCE_SHEET');
      expect(sre.bridge.netIncomeConsumed.toFixed(2)).toBe('58000.00');
      expect(sre.bridge.retainedEarningsProduced.toFixed(2)).toBe('96000.00');
      // AC-166's two explanations.
      expect(sre.notes).toHaveLength(2);
      expect(sre.notes[0]).toContain('not an expense');
      expect(sre.notes[1]).toContain('not cash');
    });
  });

  it('Balance Sheet: sections, contra netting, and a footer that asserts the equation (FR-150, INV-02)', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const bs = await reports.getBalanceSheet({ asOf: AUGUST_END, comparativeAsOf: JULY_END });

      expect(bs.currentAssets.total.amount.toFixed(2)).toBe('399000.00');
      expect(bsLine(bs.currentAssets, '1100')?.figure.amount.toFixed(2)).toBe('399000.00');
      expect(bsLine(bs.currentAssets, '1100')?.figure.comparativeAmount?.toFixed(2)).toBe(
        '350000.00',
      );
      expect(bsLine(bs.currentAssets, '1100')?.figure.variance?.toFixed(2)).toBe('49000.00');

      // AC-030: 60,000 of equipment less 5,000 of accumulated depreciation
      // is presented as ONE net line of 55,000, with the contra shown under
      // it rather than as a separate account elsewhere.
      const equipment = bsLine(bs.nonCurrentAssets, '1500');
      expect(equipment?.grossFigure.amount.toFixed(2)).toBe('60000.00');
      expect(equipment?.figure.amount.toFixed(2)).toBe('55000.00');
      expect(equipment?.contraLines).toHaveLength(1);
      expect(equipment?.contraLines[0]?.accountCode).toBe('1550');
      expect(equipment?.contraLines[0]?.figure.amount.toFixed(2)).toBe('-5000.00');
      expect(bsLine(bs.nonCurrentAssets, '1550')).toBeUndefined();
      expect(bs.nonCurrentAssets.total.amount.toFixed(2)).toBe('55000.00');

      expect(bs.totalAssets.amount.toFixed(2)).toBe('454000.00');
      expect(bs.currentLiabilities.total.amount.toFixed(2)).toBe('8000.00');
      expect(bs.longTermLiabilities.total.amount.toFixed(2)).toBe('50000.00');
      expect(bs.totalLiabilities.amount.toFixed(2)).toBe('58000.00');

      expect(bsLine(bs.equity, '3300')?.figure.amount.toFixed(2)).toBe('-50000.00');
      const unclosed = bs.equity.lines.find((line) => line.placement === 'DERIVED');
      expect(unclosed?.figure.amount.toFixed(2)).toBe('108000.00');
      expect(bs.totalEquity.amount.toFixed(2)).toBe('396000.00');
      expect(bs.retainedEarningsBlock.amount.toFixed(2)).toBe('96000.00');
      expect(bs.totalLiabilitiesAndEquity.amount.toFixed(2)).toBe('454000.00');

      // The footer ASSERTS it — §16.6's requirement in as many words.
      expect(bs.equation.agrees).toBe(true);
      expect(bs.equation.difference.toFixed(2)).toBe('0.00');
      expect(bs.equation.verdict).toContain('Balances');
      expect(bs.equation.verdict).toContain('454000.00');

      // INV-10.
      expect(bs.cashTieOut.agrees).toBe(true);
      expect(bs.cashTieOut.left.toFixed(2)).toBe('399000.00');
      expect(bs.cashTieOut.right.toFixed(2)).toBe('399000.00');
    });
  });

  it('Balance Sheet: an unavailable loan split says so and reports the whole balance as long-term (FR-151)', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const bs = await reports.getBalanceSheet({ asOf: AUGUST_END });

      expect(bs.loans.available).toBe(false);
      expect(bs.loans.total.amount.toFixed(2)).toBe('50000.00');
      expect(bs.loans.currentPortion.amount.toFixed(2)).toBe('0.00');
      expect(bs.loans.longTermPortion.amount.toFixed(2)).toBe('50000.00');
      // The point of the flag: a zero current portion that is UNKNOWN must
      // never read as a zero current portion that is KNOWN.
      expect(bs.loans.note).toContain('Treat the split as unknown rather than as zero');
      expect(bs.loans.note).toContain('current liabilities below are understated');

      // The loan is placed by the split, not by its own liquidityClass —
      // 2500 is CURRENT in the seeded chart and is nonetheless long-term
      // here, precisely because the register could not say otherwise.
      expect(bsLine(bs.currentLiabilities, '2500')).toBeUndefined();
      const longTerm = bs.longTermLiabilities.lines.find((line) => line.placement === 'LOAN_SPLIT');
      expect(longTerm?.figure.amount.toFixed(2)).toBe('50000.00');
    });
  });

  it('Balance Sheet: a real loan split is used for the split and the ledger for the total (FR-151)', async () => {
    await withRollback(async (tx) => {
      // Stands in for `loan-service`'s register, summed across loans: of the
      // 50,000 outstanding, 20,000 of principal falls due within twelve
      // months.
      const loanSplit: LoanSplitProvider = {
        async getLoanSplit() {
          return {
            currentPortion: new Prisma.Decimal('20000'),
            longTermPortion: new Prisma.Decimal('30000'),
          };
        },
      };
      const { reports } = await buildBooks(tx, { loanSplit });
      const bs = await reports.getBalanceSheet({ asOf: AUGUST_END });

      expect(bs.loans.available).toBe(true);
      expect(bs.loans.currentPortion.amount.toFixed(2)).toBe('20000.00');
      expect(bs.loans.longTermPortion.amount.toFixed(2)).toBe('30000.00');
      expect(bs.loans.note).toContain('within twelve months');

      // 8,000 of payables + 20,000 of loan now due within a year.
      expect(bs.currentLiabilities.total.amount.toFixed(2)).toBe('28000.00');
      expect(bs.longTermLiabilities.total.amount.toFixed(2)).toBe('30000.00');
      // Splitting a balance can never change a total.
      expect(bs.totalLiabilities.amount.toFixed(2)).toBe('58000.00');
      expect(bs.equation.agrees).toBe(true);
    });
  });

  it('Cross-statement tie-outs: net income and cash agree across all three statements (FR-158, §16.6)', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const statements = await reports.getFinancialStatements(AUGUST_PERIOD);

      expect(statements.incomeStatement.netIncome.amount.toFixed(2)).toBe('58000.00');
      expect(statements.statementOfRetainedEarnings.endingRetainedEarnings.amount.toFixed(2)).toBe(
        '96000.00',
      );
      expect(statements.balanceSheet.totalAssets.amount.toFixed(2)).toBe('454000.00');

      expect(statements.tieOuts.netIncome.agrees).toBe(true);
      expect(statements.tieOuts.equityMovement.agrees).toBe(true);
      expect(statements.tieOuts.equityMovement.left.toFixed(2)).toBe('96000.00');
      expect(statements.tieOuts.equityMovement.right.toFixed(2)).toBe('96000.00');
      expect(statements.tieOuts.cash.agrees).toBe(true);
      expect(statements.tieOuts.cash.left.toFixed(2)).toBe('399000.00');
      expect(statements.tieOuts.balanceSheet.agrees).toBe(true);
      expect(statements.tieOuts.allAgree).toBe(true);

      // The Balance Sheet defaults to the end of the period the other two
      // cover, which is what makes the tie-outs meaningful at all.
      expect(statements.balanceSheet.header.asOf).toEqual(AUGUST_END);
    });
  });

  it('RS-11 / GAC-11: negative figures cross the API in parentheses, from the backend', async () => {
    await withRollback(async (tx) => {
      const { reports } = await buildBooks(tx);
      const dto = toBalanceSheetDto(await reports.getBalanceSheet({ asOf: AUGUST_END }));

      const retainedEarnings = dto.equity.lines.find((line) => line.accountCode === '3300');
      // The machine-readable value stays a plain signed string; the
      // presentation form is what a financial statement prints.
      expect(retainedEarnings?.figure.value).toBe('-50000.00');
      expect(retainedEarnings?.figure.display).toBe('(50000.00)');

      const equipment = dto.nonCurrentAssets.lines.find((line) => line.accountCode === '1500');
      expect(equipment?.contraLines[0]?.figure.display).toBe('(5000.00)');
      expect(dto.totalAssets.display).toBe('454000.00');
    });
  });
});
