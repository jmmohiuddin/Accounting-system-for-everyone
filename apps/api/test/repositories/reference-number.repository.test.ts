import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../helpers/db-test.js';
import { txRepositories } from '../helpers/tx-repositories.js';
import { PrismaReferenceNumberRepository } from '../../src/repositories/reference-number-repository/reference-number.repository.js';
import { JournalPostingServiceImpl } from '../../src/services/journal-posting/journal-posting.service.js';

/**
 * ReferenceNumberCounter rows are created and incremented exclusively by
 * Trigger 6 (never application code — see the repository's own file
 * comment) the moment a journal entry actually posts for a given calendar
 * year, so this test posts a real entry first rather than asserting
 * anything about a fresh, empty database.
 */
const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('PrismaReferenceNumberRepository (live database)', () => {
  it('findCounterForYear reflects the sequence Trigger 6 assigned after a real post', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const entry = await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '1.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '1.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      // JE-YYYY-NNNNNN -- pull the year straight from the assigned number,
      // never assume "this year", so this test is stable across any
      // calendar year it happens to run in.
      const year = Number(entry.referenceNumber.split('-')[1]);

      const repo = new PrismaReferenceNumberRepository(tx);
      const counter = await repo.findCounterForYear(year);
      expect(counter?.year).toBe(year);
      expect(counter?.lastSequence).toBeGreaterThanOrEqual(1);
    });
  });

  it('findCounterForYear returns null for a year with no posted entries', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaReferenceNumberRepository(tx);
      const counter = await repo.findCounterForYear(1901);
      expect(counter).toBeNull();
    });
  });
});
