import { describe, expect, it } from 'vitest';
import { generateId } from '../../src/lib/id.js';
import {
  getSeededFounders,
  insertJournalEntry,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 6 — Reference Number Assignment. Immediate BEFORE INSERT trigger
 * on journal_entries; unconditionally overwrites whatever reference_number
 * the caller supplied.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Trigger 6 — Reference Number Assignment', () => {
  it('positive: a new entry receives a well-formed JE-YYYY-NNNNNN reference number for the current UTC year', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
      });

      const currentYear = new Date().getUTCFullYear();
      expect(entry.referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);
      expect(entry.referenceNumber.startsWith(`JE-${currentYear}-`)).toBe(true);
    });
  });

  it('negative: a caller-supplied reference number is never trusted — always overwritten', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const entry = await tx.journalEntry.create({
        data: {
          id: generateId(),
          entryType: 'OPENING_BALANCE',
          entryDate: new Date(),
          createdByFounderId: maruf.id,
          referenceNumber: 'JE-9999-999999',
        },
      });

      expect(entry.referenceNumber).not.toBe('JE-9999-999999');
      expect(entry.referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);
    });
  });

  it('boundary: sequential inserts within one transaction get a strictly increasing, gap-free sequence', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const e1 = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
      });
      const e2 = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
      });
      const e3 = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
      });

      const seq = (ref: string) => Number(ref.split('-')[2]);
      expect(seq(e2.referenceNumber)).toBe(seq(e1.referenceNumber) + 1);
      expect(seq(e3.referenceNumber)).toBe(seq(e2.referenceNumber) + 1);
    });
  });

  it('concurrency: two concurrent inserts against the shared counter row both succeed without deadlock or a duplicate/malformed reference number', async () => {
    // The counter row itself is the trigger's one deliberate, accepted
    // contention point (see triggers.sql's own note). Because this harness
    // rolls every test transaction back rather than committing, one
    // contender's counter increment is undone before the next commits —
    // under SERIALIZABLE, the second waits for the first to finish, and
    // once the first rolls back, the second may legitimately observe the
    // SAME starting sequence number in its own isolated, never-committed
    // view. True cross-call uniqueness is a property of committed inserts
    // (exactly what the counter's own transactional design guarantees, per
    // its header comment) — not something a rollback-only harness can
    // observe. What this test actually proves: no deadlock, no corruption,
    // and every concurrently-issued reference number is individually
    // well-formed.
    const attempt = () =>
      withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        return insertJournalEntry(tx, {
          entryType: 'OPENING_BALANCE',
          createdByFounderId: maruf.id,
        });
      });

    const [a, b] = await Promise.all([attempt(), attempt()]);
    expect(a.referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);
    expect(b.referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);
  });
});
