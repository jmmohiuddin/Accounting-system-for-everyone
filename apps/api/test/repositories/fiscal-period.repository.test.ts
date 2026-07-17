import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../helpers/db-test.js';
import { PrismaFiscalPeriodRepository } from '../../src/repositories/fiscal-period-repository/fiscal-period.repository.js';

/**
 * No current Service Layer consumer (see the interface's own file
 * comment) — this is the only live-database coverage FiscalPeriodRepository
 * has, proving it correctly reads the seeded fiscal year rather than
 * asserting anything about how a future service will use it.
 */
const dbAvailable = await isLiveDatabaseAvailable();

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
});
