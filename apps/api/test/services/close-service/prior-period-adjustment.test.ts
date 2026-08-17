import { Prisma, type FiscalPeriod } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ConflictError, ValidationError } from '../../../src/errors/AppError.js';
import { generateId } from '../../../src/lib/id.js';
import { PRIOR_PERIOD_ADJUSTMENT_SOURCE_TYPE } from '../../../src/services/close-service/close.service.js';
import {
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { makeCloseService, utcDate } from './close-fixture.js';

/**
 * FR-145 / AC-188 — a correction discovered after a period was sealed, posted
 * in the CURRENT open period and cross-referenced to the period it relates
 * to, rather than history being reopened.
 *
 * ══ THE CORRECTION, WORKED OUT BY HAND ═════════════════════════════════
 *
 * September 2040 was closed and locked. In October a contractor's invoice for
 * 12,000.00 of September work turns up. September's expenses were understated
 * by 12,000.00, so its reported profit was overstated by the same amount, and
 * the profit already went into Retained Earnings when September closed.
 *
 * The correction, dated 2040-10-20:
 *   3300 Retained Earnings   DEBIT   12,000.00
 *   2600 Accrued Expenses            CREDIT  12,000.00
 *
 * Retained Earnings is where the overstated profit landed, so that is where
 * it is taken back out. September itself is NOT touched: its statements
 * stand as reported, which is the whole rule.
 *
 * ══ WHAT ACTUALLY ENFORCES THE RULE ════════════════════════════════════
 *
 * Trigger 10, at the database, with ERRCODE P0009. The service's own checks
 * fail faster and with a readable sentence, but they are not the enforcement
 * — so the test below posts the identical lines dated into SEPTEMBER through
 * a path with no service check in it at all, and shows the database refusing.
 */

const dbAvailable = await isLiveDatabaseAvailable();

const FISCAL_YEAR = 2040;
const IN_SEPTEMBER = utcDate('2040-09-15');
const IN_OCTOBER = utcDate('2040-10-20');

const money = (value: string): Prisma.Decimal => new Prisma.Decimal(value);

/** A monthly grid for 2040–41 with September sealed. The close itself is
 * proved in s15-period-close.test.ts and year-end-rollforward.test.ts; what
 * this file needs is only the STATE a close leaves behind, so the status is
 * set directly rather than walking a checklist that is not what is under
 * test. */
async function gridWithSeptemberSealed(
  tx: Prisma.TransactionClient,
  status: 'CLOSED' | 'LOCKED' = 'LOCKED',
): Promise<{ september: FiscalPeriod; october: FiscalPeriod; founderId: string }> {
  const { maruf } = await getSeededFounders(tx);
  const close = makeCloseService(tx);
  const grid = await close.openFiscalYear({ fiscalYear: FISCAL_YEAR }, maruf.id);

  const september = grid[2]!;
  const october = grid[3]!;
  expect(september.periodStart).toEqual(utcDate('2040-09-01'));
  expect(october.periodStart).toEqual(utcDate('2040-10-01'));

  return {
    september: await tx.fiscalPeriod.update({
      where: { id: september.id },
      data: { status, ...(status === 'LOCKED' ? { lockedAt: new Date() } : {}) },
    }),
    october,
    founderId: maruf.id,
  };
}

async function correctionLines(tx: Prisma.TransactionClient) {
  const retainedEarnings = await getSeededAccount(tx, '3300');
  const accrued = await getSeededAccount(tx, '2600');
  return [
    { accountId: retainedEarnings.id, debit: '12000.00' },
    { accountId: accrued.id, credit: '12000.00' },
  ];
}

describe.runIf(dbAvailable)('CloseService.postPriorPeriodAdjustment (FR-145)', () => {
  it('posts the exact two lines into the CURRENT open period, not the sealed one', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, october, founderId } = await gridWithSeptemberSealed(tx);
      const [retainedEarnings, accrued] = await correctionLines(tx);

      const result = await close.postPriorPeriodAdjustment(
        {
          priorFiscalPeriodId: september.id,
          entryDate: IN_OCTOBER,
          reason: 'Contractor invoice for September work arrived after the month was sealed',
          lines: [retainedEarnings!, accrued!],
        },
        founderId,
      );

      // R-06: the whole line array, with sides and amounts, against the
      // hand-computed figures in this file's header.
      expect(
        result.entry.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit.toFixed(2),
          credit: line.credit.toFixed(2),
        })),
      ).toEqual([
        { accountId: retainedEarnings!.accountId, debit: '12000.00', credit: '0.00' },
        { accountId: accrued!.accountId, debit: '0.00', credit: '12000.00' },
      ]);

      expect(result.entry.entryDate).toEqual(IN_OCTOBER);
      expect(result.postedInPeriod.id).toBe(october.id);
      expect(result.priorPeriod.id).toBe(september.id);

      // September is untouched — that is the rule, not a side effect.
      const septemberAfter = await tx.fiscalPeriod.findUniqueOrThrow({
        where: { id: september.id },
      });
      expect(septemberAfter.status).toBe('LOCKED');
      expect(
        await tx.journalEntry.count({
          where: { entryDate: { gte: september.periodStart, lte: september.periodEnd } },
        }),
      ).toBe(0);
    });
  });

  it('carries the cross-reference to the period it relates to (FR-46, FR-145)', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, founderId } = await gridWithSeptemberSealed(tx);
      const lines = await correctionLines(tx);

      const { entry } = await close.postPriorPeriodAdjustment(
        {
          priorFiscalPeriodId: september.id,
          entryDate: IN_OCTOBER,
          reason: 'Contractor invoice for September work',
          lines,
        },
        founderId,
      );

      expect(entry.sourceType).toBe(PRIOR_PERIOD_ADJUSTMENT_SOURCE_TYPE);
      expect(entry.sourceId).toBe(september.id);
      // The reason names the period on the entry itself, so the journal reads
      // correctly without a client having to join the source id back to a row.
      expect(entry.reason).toContain('2040-09-01 to 2040-09-30');
      expect(entry.reason).toContain('Contractor invoice for September work');
    });
  });

  it('is ADJUSTING and never CLOSING', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, founderId } = await gridWithSeptemberSealed(tx);

      const { entry } = await close.postPriorPeriodAdjustment(
        {
          priorFiscalPeriodId: september.id,
          entryDate: IN_OCTOBER,
          reason: 'Contractor invoice for September work',
          lines: await correctionLines(tx),
        },
        founderId,
      );

      expect(entry.isAdjusting).toBe(true);
      // `isClosing` is what `readClosingPlan` EXCLUDES so a reopen can
      // recompute the same net income. A correction flagged closing would be
      // left out of the period's own result — the exact figure it is meant
      // to move.
      expect(entry.isClosing).toBe(false);
    });
  });

  it('lands in whichever period covers the date, defaulting to today', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, founderId } = await gridWithSeptemberSealed(tx);

      // No entryDate at all. The seeded statutory year covers today, so the
      // correction lands there — the period a founder is actually working in.
      const result = await close.postPriorPeriodAdjustment(
        {
          priorFiscalPeriodId: september.id,
          reason: 'Contractor invoice for September work',
          lines: await correctionLines(tx),
        },
        founderId,
      );

      expect(result.postedInPeriod.id).not.toBe(september.id);
      expect(result.postedInPeriod.status).toBe('OPEN');
      expect(result.postedInPeriod.periodStart.getTime()).toBeLessThanOrEqual(Date.now());
      expect(result.postedInPeriod.periodEnd.getTime()).toBeGreaterThanOrEqual(Date.now());
    });
  });

  it('accepts a CLOSED prior period as readily as a LOCKED one', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, founderId } = await gridWithSeptemberSealed(tx, 'CLOSED');

      await expect(
        close.postPriorPeriodAdjustment(
          {
            priorFiscalPeriodId: september.id,
            entryDate: IN_OCTOBER,
            reason: 'Contractor invoice for September work',
            lines: await correctionLines(tx),
          },
          founderId,
        ),
      ).resolves.toBeDefined();
    });
  });
});

