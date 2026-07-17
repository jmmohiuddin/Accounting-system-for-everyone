import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { MoneyAccountServiceImpl } from '../../../src/services/money-account-service/money-account.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';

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
});
