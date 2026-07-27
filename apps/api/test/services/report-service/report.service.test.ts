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
import { ReportServiceImpl } from '../../../src/services/report-service/report.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

function buildReports(repos: ReturnType<typeof txRepositories>): ReportServiceImpl {
  return new ReportServiceImpl(repos.accounts, repos.founders, repos.reports);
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
});
