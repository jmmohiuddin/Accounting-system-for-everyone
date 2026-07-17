import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
  insertJournalEntry,
  insertJournalLine,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { EquityEngineImpl } from '../../../src/services/equity-engine/equity-engine.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { CapitalReturnCapExceededError } from '../../../src/errors/LedgerErrors.js';
import { NotFoundError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

function buildEquity(repos: ReturnType<typeof txRepositories>): EquityEngineImpl {
  return new EquityEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    new JournalPostingServiceImpl(repos.unitOfWork),
  );
}

function buildBalances(repos: ReturnType<typeof txRepositories>): BalanceEngineImpl {
  return new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
}

describe.skipIf(!dbAvailable)('EquityEngineImpl (live database)', () => {
  it('contributeCapital raises NotFoundError, not a raw Prisma error, for an unknown founderId', async () => {
    await withRollback(async (tx) => {
      const bank = await createTestMoneyAccount(tx);
      const equity = buildEquity(txRepositories(tx));

      await expect(
        equity.contributeCapital({
          founderId: '018f4d3a-0000-7000-8000-000000000000',
          amount: '100.00',
          moneyAccountId: bank.id,
          createdByFounderId: '018f4d3a-0000-7000-8000-000000000000',
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('contributeCapital increases the founder Capital balance and the money location together', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const equity = buildEquity(repos);
      const balances = buildBalances(repos);

      await equity.contributeCapital({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const founderEquity = await balances.getFounderEquity(maruf.id);
      expect(founderEquity.capitalBalance.toFixed(2)).toBe('100000.00');
      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('100000.00');
    });
  });

  it('reproduces the Architecture §10.1 worked example: Capital 500,000 with Profit Share -600,000 caps Available Capital Return at 0', async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const equity = buildEquity(txRepositories(tx));

      // Set up Maruf's exact worked-example position: Capital 500,000,
      // Profit Share -600,000 -- via low-level inserts (test-only setup,
      // an asymmetric loss allocation the real Equity Engine's symmetric
      // 50/50 method would never itself produce for one founder alone).
      await equity.contributeCapital({
        founderId: maruf.id,
        amount: '500000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const plSummary = await tx.account.findUniqueOrThrow({ where: { code: '3900' } });
      const marufProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'PROFIT_SHARE' },
      });
      const mohiuddinProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: mohiuddin.id, equitySubtype: 'PROFIT_SHARE' },
      });
      const lossEntry = await insertJournalEntry(tx, {
        entryType: 'LOSS_ALLOCATION',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: lossEntry.id,
        accountId: marufProfitShare.id,
        debit: '600000.00',
        founderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: lossEntry.id,
        accountId: mohiuddinProfitShare.id,
        debit: '600000.00',
        founderId: mohiuddin.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: lossEntry.id,
        accountId: plSummary.id,
        credit: '1200000.00',
      });
      await checkDeferredConstraintsNow(tx);

      // Available Capital Return = max(0, 500,000 + min(0, -600,000)) = 0
      await expect(
        equity.returnCapital({
          founderId: maruf.id,
          amount: '1.00', // even 1 taka should be rejected — cap is exactly 0
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toBeInstanceOf(CapitalReturnCapExceededError);
    });
  });

  it('withdrawProfit reduces the Profit Share balance', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const equity = buildEquity(repos);
      const balances = buildBalances(repos);

      // Fund the bank and give Maruf a Profit Share balance to withdraw from.
      await equity.contributeCapital({
        founderId: maruf.id,
        amount: '200000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);
      await equity.allocateProfitOrLoss({
        netAmount: '800000.00',
        sourceEntryId: (
          await insertJournalEntry(tx, { entryType: 'REVENUE', createdByFounderId: maruf.id })
        ).id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      await equity.withdrawProfit({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const founderEquity = await balances.getFounderEquity(maruf.id);
      expect(founderEquity.profitShareBalance.toFixed(2)).toBe('300000.00'); // 400,000 - 100,000
    });
  });

  it('allocateProfitOrLoss reproduces Architecture §7.1 Example C exactly: 1,000,000 revenue / 200,000 expense -> 400,000/400,000', async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const repos = txRepositories(tx);
      const equity = buildEquity(repos);
      const balances = buildBalances(repos);

      const sourceEntry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });

      await equity.allocateProfitOrLoss({
        netAmount: '800000.00', // 1,000,000 - 200,000
        sourceEntryId: sourceEntry.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const marufEquity = await balances.getFounderEquity(maruf.id);
      const mohiuddinEquity = await balances.getFounderEquity(mohiuddin.id);
      expect(marufEquity.profitShareBalance.toFixed(2)).toBe('400000.00');
      expect(mohiuddinEquity.profitShareBalance.toFixed(2)).toBe('400000.00');
      expect(marufEquity.capitalBalance.toFixed(2)).toBe('0.00'); // neither Capital Balance moves
    });
  });
});
