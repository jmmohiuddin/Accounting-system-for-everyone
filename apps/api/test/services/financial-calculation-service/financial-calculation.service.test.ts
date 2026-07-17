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
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { FinancialCalculationServiceImpl } from '../../../src/services/financial-calculation-service/financial-calculation.service.js';

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('FinancialCalculationServiceImpl (live database)', () => {
  it('getMoneySnapshot reports total liquid + assets = total net worth (BR-18)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const client = txAsClient(tx);
      const posting = new JournalPostingServiceImpl(client);
      const calc = new FinancialCalculationServiceImpl(client, new BalanceEngineImpl(client));
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });
      const fixedAssetsAccount = await tx.account.findUniqueOrThrow({ where: { code: '1500' } });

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
        entryType: 'ASSET_CONVERSION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: fixedAssetsAccount.id, debit: '30000.00' },
          { accountId: bankGL.id, credit: '30000.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const snapshot = await calc.getMoneySnapshot();
      expect(snapshot.totalLiquid.toFixed(2)).toBe('70000.00');
      expect(snapshot.totalAssets.toFixed(2)).toBe('30000.00');
      expect(snapshot.totalNetWorth.toFixed(2)).toBe('100000.00');
    });
  });

  it('getRunway returns null when there is no expense history (CF-02)', async () => {
    await withRollback(async (tx) => {
      const client = txAsClient(tx);
      const calc = new FinancialCalculationServiceImpl(client, new BalanceEngineImpl(client));
      const runway = await calc.getRunway();
      expect(runway.runwayMonths).toBeNull();
    });
  });
});