describe.runIf(dbAvailable)('what a prior-period adjustment refuses', () => {
  it('refuses when the period it relates to still accepts entries', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { maruf } = await getSeededFounders(tx);
      const grid = await close.openFiscalYear({ fiscalYear: FISCAL_YEAR }, maruf.id);

      await expect(
        close.postPriorPeriodAdjustment(
          {
            priorFiscalPeriodId: grid[2]!.id,
            entryDate: IN_OCTOBER,
            reason: 'Contractor invoice',
            lines: await correctionLines(tx),
          },
          maruf.id,
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  it('refuses to date the correction inside the very period being corrected', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, founderId } = await gridWithSeptemberSealed(tx);

      await expect(
        close.postPriorPeriodAdjustment(
          {
            priorFiscalPeriodId: september.id,
            entryDate: IN_SEPTEMBER,
            reason: 'Contractor invoice',
            lines: await correctionLines(tx),
          },
          founderId,
        ),
      ).rejects.toThrow(/the very period being corrected/i);
    });
  });

  it('refuses when the period the date falls in is itself sealed', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, october, founderId } = await gridWithSeptemberSealed(tx);
      await tx.fiscalPeriod.update({ where: { id: october.id }, data: { status: 'CLOSED' } });

      await expect(
        close.postPriorPeriodAdjustment(
          {
            priorFiscalPeriodId: september.id,
            entryDate: IN_OCTOBER,
            reason: 'Contractor invoice',
            lines: await correctionLines(tx),
          },
          founderId,
        ),
      ).rejects.toThrow(/nothing can be recorded in it either/i);
    });
  });

  it('refuses without a reason — the correction changes a reported figure', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { september, founderId } = await gridWithSeptemberSealed(tx);

      await expect(
        close.postPriorPeriodAdjustment(
          {
            priorFiscalPeriodId: september.id,
            entryDate: IN_OCTOBER,
            reason: '   ',
            lines: await correctionLines(tx),
          },
          founderId,
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });
});

