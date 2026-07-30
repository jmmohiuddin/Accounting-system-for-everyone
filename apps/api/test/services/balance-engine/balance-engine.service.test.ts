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

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('BalanceEngineImpl (live database)', () => {
  it('getMoneyAccountBalance reflects a posted contribution', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const balances = new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      );
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '100000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const balance = await balances.getMoneyAccountBalance(bank.id);
      expect(balance.toFixed(2)).toBe('100000.00');
    });
  });

  it('getFounderEquity reports Capital and Profit Share separately, and totalEquity as their sum', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const balances = new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      );
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '100000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const equity = await balances.getFounderEquity(maruf.id);
      expect(equity.capitalBalance.toFixed(2)).toBe('100000.00');
      expect(equity.profitShareBalance.toFixed(2)).toBe('0.00');
      expect(equity.totalEquity.toFixed(2)).toBe('100000.00');
    });
  });

  it('getAccountMovementForPeriod sums only journal lines whose entry date falls within the range', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const balances = new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      );
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenueAccount = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });

      // Deliberately far in the past -- isolates this test from the real
      // dev database's own accumulated history (every prior round's live
      // browser verification leaves real, never-deleted journal entries
      // dated close to "today" -- see report.service.test.ts's identical
      // reasoning for its own before/after rescoping).
      await posting.post({
        entryType: 'REVENUE',
        entryDate: new Date('2020-06-15T00:00:00.000Z'),
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '5000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '5000.00' },
        ],
      });
      await posting.post({
        entryType: 'REVENUE',
        entryDate: new Date('2020-07-15T00:00:00.000Z'),
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '9000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '9000.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const movement = await balances.getAccountMovementForPeriod(
        revenueAccount.id,
        new Date('2020-06-01T00:00:00.000Z'),
        new Date('2020-06-30T23:59:59.999Z'),
      );
      expect(movement.toFixed(2)).toBe('5000.00');

      const wholeSummer = await balances.getAccountMovementForPeriod(
        revenueAccount.id,
        new Date('2020-06-01T00:00:00.000Z'),
        new Date('2020-07-31T23:59:59.999Z'),
      );
      expect(wholeSummer.toFixed(2)).toBe('14000.00');
    });
  });

  it('getTrialBalanceTotals stays balanced after posting', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const balances = new BalanceEngineImpl(
        repos.accounts,
        repos.moneyAccounts,
        repos.founders,
        repos.journalLines,
      );
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '12345.67', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '12345.67', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const totals = await balances.getTrialBalanceTotals();
      expect(totals.balanced).toBe(true);
      expect(totals.totalDebit.equals(totals.totalCredit)).toBe(true);
    });
  });
});
