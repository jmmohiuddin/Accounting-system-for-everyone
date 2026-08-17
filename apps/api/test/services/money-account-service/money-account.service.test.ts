import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { MoneyAccountServiceImpl } from '../../../src/services/money-account-service/money-account.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { EquityEngineImpl } from '../../../src/services/equity-engine/equity-engine.service.js';
import { TransactionEngineImpl } from '../../../src/services/transaction-engine/transaction-engine.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';
import { ZodError } from 'zod';

const dbAvailable = await isLiveDatabaseAvailable();

function buildService(repos: ReturnType<typeof txRepositories>): MoneyAccountServiceImpl {
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  return new MoneyAccountServiceImpl(repos.moneyAccounts, balances);
}

describe.skipIf(!dbAvailable)('MoneyAccountServiceImpl (live database)', () => {
  it('create() then getById() round-trips with a zero starting balance', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      const created = await service.create({ type: 'BANK', name: 'Test Brac Bank' });
      const fetched = await service.getById(created.id);

      expect(fetched.name).toBe('Test Brac Bank');
      expect(fetched.balance.toFixed(2)).toBe('0.00');
      expect(fetched.archivedAt).toBeNull();
    });
  });

  it('list() excludes archived accounts by default, includes them when asked', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      const account = await service.create({ type: 'CASH', name: 'Test Petty Cash' });
      await service.archive(account.id);

      const activeOnly = await service.list();
      expect(activeOnly.find((a) => a.id === account.id)).toBeUndefined();

      const withArchived = await service.list(true);
      expect(withArchived.find((a) => a.id === account.id)?.archivedAt).not.toBeNull();
    });
  });

  it('rename() updates the name only -- id, type, and archivedAt are untouched', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      const created = await service.create({ type: 'BANK', name: 'Old Name' });
      const renamed = await service.rename(created.id, { name: 'New Name' });

      expect(renamed.id).toBe(created.id);
      expect(renamed.type).toBe('BANK');
      expect(renamed.archivedAt).toBeNull();
      expect(renamed.name).toBe('New Name');

      const fetched = await service.getById(created.id);
      expect(fetched.name).toBe('New Name');
    });
  });

  it('rename() rejects an empty name', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));
      const created = await service.create({ type: 'CASH', name: 'Petty Cash' });

      await expect(service.rename(created.id, { name: '' })).rejects.toBeInstanceOf(ZodError);
    });
  });

  it('rename() raises NotFoundError for an unknown id, not a raw Prisma error', async () => {
    await withRollback(async (tx) => {
      const service = buildService(txRepositories(tx));

      await expect(
        service.rename('00000000-0000-7000-8000-000000000000', { name: 'Anything' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('rename() never touches balances or existing journal history -- entries keep referencing the same account id', async () => {
    await withRollback(async (tx) => {
      const repos = txRepositories(tx);
      const service = buildService(repos);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const equity = new EquityEngineImpl(
        repos.accounts,
        repos.accountResolver,
        repos.moneyAccounts,
        posting,
      );
      const engine = new TransactionEngineImpl(
        repos.accounts,
        repos.accountResolver,
        repos.moneyAccounts,
        posting,
        equity,
      );
      const { maruf } = await getSeededFounders(tx);

      const account = await service.create({ type: 'BANK', name: 'Brac Bank (before rename)' });
      await engine.investCapital({
        founderId: maruf.id,
        amount: '10000.00',
        moneyAccountId: account.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const renamed = await service.rename(account.id, { name: 'Brac Bank (after rename)' });

      expect(renamed.balance.toFixed(2)).toBe('10000.00');

      const entries = await repos.journal.findMany({ moneyAccountId: account.id }, { limit: 10 });
      expect(entries.entries.length).toBeGreaterThan(0);
      expect(entries.entries[0]?.lines.some((line) => line.moneyAccountId === account.id)).toBe(
        true,
      );
    });
  });
});
