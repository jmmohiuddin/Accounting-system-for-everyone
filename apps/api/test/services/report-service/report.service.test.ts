import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { ReportServiceImpl } from '../../../src/services/report-service/report.service.js';
import { eventBus } from '../../../src/events/event-bus.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

function buildReports(repos: ReturnType<typeof txRepositories>): ReportServiceImpl {
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  return new ReportServiceImpl(
    repos.accounts,
    repos.accountResolver,
    repos.founders,
    repos.reports,
    balances,
    eventBus,
    // Must be the TRANSACTION-scoped line repository, not the default
    // global one: the Unadjusted trial balance (FR-61) reads journal lines
    // directly, and a globally-scoped repository would read committed rows
    // this test's own uncommitted postings are invisible to — the same
    // reasoning txRepositories' own file comment gives for the resolver.
    repos.journalLines,
  );
}

describe.skipIf(!dbAvailable)('ReportServiceImpl (live database)', () => {
  it('getFounderEquityStatement raises NotFoundError, not a raw Prisma error, for an unknown founderId', async () => {
    await withRollback(async (tx) => {
      const reports = buildReports(txRepositories(tx));
      await expect(
        reports.getFounderEquityStatement('018f4d3a-0000-7000-8000-000000000000'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('getTrialBalance always balances (BR-01, system-wide)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const reports = buildReports(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '12345.67', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '12345.67', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const trialBalance = await reports.getTrialBalance();
      expect(trialBalance.balanced).toBe(true);
      expect(trialBalance.totalDebit.equals(trialBalance.totalCredit)).toBe(true);
    });
  });

  it('getFounderEquityStatement produces a correct running balance across contribution and return', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const reports = buildReports(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      // Relative before/after comparison, not an absolute entry count or
      // closing balance -- the real dev database this test runs against
      // (never a pristine fixture) already carries real capital
      // contribution/reversal entries from prior rounds' own live browser
      // verification sessions, the same "shared dev DB accumulates real
      // history" fact Trigger 8's own "independent counters" test and the
      // CF-02 rescoping both had to account for.
      const before = await reports.getFounderEquityStatement(maruf.id);

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '100000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);
      await posting.post({
        entryType: 'CAPITAL_RETURN',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: capitalAccount.id, debit: '30000.00', founderId: maruf.id },
          { accountId: bankGL.id, credit: '30000.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const after = await reports.getFounderEquityStatement(maruf.id);
      expect(after.capitalEntries).toHaveLength(before.capitalEntries.length + 2);
      expect(after.closingCapital.minus(before.closingCapital).toFixed(2)).toBe('70000.00');
    });
  });

  it('getProfitAndLoss classifies operating and non-operating correctly, excludes 3900, and ignores out-of-range activity', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const reports = buildReports(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenueAccount = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });
      const expenseAccount = await tx.account.findUniqueOrThrow({ where: { code: '6100' } });
      const interestIncomeAccount = await tx.account.findUniqueOrThrow({ where: { code: '7300' } });
      const clearingAccount = await tx.account.findUniqueOrThrow({ where: { code: '3900' } });

      // Deliberately far in the past -- isolates this test from the real
      // dev database's own accumulated history (see report.service.test.ts's
      // own before/after precedent above and balance-engine.service.test.ts's
      // identical reasoning for its period-movement test).
      const inRange = new Date('2021-03-10T00:00:00.000Z');
      const outOfRange = new Date('2021-04-10T00:00:00.000Z');
      const start = new Date('2021-03-01T00:00:00.000Z');
      const end = new Date('2021-03-31T23:59:59.999Z');

      await posting.post({
        entryType: 'REVENUE',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '10000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '10000.00' },
        ],
      });
      await posting.post({
        entryType: 'EXPENSE',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: expenseAccount.id, debit: '4000.00' },
          { accountId: bankGL.id, credit: '4000.00', moneyAccountId: bank.id },
        ],
      });
      await posting.post({
        entryType: 'REVENUE',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '500.00', moneyAccountId: bank.id },
          { accountId: interestIncomeAccount.id, credit: '500.00' },
        ],
      });
      // The sweep's own clearing leg -- must never surface in the report,
      // no matter how large its real balance is (founder decision
      // 2026-07-27).
      //
      // Posted as FORMAL_EQUITY_ADJUSTMENT, not REVENUE. 3900 is typed
      // EQUITY since `OTHER` was retired (TRD 4.3), which brings it under
      // Trigger 2 (the Equity Change Rule, BR-24) -- and BR-24 rejects a
      // REVENUE-typed entry touching an equity account outright. That is a
      // gain, not an obstacle: the clearing account is now protected from
      // ad-hoc postings by the database, and only the close (which posts
      // FORMAL_EQUITY_ADJUSTMENT) and a reopen (REVERSAL) can write to it.
      await posting.post({
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '999.00', moneyAccountId: bank.id },
          { accountId: clearingAccount.id, credit: '999.00' },
        ],
      });
      // Out of range -- must not affect any total below.
      await posting.post({
        entryType: 'REVENUE',
        entryDate: outOfRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '50000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '50000.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const pnl = await reports.getProfitAndLoss(start, end);

      expect(pnl.revenueLines).toEqual([
        { accountCode: '4100', accountName: revenueAccount.name, amount: expect.anything() },
      ]);
      expect(pnl.totalRevenue.toFixed(2)).toBe('10000.00');
      expect(pnl.expenseLines).toEqual([
        { accountCode: '6100', accountName: expenseAccount.name, amount: expect.anything() },
      ]);
      expect(pnl.totalExpense.toFixed(2)).toBe('4000.00');
      expect(pnl.operatingProfit.toFixed(2)).toBe('6000.00');
      expect(pnl.otherIncomeLines).toEqual([
        { accountCode: '7300', accountName: interestIncomeAccount.name, amount: expect.anything() },
      ]);
      expect(pnl.totalOtherIncome.toFixed(2)).toBe('500.00');
      expect(pnl.otherExpenseLines).toEqual([]);
      expect(pnl.totalOtherExpense.toFixed(2)).toBe('0.00');
      expect(pnl.netProfit.toFixed(2)).toBe('6500.00');

      const allLines = [
        ...pnl.revenueLines,
        ...pnl.expenseLines,
        ...pnl.otherIncomeLines,
        ...pnl.otherExpenseLines,
      ];
      expect(allLines.some((line) => line.accountCode === '3900')).toBe(false);
    });
  });

  /**
   * REPLACES an assertion that no longer describes correct behaviour.
   *
   * This test used to require that a non-operating income account sitting
   * in a DEBIT position for the period be reported as an Other EXPENSE
   * line, at its magnitude. That was the only bucketing available while
   * these accounts carried the retired `OTHER` type: with no
   * `incomeStatementClass` to read, the report had to guess from the sign
   * of the period movement.
   *
   * It is the wrong presentation, and the sign convention is why. A
   * negative movement in Interest Income means the account is DOWN 300 for
   * the period — a reversal, a refunded credit, a correction. Reporting it
   * as a 300 Other Expense states, in the reader's language, that the
   * business incurred a 300 cost. It did not. The account moved backwards,
   * and an account that migrates between sections of the statement
   * depending on which way it moved this month cannot be compared with
   * itself period to period.
   *
   * With the account typed REVENUE and classified NON_OPERATING, it stays
   * in Other Income and reports −300, which is what happened. Net profit is
   * −300 either way — this is a presentation correction, not an arithmetic
   * one — and the Income Statement (`buildIncomeStatement`) has always
   * presented it this way, so the two reports now agree.
   */
  it('getProfitAndLoss reports a non-operating income account that moved backwards as negative Other Income, not as an expense the business never incurred', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const reports = buildReports(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const interestIncomeAccount = await tx.account.findUniqueOrThrow({ where: { code: '7300' } });

      const inRange = new Date('2021-05-10T00:00:00.000Z');
      const start = new Date('2021-05-01T00:00:00.000Z');
      const end = new Date('2021-05-31T23:59:59.999Z');

      // Fund the money account first so the Two-Check Rule (BR-19) doesn't
      // reject the larger of the two postings below -- this test isolates
      // the Other Income/Expense bucketing, not cash sufficiency. Dated
      // well outside the query range and posted to Capital (not Revenue or
      // Expense), so it cannot affect the P&L figures asserted below.
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });
      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        entryDate: new Date('2021-01-01T00:00:00.000Z'),
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '2000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '2000.00', founderId: maruf.id },
        ],
      });

      // A small credit (ordinary income shape)...
      await posting.post({
        entryType: 'REVENUE',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '500.00', moneyAccountId: bank.id },
          { accountId: interestIncomeAccount.id, credit: '500.00' },
        ],
      });
      // ...outweighed by a larger debit in the SAME period, flipping this
      // account into an abnormal (debit) position for this period only --
      // the same "abnormal but valid position" convention getTrialBalance
      // already uses, applied per-period instead of since-inception.
      await posting.post({
        entryType: 'EXPENSE',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: interestIncomeAccount.id, debit: '800.00' },
          { accountId: bankGL.id, credit: '800.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const pnl = await reports.getProfitAndLoss(start, end);

      // 500.00 credited less 800.00 debited = -300.00, reported as such and
      // in the section the account belongs to. Never absoluted: a hidden
      // magnitude is how "income went down by 300" becomes "a 300 cost".
      expect(pnl.otherIncomeLines).toEqual([
        { accountCode: '7300', accountName: interestIncomeAccount.name, amount: expect.anything() },
      ]);
      expect(pnl.otherIncomeLines[0]!.amount.toFixed(2)).toBe('-300.00');
      expect(pnl.totalOtherIncome.toFixed(2)).toBe('-300.00');
      expect(pnl.otherExpenseLines).toEqual([]);
      expect(pnl.totalOtherExpense.toFixed(2)).toBe('0.00');

      // The arithmetic is unchanged by the presentation, which is the point:
      // this was never a figure error.
      expect(pnl.netProfit.toFixed(2)).toBe('-300.00');

      // And it is NOT promoted into operating revenue by being typed
      // REVENUE — operating profit for the period is untouched.
      expect(pnl.totalRevenue.toFixed(2)).toBe('0.00');
      expect(pnl.operatingProfit.toFixed(2)).toBe('0.00');
    });
  });

  it('getProfitAndLoss rejects a startDate after endDate', async () => {
    await withRollback(async (tx) => {
      const reports = buildReports(txRepositories(tx));
      await expect(
        reports.getProfitAndLoss(
          new Date('2021-06-30T00:00:00.000Z'),
          new Date('2021-06-01T00:00:00.000Z'),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it('getVatSummary rejects a startDate after endDate', async () => {
    await withRollback(async (tx) => {
      const reports = buildReports(txRepositories(tx));
      await expect(
        reports.getVatSummary(
          new Date('2021-06-30T00:00:00.000Z'),
          new Date('2021-06-01T00:00:00.000Z'),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });

  it("getVatSummary reports the period movement to 2300 VAT Payable, ignoring out-of-range activity, and the account's current since-inception balance", async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const reports = buildReports(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const vatPayableAccount = await tx.account.findUniqueOrThrow({ where: { code: '2300' } });

      // Relative before/after comparison, not an absolute balance -- the
      // real dev database this test runs against already carries real VAT
      // Payable activity from prior rounds' own live browser verification
      // sessions (same reasoning as this file's own Founder Equity test
      // above).
      const before = await reports.getVatSummary(
        new Date('2021-03-01T00:00:00.000Z'),
        new Date('2021-03-31T23:59:59.999Z'),
      );

      const inRange = new Date('2021-03-10T00:00:00.000Z');
      const outOfRange = new Date('2021-04-10T00:00:00.000Z');

      // In range -- a Receipt-shaped VAT credit (Dr Bank / Cr VAT Payable).
      await posting.post({
        entryType: 'REVENUE',
        entryDate: inRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '50.00', moneyAccountId: bank.id },
          { accountId: vatPayableAccount.id, credit: '50.00' },
        ],
      });
      // Out of range -- must not count toward the period figure, but DOES
      // count toward the since-inception balance.
      await posting.post({
        entryType: 'REVENUE',
        entryDate: outOfRange,
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '30.00', moneyAccountId: bank.id },
          { accountId: vatPayableAccount.id, credit: '30.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const after = await reports.getVatSummary(
        new Date('2021-03-01T00:00:00.000Z'),
        new Date('2021-03-31T23:59:59.999Z'),
      );

      expect(after.vatCollected.minus(before.vatCollected).toFixed(2)).toBe('50.00');
      expect(after.vatPayableBalance.minus(before.vatPayableBalance).toFixed(2)).toBe('80.00');
    });
  });
});