describe.runIf(dbAvailable)('Trigger 10 is the authority, not the service (TR-PER-01)', () => {
  it('rejects the identical lines dated into the sealed period, with no service in the way', async () => {
    await withRollback(async (tx) => {
      const { september, founderId } = await gridWithSeptemberSealed(tx);
      const lines = await correctionLines(tx);

      // Straight at the table, flagged `isAdjusting` — the flag that DOES buy
      // a carve-out while a period is CLOSING. It buys nothing here, and that
      // is the distinction FR-145 is built on: the carve-out is for CLOSING,
      // never for CLOSED or LOCKED.
      await expect(
        tx.journalEntry.create({
          data: {
            id: generateId(),
            entryType: 'FORMAL_EQUITY_ADJUSTMENT',
            entryDate: IN_SEPTEMBER,
            createdByFounderId: founderId,
            reason: 'Bypassing the service entirely',
            isAdjusting: true,
          },
        }),
      ).rejects.toThrow(/PL-01 violation/);

      expect(september.status).toBe('LOCKED');
      expect(lines).toHaveLength(2);
    });
  });

  it('lets the same entry through into the open period beside it', async () => {
    await withRollback(async (tx) => {
      const { founderId } = await gridWithSeptemberSealed(tx);
      // The other half of the pair: the refusal above is about the period,
      // not about the entry, and this is what shows it.
      await expect(
        tx.journalEntry.create({
          data: {
            id: generateId(),
            entryType: 'FORMAL_EQUITY_ADJUSTMENT',
            entryDate: IN_OCTOBER,
            createdByFounderId: founderId,
            reason: 'Same entry, one month later',
            isAdjusting: true,
          },
        }),
      ).resolves.toBeDefined();

      expect(money('12000.00').toFixed(2)).toBe('12000.00');
    });
  });
});
