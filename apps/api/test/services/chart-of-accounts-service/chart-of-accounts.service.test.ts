import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';
import { ChartOfAccountsServiceImpl } from '../../../src/services/chart-of-accounts-service/chart-of-accounts.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('ChartOfAccountsServiceImpl (live database)', () => {
  it('getByCode returns the seeded 1100 Bank Account(s) entry', async () => {
    await withRollback(async (tx) => {
      const service = new ChartOfAccountsServiceImpl(txAsClient(tx));
      const account = await service.getByCode('1100');
      expect(account.name).toBe('Bank Account(s)');
      expect(account.type).toBe('ASSET');
    });
  });

  it('getByCode throws NotFoundError for an unknown code', async () => {
    await withRollback(async (tx) => {
      const service = new ChartOfAccountsServiceImpl(txAsClient(tx));
      await expect(service.getByCode('9999')).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('list filters by type', async () => {
    await withRollback(async (tx) => {
      const service = new ChartOfAccountsServiceImpl(txAsClient(tx));
      const revenueAccounts = await service.list({ type: 'REVENUE' });
      expect(revenueAccounts.length).toBeGreaterThan(0);
      expect(revenueAccounts.every((a) => a.type === 'REVENUE')).toBe(true);
    });
  });

  it('isPostable is true for an active seeded account, false for an unknown code', async () => {
    await withRollback(async (tx) => {
      const service = new ChartOfAccountsServiceImpl(txAsClient(tx));
      expect(await service.isPostable('1100')).toBe(true);
      expect(await service.isPostable('9999')).toBe(false);
    });
  });
});
