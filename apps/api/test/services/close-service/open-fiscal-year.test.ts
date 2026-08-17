import { describe, expect, it } from 'vitest';
import { ConflictError } from '../../../src/errors/AppError.js';
import { generateId } from '../../../src/lib/id.js';
import { PrismaFiscalPeriodRepository } from '../../../src/repositories/fiscal-period-repository/fiscal-period.repository.js';
import { isLiveDatabaseAvailable, withRollback } from '../../helpers/db-test.js';
import { makeCloseService, utcDate } from './close-fixture.js';

/**
 * `CloseService.openFiscalYear` — the endpoint that did not exist, and
 * without which the product could not open a second financial year at all
 * (`FiscalPeriodRepository` had no `create`; the only period that had ever
 * existed was one row written by the seed).
 *
 * Two halves are proved here and they are proved differently on purpose:
 *
 *  - the GRID (contiguous, covers the year, one row per slot) is a property
 *    of `buildPeriodGrid`, tested directly and exhaustively in
 *    fiscal-year.pure.test.ts. What is asserted here is that the service
 *    persists exactly that grid, unchanged.
 *  - NON-OVERLAP is asserted against the DATABASE, by trying to insert an
 *    overlapping row directly rather than through the service. A service
 *    guard tested through the service proves only that the service refuses;
 *    principle A3 says the database must refuse too, and the two failures
 *    look nothing alike.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** Far enough from the seeded statutory year (2026–27) that nothing in the
 * seed can collide, and far enough from "now" that no test depending on the
 * current date sees these rows as its current period. */
const TEST_YEAR = 2040;

describe.runIf(dbAvailable)('CloseService.openFiscalYear', () => {
  it('opens a year as twelve contiguous months, each labelled with the year', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);

      const periods = await close.openFiscalYear({ fiscalYear: TEST_YEAR }, generateId());

      expect(periods).toHaveLength(12);
      // The first and last boundaries written out, because they are the two
      // the July–June convention is actually about.
      expect(periods[0]!.periodStart).toEqual(utcDate('2040-07-01'));
      expect(periods[0]!.periodEnd).toEqual(utcDate('2040-07-31'));
      expect(periods.at(-1)!.periodStart).toEqual(utcDate('2041-06-01'));
      expect(periods.at(-1)!.periodEnd).toEqual(utcDate('2041-06-30'));

      expect(periods.every((p) => p.periodType === 'MONTH')).toBe(true);
      expect(periods.every((p) => p.fiscalYear === TEST_YEAR)).toBe(true);
      // Every period of a freshly opened year is OPEN — opening a year is not
      // a close, and nothing about it should shut a month.
      expect(periods.every((p) => p.status === 'OPEN')).toBe(true);
    });
  });

  it('opens a QUARTER grid, and a YEAR grid of a single period, when asked', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);

      const quarters = await close.openFiscalYear(
        { fiscalYear: TEST_YEAR, periodType: 'QUARTER' },
        generateId(),
      );
      expect(quarters).toHaveLength(4);
      expect(quarters[0]!.periodEnd).toEqual(utcDate('2040-09-30'));

      const year = await close.openFiscalYear(
        { fiscalYear: TEST_YEAR + 1, periodType: 'YEAR' },
        generateId(),
      );
      expect(year).toHaveLength(1);
      expect(year[0]!.periodStart).toEqual(utcDate('2041-07-01'));
      expect(year[0]!.periodEnd).toEqual(utcDate('2042-06-30'));
    });
  });

  it('refuses to open a year that is already open, rather than adding to its grid', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      await close.openFiscalYear({ fiscalYear: TEST_YEAR }, generateId());

      // Including at a DIFFERENT granularity — which is the case that would
      // otherwise nest a quarter grid inside a month grid and leave a date
      // contained by two periods that both claim to be the period.
      await expect(
        close.openFiscalYear({ fiscalYear: TEST_YEAR, periodType: 'QUARTER' }, generateId()),
      ).rejects.toBeInstanceOf(ConflictError);

      expect(await new PrismaFiscalPeriodRepository(tx).findByFiscalYear(TEST_YEAR)).toHaveLength(
        12,
      );
    });
  });

  it('refuses when a period of the same granularity already covers the dates', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      // A month-shaped row with NO fiscal year label — the kind an ad-hoc
      // period is — so the "already open" check above cannot catch it and the
      // overlap check is the only thing standing in the way.
      await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2040-09-01'),
          periodEnd: utcDate('2040-09-30'),
          periodType: 'MONTH',
        },
      });

      await expect(close.openFiscalYear({ fiscalYear: TEST_YEAR }, generateId())).rejects.toThrow(
        /already covers part of financial year/i,
      );

      // And nothing partial was left behind: the grid is written inside one
      // transaction, so a refusal on the fourth month must not leave three.
      expect(await new PrismaFiscalPeriodRepository(tx).findByFiscalYear(TEST_YEAR)).toEqual([]);
    });
  });

  it('opens the year alongside a DIFFERENT granularity covering the same dates', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      // The arrangement the seeded chart is already in: a statutory YEAR with
      // a month grid inside it. Deliberately allowed — a month-end close
      // (FR-140) needs monthly periods, and the whole existing close suite
      // is built on exactly this nesting.
      await close.openFiscalYear({ fiscalYear: TEST_YEAR, periodType: 'YEAR' }, generateId());

      await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2040-09-01'),
          periodEnd: utcDate('2040-09-30'),
          periodType: 'MONTH',
        },
      });

      // Both rows stand. Which one governs a September posting is decided by
      // `findContaining` and by Trigger 10, identically — see below.
      const containing = await new PrismaFiscalPeriodRepository(tx).findContaining(
        utcDate('2040-09-15'),
      );
      expect(containing?.periodType).toBe('MONTH');
    });
  });
});

