import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import {
  getSeededFounders,
  insertJournalEntry,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import { generateId } from '../../src/lib/id.js';
import { FiscalPeriodLockedError, mapDatabaseError } from '../../src/errors/LedgerErrors.js';

/**
 * Trigger 10 — Fiscal Period Lock.
 *
 * NUMBERING (RK-12): "Trigger 10" is N-FOS's own execution-order numbering,
 * continuing 1–9. Document 3 §6.2 calls this same rule **T-07**. The two
 * schemes do not correspond elsewhere, so every reference states which is
 * meant.
 *
 * Closes AUD-04 and INV-14. Before this trigger, `FiscalPeriod` carried
 * OPEN/LOCKED status that NOTHING in the codebase consulted — the model
 * existed, `findContaining()` was written and never called, and `entryDate`
 * was freely backdatable. Published statements were therefore not
 * reproducible.
 *
 * Immediate (not deferred): an entry's own `entry_date` cannot become valid
 * later in the same transaction, so there is nothing to wait for — unlike
 * Triggers 1 and 4, which genuinely cannot judge until every line exists.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** The seeded statutory period is 1 Jul 2026 – 30 Jun 2027. */
const INSIDE_PERIOD = new Date('2026-08-17');

async function setPeriodStatus(
  tx: Prisma.TransactionClient,
  status: 'OPEN' | 'CLOSING' | 'CLOSED' | 'LOCKED',
): Promise<{ periodStart: Date; periodEnd: Date }> {
  const period = await tx.fiscalPeriod.findFirstOrThrow({
    where: { periodStart: { lte: INSIDE_PERIOD }, periodEnd: { gte: INSIDE_PERIOD } },
  });
  await tx.fiscalPeriod.update({ where: { id: period.id }, data: { status } });
  return { periodStart: period.periodStart, periodEnd: period.periodEnd };
}

/** Inserts an entry directly, bypassing every service — the point is that the
 * DATABASE refuses, not that a service remembered to check (TR-PER-01: the
 * trigger must cover imports, scheduled jobs and future code paths too). */
async function postEntry(
  tx: Prisma.TransactionClient,
  founderId: string,
  opts: { entryDate?: Date; isAdjusting?: boolean; isClosing?: boolean } = {},
) {
  return tx.journalEntry.create({
    data: {
      id: generateId(),
      entryType: 'EXPENSE',
      entryDate: opts.entryDate ?? INSIDE_PERIOD,
      createdByFounderId: founderId,
      isAdjusting: opts.isAdjusting ?? false,
      isClosing: opts.isClosing ?? false,
    },
  });
}

describe.runIf(dbAvailable)('Trigger 10 — Fiscal Period Lock (T-07)', () => {
  // ── Positive: postings that must be ACCEPTED ──────────────────────────

  describe('accepts', () => {
    it('an ordinary posting into an OPEN period', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        await setPeriodStatus(tx, 'OPEN');
        const entry = await postEntry(tx, f.all[0]!.id);
        expect(entry.id).toBeTruthy();
      });
    });

    it('an ADJUSTING entry into a CLOSING period (TR-PER-02)', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        await setPeriodStatus(tx, 'CLOSING');
        const entry = await postEntry(tx, f.all[0]!.id, { isAdjusting: true });
        expect(entry.isAdjusting).toBe(true);
      });
    });

    it('a CLOSING entry into a CLOSING period (TR-PER-02)', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        await setPeriodStatus(tx, 'CLOSING');
        const entry = await postEntry(tx, f.all[0]!.id, { isClosing: true });
        expect(entry.isClosing).toBe(true);
      });
    });

    it('an entry dated outside EVERY fiscal period — the documented carve-out', async () => {
      // Deliberate, and load-bearing: TR-PER-01's rule is about CLOSED and
      // LOCKED periods, not about dates no period covers. Only one period is
      // seeded today, so rejecting here would fail every entry outside the
      // current statutory year — a much larger behavioural change than the
      // one this trigger exists to make. Revisit once FR-01 generates the
      // full period grid at business setup.
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        await setPeriodStatus(tx, 'LOCKED');
        const entry = await postEntry(tx, f.all[0]!.id, { entryDate: new Date('2019-01-15') });
        expect(entry.id).toBeTruthy();
      });
    });
  });

  // ── Negative: postings that must be REJECTED ──────────────────────────

  describe('rejects', () => {
    for (const status of ['CLOSED', 'LOCKED'] as const) {
      it(`any posting into a ${status} period, and maps to a 422`, async () => {
        await withRollback(async (tx) => {
          const f = await getSeededFounders(tx);
          await setPeriodStatus(tx, status);

          let raw: unknown;
          try {
            await postEntry(tx, f.all[0]!.id);
            throw new Error(`Expected the ${status} period to reject this posting`);
          } catch (e) {
            raw = e;
          }

          const mapped = mapDatabaseError(raw);
          expect(mapped).toBeInstanceOf(FiscalPeriodLockedError);
          expect(mapped.statusCode).toBe(422);
          expect(mapped.message).toContain('PL-01 violation');
          expect(mapped.message).toContain(status);
        });
      });

      it(`an ADJUSTING entry into a ${status} period — closed means closed`, async () => {
        // The adjusting/closing carve-out belongs to CLOSING only. Once a
        // period is CLOSED or LOCKED, even an adjustment must go to the
        // current open period as a prior-period adjustment (AC-188).
        await withRollback(async (tx) => {
          const f = await getSeededFounders(tx);
          await setPeriodStatus(tx, status);
          // Asserted on the SPECIFIC violation, not merely "it threw". A bare
          // toThrow() also passes when the test's own setup is broken, which
          // is the failure mode that lets a rule quietly stop being enforced.
          await expect(postEntry(tx, f.all[0]!.id, { isAdjusting: true })).rejects.toThrow(
            /PL-01 violation/,
          );
        });
      });
    }

    it('an ORDINARY business posting into a CLOSING period', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        await setPeriodStatus(tx, 'CLOSING');

        let raw: unknown;
        try {
          await postEntry(tx, f.all[0]!.id);
          throw new Error('Expected the CLOSING period to reject an ordinary posting');
        } catch (e) {
          raw = e;
        }

        const mapped = mapDatabaseError(raw);
        expect(mapped).toBeInstanceOf(FiscalPeriodLockedError);
        expect(mapped.statusCode).toBe(422);
        expect(mapped.message).toContain('PL-02 violation');
      });
    });
  });

  // ── Boundary: the exact edges of the period ───────────────────────────

  describe('boundaries', () => {
    it('rejects on the FIRST day of a locked period', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        const { periodStart } = await setPeriodStatus(tx, 'LOCKED');
        await expect(postEntry(tx, f.all[0]!.id, { entryDate: periodStart })).rejects.toThrow(
          /PL-01 violation/,
        );
      });
    });

    it('rejects on the LAST day of a locked period', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        const { periodEnd } = await setPeriodStatus(tx, 'LOCKED');
        await expect(postEntry(tx, f.all[0]!.id, { entryDate: periodEnd })).rejects.toThrow(
          /PL-01 violation/,
        );
      });
    });

    it('accepts the day BEFORE a locked period begins', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        const { periodStart } = await setPeriodStatus(tx, 'LOCKED');
        const dayBefore = new Date(periodStart);
        dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);
        const entry = await postEntry(tx, f.all[0]!.id, { entryDate: dayBefore });
        expect(entry.id).toBeTruthy();
      });
    });

    it('accepts the day AFTER a locked period ends', async () => {
      await withRollback(async (tx) => {
        const f = await getSeededFounders(tx);
        const { periodEnd } = await setPeriodStatus(tx, 'LOCKED');
        const dayAfter = new Date(periodEnd);
        dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
        const entry = await postEntry(tx, f.all[0]!.id, { entryDate: dayAfter });
        expect(entry.id).toBeTruthy();
      });
    });
  });

  // ── The finding this trigger exists to close ──────────────────────────

  it('is enforced by the DATABASE, not by service code (AUD-04, TR-PER-01)', async () => {
    // The whole point of AUD-04 was that FiscalPeriod existed and no code
    // path consulted it. This asserts the guarantee holds for a writer that
    // knows nothing about the rule — a raw INSERT, standing in for the
    // imports, scheduled jobs and future code paths TR-PER-01 names.
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      await setPeriodStatus(tx, 'LOCKED');
      await expect(
        insertJournalEntry(tx, {
          entryType: 'REVENUE',
          entryDate: INSIDE_PERIOD,
          createdByFounderId: f.all[0]!.id,
        }),
      ).rejects.toThrow(/PL-01 violation/);
    });
  });
});
