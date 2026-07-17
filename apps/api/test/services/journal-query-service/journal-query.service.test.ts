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
import { JournalQueryServiceImpl } from '../../../src/services/journal-query-service/journal-query.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('JournalQueryServiceImpl (live database)', () => {
  it('getById / getByReferenceNumber both resolve a posted entry', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const query = new JournalQueryServiceImpl(repos.journal);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const posted = await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '1000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '1000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const byId = await query.getById(posted.id);
      expect(byId.id).toBe(posted.id);

      const byRef = await query.getByReferenceNumber(posted.referenceNumber);
      expect(byRef.id).toBe(posted.id);
    });
  });

  it('getById throws NotFoundError for an unknown id', async () => {
    await withRollback(async (tx) => {
      const query = new JournalQueryServiceImpl(txRepositories(tx).journal);
      await expect(query.getById('018f4d3a-0000-7000-8000-000000000000')).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });
  });

  it('list filters by entryType and founderId', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const query = new JournalQueryServiceImpl(repos.journal);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '5000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '5000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const { entries } = await query.list({
        entryType: 'CAPITAL_CONTRIBUTION',
        founderId: maruf.id,
      });
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.every((e) => e.entryType === 'CAPITAL_CONTRIBUTION')).toBe(true);
    });
  });
});
