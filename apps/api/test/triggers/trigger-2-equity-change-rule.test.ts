import { describe, expect, it } from 'vitest';
import type { JournalEntryType } from '@prisma/client';
import {
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 2 — Equity Change Rule (BR-24). Immediate trigger on
 * journal_lines; violations surface synchronously at INSERT, no deferred
 * evaluation needed. No concurrency group: the trigger reads only the
 * inserting row's own account/entry type, no shared mutable state (per
 * the Development Specification's "(where applicable)" carve-out).
 */

const dbAvailable = await isLiveDatabaseAvailable();

const ALLOWED_TYPES: JournalEntryType[] = [
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_ALLOCATION',
  'LOSS_ALLOCATION',
  'PROFIT_WITHDRAWAL',
  'FORMAL_EQUITY_ADJUSTMENT',
  'OPENING_BALANCE',
  'REVERSAL',
];

const DISALLOWED_TYPES: JournalEntryType[] = [
  'REVENUE',
  'EXPENSE',
  'TRANSFER',
  'ASSET_CONVERSION',
  'FOUNDER_LOAN',
  'FOUNDER_LOAN_REPAYMENT',
];

describe.skipIf(!dbAvailable)('Trigger 2 — Equity Change Rule (BR-24)', () => {
  it('positive: CAPITAL_CONTRIBUTION may post to an equity account', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const capital = await getSeededAccount(tx, '3100');

      const entry = await insertJournalEntry(tx, {
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
      });

      await expect(
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: capital.id,
          credit: '1000.00',
        }),
      ).resolves.toBeDefined();
    });
  });

  it('negative: REVENUE may not post to an equity account', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const retainedEarnings = await getSeededAccount(tx, '3300');

      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });

      await expect(
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: retainedEarnings.id,
          credit: '1000.00',
        }),
      ).rejects.toThrow(/BR-24/);
    });
  });

  it.each(ALLOWED_TYPES)('boundary: %s is on the allow-list and succeeds', async (entryType) => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const capital = await getSeededAccount(tx, '3100');

      const entry = await insertJournalEntry(tx, { entryType, createdByFounderId: maruf.id });

      await expect(
        insertJournalLine(tx, { journalEntryId: entry.id, accountId: capital.id, credit: '1.00' }),
      ).resolves.toBeDefined();
    });
  });

  it.each(DISALLOWED_TYPES)(
    'boundary: %s is not on the allow-list and fails with BR-24',
    async (entryType) => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const capital = await getSeededAccount(tx, '3100');

        const entry = await insertJournalEntry(tx, { entryType, createdByFounderId: maruf.id });

        await expect(
          insertJournalLine(tx, {
            journalEntryId: entry.id,
            accountId: capital.id,
            credit: '1.00',
          }),
        ).rejects.toThrow(/BR-24/);
      });
    },
  );

  it('boundary: non-equity accounts are unaffected regardless of entry type', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const expenseAccount = await getSeededAccount(tx, '6100');

      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
      });

      await expect(
        insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: expenseAccount.id,
          debit: '1.00',
        }),
      ).resolves.toBeDefined();
    });
  });
});
