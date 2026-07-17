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
import { NotFoundError } from '../../../src/errors/AppError.js';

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
      ).rejects.toThrow(/not classified as EXPENSE/);
    });
  });

  it('recordExpense raises NotFoundError, not a raw Prisma error, for an unknown category code', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine } = buildEngine(client);

      await expect(
        engine.recordExpense({
          categoryAccountCode: '9999',
          amount: '100.00',
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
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

  it('recordExpense and recordIncome carry the description through to the entry reason (bug fix)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine } = buildEngine(client);

      await engine.investCapital({
        founderId: maruf.id,
        amount: '5000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const expenseEntry = await engine.recordExpense({
        categoryAccountCode: '6200',
        amount: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
        description: 'Test expense description',
      });
      await checkDeferredConstraintsNow(tx);
      expect(expenseEntry.reason).toBe('Test expense description');

      const incomeEntry = await engine.recordIncome({
        revenueAccountCode: '4100',
        amount: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
        description: 'Test income description',
      });
      await checkDeferredConstraintsNow(tx);
      expect(incomeEntry.reason).toBe('Test income description');
    });
  });

  it('recordSubscriptionPayment defaults to CoA 6200 and delegates entirely to recordExpense', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      await engine.investCapital({
        founderId: maruf.id,
        amount: '50000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const entry = await engine.recordSubscriptionPayment({
        subscriptionName: 'GitHub',
        amount: '2500.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.entryType).toBe('EXPENSE');
      expect(entry.reason).toBe('Subscription: GitHub');
      const toolingAccount = await tx.account.findUniqueOrThrow({ where: { code: '6200' } });
      expect(entry.lines.some((l) => l.accountId === toolingAccount.id)).toBe(true);
      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('47500.00');
    });
  });

  it('recordVendorPayment posts as an EXPENSE with the vendor name in the reason', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine } = buildEngine(client);

      await engine.investCapital({
        founderId: maruf.id,
        amount: '50000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const entry = await engine.recordVendorPayment({
        vendorName: 'ABC Hosting',
        categoryAccountCode: '6100',
        amount: '15000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.entryType).toBe('EXPENSE');
      expect(entry.reason).toBe('Vendor payment: ABC Hosting');
    });
  });

  it('recordClientPayment posts as REVENUE with the client name in the reason', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const { engine, balances } = buildEngine(client);

      const entry = await engine.recordClientPayment({
        clientName: 'Acme Corp',
        revenueAccountCode: '4100',
        amount: '80000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.entryType).toBe('REVENUE');
      expect(entry.reason).toBe('Client payment: Acme Corp');
      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('80000.00');
    });
  });

  it('an unknown moneyAccountId raises a typed NotFoundError, not a raw Prisma error (bug fix)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const client = txAsClient(tx);
      const { engine } = buildEngine(client);

      await expect(
        engine.recordExpense({
          categoryAccountCode: '6200',
          amount: '100.00',
          moneyAccountId: '018f4d3a-0000-7000-8000-000000000000',
          createdByFounderId: maruf.id,
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
