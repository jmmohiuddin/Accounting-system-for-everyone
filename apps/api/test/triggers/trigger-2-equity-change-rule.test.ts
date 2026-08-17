import { describe, expect, it } from 'vitest';
import { JournalEntryType } from '@prisma/client';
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

/**
 * SEVEN types. `MANUAL_JOURNAL` is the newest member
 * (20260817150000_manual_journal_entry_type): the hand-written multi-line
 * entry (FR-40) may legitimately reclassify between equity accounts, and
 * before it existed that entry had to borrow `FORMAL_EQUITY_ADJUSTMENT` and
 * mislabel itself permanently in an immutable record. It is admitted on the
 * same grounds as that type — a deliberate, reasoned movement, whose service
 * makes `reason` mandatory.
 *
 * Note what its membership does NOT bring with it: Trigger 3's two EQUITY
 * floors (WD-02, BR-25) are scoped to PROFIT_WITHDRAWAL and CAPITAL_RETURN
 * and do not bind MANUAL_JOURNAL. That is a product decision RATIFIED on
 * 2026-08-17, not merely a documented one and not an oversight — the
 * reasoning that carried it, and the alternative that was considered and
 * declined, are written out in that migration's step 3. Trigger 3's own
 * suite is where it would be tested if the ruling is ever reversed.
 *
 * BR-19, the MONEY floor, is a different rule and does bind MANUAL_JOURNAL
 * exactly as it binds everything else. "The floors do not apply" is the
 * sentence a future reader will over-generalise, so: it means (b) and (c),
 * never (a).
 *
 * Before that, SIX and not the original eight. `PROFIT_ALLOCATION` and
 * `LOSS_ALLOCATION` were removed with the 50/50 profit sweep
 * (20260817130000_retire_fifty_fifty_profit_allocation) — they were on this
 * list for one reason, that the sweep posted them, and a door into
 * per-founder equity accounts that only the retired engine ever walked
 * through is precisely the door double allocation came through.
 *
 * There is no "these two are now rejected" case below, and there cannot be:
 * the values were dropped from the enum in the same migration, so the
 * database will not accept them as input at all. That is a stronger
 * guarantee than a trigger refusal, not a weaker one.
 *
 * The other six are all still load-bearing. `FORMAL_EQUITY_ADJUSTMENT` in
 * particular is how all four closing entries post, so removing it would
 * break the period close outright.
 */
const ALLOWED_TYPES: JournalEntryType[] = [
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_WITHDRAWAL',
  'FORMAL_EQUITY_ADJUSTMENT',
  'OPENING_BALANCE',
  'REVERSAL',
  'MANUAL_JOURNAL',
];

const DISALLOWED_TYPES: JournalEntryType[] = [
  'REVENUE',
  'EXPENSE',
  'TRANSFER',
  'ASSET_CONVERSION',
  'ASSET_DISPOSAL',
  'FOUNDER_LOAN',
  'FOUNDER_LOAN_REPAYMENT',
];

describe.skipIf(!dbAvailable)('Trigger 2 — Equity Change Rule (BR-24)', () => {
  /**
   * The two lists above must between them classify EVERY entry type, or this
   * suite silently stops covering the one that was added.
   *
   * That is not hypothetical: `MANUAL_JOURNAL` was added to the enum and to
   * the trigger's allow-list, and every test here kept passing, because a
   * positive list of six types that all still succeed says nothing about a
   * seventh. `ASSET_DISPOSAL` had been missing from the disallowed list since
   * before that, for the same reason — nothing was asserting completeness.
   *
   * Enumerated from the Prisma enum rather than from a literal, so a value
   * added to the schema and forgotten here fails on the next run instead of
   * whenever someone notices.
   */
  it('classifies every entry type as allowed or disallowed, leaving none untested', () => {
    const classified = [...ALLOWED_TYPES, ...DISALLOWED_TYPES].sort();
    expect(new Set(classified).size, 'a type is in both lists').toBe(classified.length);
    expect(classified).toEqual(Object.values(JournalEntryType).sort());
  });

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
