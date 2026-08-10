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
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

function buildReports(repos: ReturnType<typeof txRepositories>): ReportServiceImpl {
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  return new ReportServiceImpl(repos.accounts, repos.founders, repos.reports, balances);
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

  it('getProfitAndLoss classifies Revenue/Expense/Other correctly, excludes 3900, and ignores out-of-range activity', async () => {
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
      await posting.post({
        entryType: 'REVENUE',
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

  it('getProfitAndLoss buckets an OTHER account with a negative period movement into Other Expense, not Other Income', async () => {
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
      // well outside the query range and posted to Capital (not Revenue/
      // Expense/Other), so it cannot affect the P&L figures asserted below.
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

      expect(pnl.otherIncomeLines).toEqual([]);
      expect(pnl.totalOtherIncome.toFixed(2)).toBe('0.00');
      expect(pnl.otherExpenseLines).toEqual([
        { accountCode: '7300', accountName: interestIncomeAccount.name, amount: expect.anything() },
      ]);
      expect(pnl.totalOtherExpense.toFixed(2)).toBe('300.00');
      expect(pnl.otherExpenseLines[0]!.amount.toFixed(2)).toBe('300.00');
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
