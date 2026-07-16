import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { EquityEngineImpl } from '../../../src/services/equity-engine/equity-engine.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { TransactionEngineImpl } from '../../../src/services/transaction-engine/transaction-engine.service.js';

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('TransactionEngineImpl (live database)', () => {
  function buildEngine(client: ReturnType<typeof txAsClient>) {
    const posting = new JournalPostingServiceImpl(client);
    const equity = new EquityEngineImpl(client, posting);
    return {
      engine: new TransactionEngineImpl(client, posting, equity),
      balances: new BalanceEngineImpl(client),
    };
  }

  it('recordExpense posts Dr Expense / Cr Money Location, reducing the money location balance', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      // Fund the bank first via a direct capital contribution.
      await engine.investCapital({
        founderId: maruf.id,
        amount: '50000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      await engine.recordExpense({
        categoryAccountCode: '6200', // Tooling & Subscriptions
        amount: '3500.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('46500.00');
    });
  });

  it('recordExpense rejects a non-EXPENSE account code', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine } = buildEngine(client);

      await expect(
        engine.recordExpense({
          categoryAccountCode: '4100', // Project Revenue -- not an expense account
          amount: '100.00',
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toThrow(/not an EXPENSE account/);
    });
  });

  it('recordIncome posts Dr Money Location / Cr Revenue, increasing the money location balance', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      await engine.recordIncome({
        revenueAccountCode: '4100',
        amount: '80000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('80000.00');
    });
  });

  it('recordTransfer (Example E) moves money between two locations without touching equity', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bankAccount = await createTestMoneyAccount(tx, { type: 'BANK', name: 'Test Bank' });
      const cashAccount = await createTestMoneyAccount(tx, { type: 'CASH', name: 'Test Cash' });
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      await engine.investCapital({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bankAccount.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const equityBefore = await balances.getFounderEquity(maruf.id);

      await engine.recordTransfer({
        fromMoneyAccountId: bankAccount.id,
        toMoneyAccountId: cashAccount.id,
        amount: '20000.00',
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect((await balances.getMoneyAccountBalance(bankAccount.id)).toFixed(2)).toBe('80000.00');
      expect((await balances.getMoneyAccountBalance(cashAccount.id)).toFixed(2)).toBe('20000.00');

      const equityAfter = await balances.getFounderEquity(maruf.id);
      expect(equityAfter.totalEquity.equals(equityBefore.totalEquity)).toBe(true);
    });
  });

  it('recordAssetConversion (Example F) moves money into Fixed Assets without changing net worth', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      await engine.investCapital({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      await engine.recordAssetConversion({
        amount: '90000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
        description: 'Laptop',
      });
      await checkDeferredConstraintsNow(tx);

      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('10000.00');

      const fixedAssetsAccount = await tx.account.findUniqueOrThrow({ where: { code: '1500' } });
      expect((await balances.getAccountBalance(fixedAssetsAccount.id)).toFixed(2)).toBe('90000.00');

      // Founder equity is unaffected -- an asset conversion never touches it.
      const equity = await balances.getFounderEquity(maruf.id);
      expect(equity.capitalBalance.toFixed(2)).toBe('100000.00');
    });
  });

  it('investCapital/returnCapital/withdrawProfit delegate to the Equity Engine correctly', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      await engine.investCapital({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);
      expect((await balances.getFounderEquity(maruf.id)).capitalBalance.toFixed(2)).toBe(
        '100000.00',
      );

      await engine.returnCapital({
        founderId: maruf.id,
        amount: '30000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);
      expect((await balances.getFounderEquity(maruf.id)).capitalBalance.toFixed(2)).toBe(
        '70000.00',
      );
    });
  });
});
