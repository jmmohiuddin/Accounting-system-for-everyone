import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../helpers/db-test.js';
import { generateId } from '../../src/lib/id.js';
import { PrismaFiscalPeriodRepository } from '../../src/repositories/fiscal-period-repository/fiscal-period.repository.js';

/**
 * FiscalPeriodRepository against the live database.
 *
 * The read half proves it reads the seeded fiscal year correctly. The write
 * half — `createMany`, `findByFiscalYear`, `findOverlapping` — is new, and it
 * is new because this repository HAD NO `create` at all, which is the single
 * fact that made it impossible for the product to open a second financial
 * year once the seeded one ended.
 */
const dbAvailable = await isLiveDatabaseAvailable();

const utc = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

describe.skipIf(!dbAvailable)('PrismaFiscalPeriodRepository (live database)', () => {
  it('findAll returns the seeded Bangladesh statutory fiscal year', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      const periods = await repo.findAll();
      expect(periods.length).toBeGreaterThanOrEqual(1);
      expect(periods.every((p) => p.periodStart < p.periodEnd)).toBe(true);
    });
  });

  it('findById returns the matching row, null for an unknown id', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      const [seeded] = await repo.findAll();
      expect(seeded).toBeDefined();

      const found = await repo.findById(seeded!.id);
      expect(found?.id).toBe(seeded!.id);

      const missing = await repo.findById('018f4d3a-0000-7000-8000-000000000000');
      expect(missing).toBeNull();
    });
  });

  it('findContaining resolves the seeded OPEN period for a date inside it, null far outside it', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      const [seeded] = await repo.findAll();
      expect(seeded).toBeDefined();

      const midpoint = new Date((seeded!.periodStart.getTime() + seeded!.periodEnd.getTime()) / 2);
      const containing = await repo.findContaining(midpoint);
      expect(containing?.id).toBe(seeded!.id);

      const farFuture = new Date('2999-01-01');
      expect(await repo.findContaining(farFuture)).toBeNull();
    });
  });

  it('createMany writes a whole grid and hands back every row it wrote', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);

      const created = await repo.createMany([
        {
          id: generateId(),
          periodStart: utc('2050-07-01'),
          periodEnd: utc('2050-09-30'),
          periodType: 'QUARTER',
          fiscalYear: 2050,
        },
        {
          id: generateId(),
          periodStart: utc('2050-10-01'),
          periodEnd: utc('2050-12-31'),
          periodType: 'QUARTER',
          fiscalYear: 2050,
        },
      ]);

      expect(created).toHaveLength(2);
      expect(created.map((p) => p.periodStart)).toEqual([utc('2050-07-01'), utc('2050-10-01')]);
      expect(created.every((p) => p.status === 'OPEN')).toBe(true);
      // Returned rows, not echoed input: the caller needs the ids and the
      // column defaults the database filled in.
      expect(created.every((p) => p.createdAt instanceof Date)).toBe(true);
    });
  });

  it('findByFiscalYear returns one year’s grid in date order, and nothing else', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      await repo.createMany([
        {
          id: generateId(),
          periodStart: utc('2050-10-01'),
          periodEnd: utc('2050-12-31'),
          periodType: 'QUARTER',
          fiscalYear: 2050,
        },
        {
          id: generateId(),
          periodStart: utc('2050-07-01'),
          periodEnd: utc('2050-09-30'),
          periodType: 'QUARTER',
          fiscalYear: 2050,
        },
        {
          id: generateId(),
          periodStart: utc('2051-07-01'),
          periodEnd: utc('2051-09-30'),
          periodType: 'QUARTER',
          fiscalYear: 2051,
        },
      ]);

      const grid = await repo.findByFiscalYear(2050);

      // Written out of order on purpose — the ordering is the repository's
      // job, and the year-end rollforward reads `.at(-1)` expecting the last
      // period of the year.
      expect(grid.map((p) => p.periodStart)).toEqual([utc('2050-07-01'), utc('2050-10-01')]);
      expect(await repo.findByFiscalYear(2099)).toEqual([]);
    });
  });

  it('findOverlapping is inclusive at both ends, and scoped to one granularity', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaFiscalPeriodRepository(tx);
      await repo.createMany([
        {
          id: generateId(),
          periodStart: utc('2050-07-01'),
          periodEnd: utc('2050-07-31'),
          periodType: 'MONTH',
          fiscalYear: 2050,
        },
      ]);

      // Touching by a single day at either end IS an overlap — the case an
      // exclusive range would wave through, letting one date fall in two
      // periods of the same grid.
      expect(
        await repo.findOverlapping(utc('2050-07-31'), utc('2050-08-31'), 'MONTH'),
      ).toHaveLength(1);
      expect(
        await repo.findOverlapping(utc('2050-06-01'), utc('2050-07-01'), 'MONTH'),
      ).toHaveLength(1);
      // Abutting exactly is not.
      expect(await repo.findOverlapping(utc('2050-08-01'), utc('2050-08-31'), 'MONTH')).toEqual([]);
      // And a different granularity covering the same dates is not an overlap
      // at all — that is the nesting the constraints deliberately permit.
      expect(await repo.findOverlapping(utc('2050-07-01'), utc('2051-06-30'), 'YEAR')).toEqual([]);
    });
  });
});
