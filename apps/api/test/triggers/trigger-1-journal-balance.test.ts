import { describe, expect, it } from 'vitest';
import {
  checkDeferredConstraintsNow,
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 1 — Journal Balance (BR-01). Deferred constraint trigger, fires
 * at commit time. Every test forces evaluation early with
 * checkDeferredConstraintsNow instead of actually committing (see
 * test/helpers/db-test.ts's header comment for why).
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Trigger 1 — Journal Balance (BR-01)', () => {
  it('positive: a balanced entry passes deferred constraint evaluation', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const money = await createTestMoneyAccount(tx);

      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '500.00',
      });

      await expect(checkDeferredConstraintsNow(tx)).resolves.not.toThrow();
    });
  });

  it('negative: an unbalanced entry fails deferred constraint evaluation with BR-01', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const money = await createTestMoneyAccount(tx);

      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '499.00',
      });

      await expect(checkDeferredConstraintsNow(tx)).rejects.toThrow(/BR-01/);
    });
  });

  it('boundary: balanced to the paisa (0.01) passes', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const money = await createTestMoneyAccount(tx);

      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '0.01',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '0.01',
      });

      await expect(checkDeferredConstraintsNow(tx)).resolves.not.toThrow();
    });
  });

  it('boundary: one paisa off fails', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const money = await createTestMoneyAccount(tx);

      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '0.02',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '0.01',
      });

      await expect(checkDeferredConstraintsNow(tx)).rejects.toThrow(/BR-01/);
    });
  });

  it('concurrency: two independently balanced entries in separate transactions both pass', async () => {
    const postOne = () =>
      withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const revenue = await getSeededAccount(tx, '4100');
        const money = await createTestMoneyAccount(tx);

        const entry = await insertJournalEntry(tx, {
          entryType: 'REVENUE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '10.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: revenue.id,
          credit: '10.00',
        });
        await checkDeferredConstraintsNow(tx);
        return entry.id;
      });

    const results = await Promise.all([postOne(), postOne()]);
    expect(new Set(results).size).toBe(2);
  });
});
