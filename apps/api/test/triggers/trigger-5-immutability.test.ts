import { describe, expect, it } from 'vitest';
import {
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 5 — Immutability (BR-02). Immediate BEFORE UPDATE OR DELETE
 * trigger on both journal_entries and journal_lines, unconditional (no
 * role or entry-type exception — see the trigger's own header comment).
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Trigger 5 — Immutability (BR-02)', () => {
  it('positive: a normal INSERT is unaffected by this trigger', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');

      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        reason: 'initial reason',
      });
      const line = await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '10.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '10.00',
      });

      expect(entry.id).toBeDefined();
      expect(line.id).toBeDefined();
    });
  });

  it('negative: UPDATE on journal_entries fails with BR-02', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
        reason: 'original',
      });

      await expect(
        tx.journalEntry.update({ where: { id: entry.id }, data: { reason: 'tampered' } }),
      ).rejects.toThrow(/BR-02/);
    });
  });

  it('negative: DELETE on journal_entries fails with BR-02', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
      });

      await expect(tx.journalEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/BR-02/);
    });
  });

  it('negative: UPDATE on journal_lines fails with BR-02', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      const line = await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '10.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '10.00',
      });

      await expect(
        tx.journalLine.update({ where: { id: line.id }, data: { debit: '20.00' } }),
      ).rejects.toThrow(/BR-02/);
    });
  });

  it('negative: DELETE on journal_lines fails with BR-02', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      const line = await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '10.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '10.00',
      });

      await expect(tx.journalLine.delete({ where: { id: line.id } })).rejects.toThrow(/BR-02/);
    });
  });

  it('boundary: a no-op UPDATE (identical value) is still blocked — unconditional, no exceptions', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
        reason: 'same value',
      });

      await expect(
        tx.journalEntry.update({ where: { id: entry.id }, data: { reason: 'same value' } }),
      ).rejects.toThrow(/BR-02/);
    });
  });

  it('concurrency: two concurrent UPDATE attempts on different rows both independently fail', async () => {
    const attemptUpdate = () =>
      withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'OPENING_BALANCE',
          createdByFounderId: maruf.id,
        });
        return tx.journalEntry.update({ where: { id: entry.id }, data: { reason: 'tampered' } });
      });

    const outcomes = await Promise.allSettled([attemptUpdate(), attemptUpdate()]);
    expect(outcomes.every((o) => o.status === 'rejected')).toBe(true);
    for (const o of outcomes) {
      if (o.status === 'rejected') expect(String(o.reason)).toMatch(/BR-02/);
    }
  });
});