describe.runIf(dbAvailable)(
  'the non-overlap constraint (A3 — the database, not the service)',
  () => {
    it('rejects an overlapping MONTH period inserted directly, bypassing the service', async () => {
      await withRollback(async (tx) => {
        const close = makeCloseService(tx);
        await close.openFiscalYear({ fiscalYear: TEST_YEAR }, generateId());

        // Straight at the table. No service, no repository method with a guard
        // in it — this is the import, the scheduled job, the future code path
        // TR-PER-01 makes the same argument about.
        await expect(
          tx.fiscalPeriod.create({
            data: {
              id: generateId(),
              periodStart: utcDate('2040-09-15'),
              periodEnd: utcDate('2040-10-15'),
              periodType: 'MONTH',
              fiscalYear: TEST_YEAR,
            },
          }),
        ).rejects.toThrow(/fiscal_periods_no_overlap_month/);
      });
    });

    it('rejects a period that overlaps by a SINGLE day at the boundary', async () => {
      await withRollback(async (tx) => {
        // The off-by-one that an exclusive `daterange` would let through: July
        // ends on the 31st and the next period starts on the 31st, so a posting
        // dated the 31st falls in two periods of one grid.
        await tx.fiscalPeriod.create({
          data: {
            id: generateId(),
            periodStart: utcDate('2040-07-01'),
            periodEnd: utcDate('2040-07-31'),
            periodType: 'MONTH',
          },
        });

        await expect(
          tx.fiscalPeriod.create({
            data: {
              id: generateId(),
              periodStart: utcDate('2040-07-31'),
              periodEnd: utcDate('2040-08-31'),
              periodType: 'MONTH',
            },
          }),
        ).rejects.toThrow(/fiscal_periods_no_overlap_month/);
      });
    });

    it('accepts a period that abuts the previous one exactly — the grid’s own shape', async () => {
      await withRollback(async (tx) => {
        await tx.fiscalPeriod.create({
          data: {
            id: generateId(),
            periodStart: utcDate('2040-07-01'),
            periodEnd: utcDate('2040-07-31'),
            periodType: 'MONTH',
          },
        });
        // A constraint that rejected this would reject every grid this codebase
        // generates, so it is worth pinning the accepting side too.
        await expect(
          tx.fiscalPeriod.create({
            data: {
              id: generateId(),
              periodStart: utcDate('2040-08-01'),
              periodEnd: utcDate('2040-08-31'),
              periodType: 'MONTH',
            },
          }),
        ).resolves.toBeDefined();
      });
    });
  },
);

describe.runIf(dbAvailable)('findContaining resolves overlap the way Trigger 10 does', () => {
  it('picks the SHORTEST containing period, even when both start on the same day', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      // The tie the old `ORDER BY period_start DESC` could not break, and the
      // one a generated grid creates on purpose: the first MONTH of a fiscal
      // year starts on the same day as the YEAR period containing it.
      const year = await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2040-07-01'),
          periodEnd: utcDate('2041-06-30'),
          periodType: 'YEAR',
          fiscalYear: TEST_YEAR,
        },
      });
      const july = await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2040-07-01'),
          periodEnd: utcDate('2040-07-31'),
          periodType: 'MONTH',
          fiscalYear: TEST_YEAR,
        },
      });

      expect((await repo.findContaining(utcDate('2040-07-01')))?.id).toBe(july.id);
      expect((await repo.findContaining(utcDate('2040-07-15')))?.id).toBe(july.id);
      // Outside July, the year is the only period left containing the date.
      expect((await repo.findContaining(utcDate('2040-11-15')))?.id).toBe(year.id);
    });
  });

  it('agrees with Trigger 10 about which period governs a shared start date', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      const year = await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2040-07-01'),
          periodEnd: utcDate('2041-06-30'),
          periodType: 'YEAR',
          fiscalYear: TEST_YEAR,
        },
      });
      // The enclosing YEAR is left OPEN and the nested MONTH is LOCKED, so
      // the two possible answers produce OPPOSITE behaviour: if Trigger 10
      // picked the year, the insert below would succeed. It is the only way
      // to observe the trigger's choice from outside it.
      await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2040-07-01'),
          periodEnd: utcDate('2040-07-31'),
          periodType: 'MONTH',
          fiscalYear: TEST_YEAR,
          status: 'LOCKED',
          lockedAt: new Date(),
        },
      });

      expect((await repo.findContaining(utcDate('2040-07-01')))?.periodType).toBe('MONTH');

      const founder = (await tx.founder.findFirst())!;
      await expect(
        tx.journalEntry.create({
          data: {
            id: generateId(),
            entryType: 'REVENUE',
            entryDate: utcDate('2040-07-01'),
            createdByFounderId: founder.id,
          },
        }),
      ).rejects.toThrow(/PL-01 violation/);

      expect(year.status).toBe('OPEN');
    });
  });
});
