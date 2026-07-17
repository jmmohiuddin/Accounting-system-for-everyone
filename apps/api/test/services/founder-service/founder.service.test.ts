import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback, getSeededFounders } from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { FounderServiceImpl } from '../../../src/services/founder-service/founder.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

function buildBalances(repos: ReturnType<typeof txRepositories>): BalanceEngineImpl {
  return new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
}

describe.skipIf(!dbAvailable)('FounderServiceImpl (live database)', () => {
  it('listFounders returns exactly the 2 seeded founders (SEC-01)', async () => {
    await withRollback(async (tx) => {
      const repos = txRepositories(tx);
      const service = new FounderServiceImpl(repos.founders, buildBalances(repos));
      const founders = await service.listFounders();
      expect(founders).toHaveLength(2);
    });
  });

  it('getFounderById throws NotFoundError for an unknown id', async () => {
    await withRollback(async (tx) => {
      const repos = txRepositories(tx);
      const service = new FounderServiceImpl(repos.founders, buildBalances(repos));
      await expect(
        service.getFounderById('018f4d3a-0000-7000-8000-000000000000'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('getFounderProfile matches Balance Engine exactly (no duplicated calculation)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const repos = txRepositories(tx);
      const balances = buildBalances(repos);
      const service = new FounderServiceImpl(repos.founders, balances);

      const [profile, direct] = await Promise.all([
        service.getFounderProfile(maruf.id),
        balances.getFounderEquity(maruf.id),
      ]);
      expect(profile.capitalBalance.equals(direct.capitalBalance)).toBe(true);
      expect(profile.profitShareBalance.equals(direct.profitShareBalance)).toBe(true);
    });
  });
});
