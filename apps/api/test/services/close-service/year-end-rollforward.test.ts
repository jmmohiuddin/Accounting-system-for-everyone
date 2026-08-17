import { Prisma, type FiscalPeriod } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ConflictError, ValidationError } from '../../../src/errors/AppError.js';
import { generateId } from '../../../src/lib/id.js';
import type { CloseServiceImpl } from '../../../src/services/close-service/close.service.js';
import {
  createTestMoneyAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { makeCloseService, utcDate } from './close-fixture.js';
import { post, settleReviewSteps } from './september-ledger.js';

/**
 * FR-146 — year-end: roll retained earnings forward and open the new
 * financial year.
 *
 * ══ THE HAND-COMPUTED LEDGER ═══════════════════════════════════════════
 *
 * Financial year 2040–41 (2040-07-01 to 2041-06-30), opened as a single YEAR
 * period. Everything below is worked out by hand and written as a literal;
 * nothing in this file recomputes a figure with the same expression the code
 * under test uses.
 *
 * BEFORE the year (2040-06-15, a date no period covers):
 *   1100 Bank                    DEBIT   560,000.00
 *   3100 Founder Capital                       CREDIT  500,000.00
 *   3110 Founder Profit Share                  CREDIT   60,000.00
 *
 * INSIDE the year (2040-09-15):
 *   4100 Project revenue                       CREDIT  300,000.00
 *   4200 Time and materials                    CREDIT  100,000.00
 *   4910 Sales returns          DEBIT    25,000.00   (contra-revenue)
 *   5100 Salaries               DEBIT   150,000.00
 *   6100 Facilities             DEBIT    45,000.00
 *   6300 Marketing              DEBIT    30,000.00
 *   3110 Profit withdrawal      DEBIT    40,000.00   (a distribution)
 *
 *   net revenue     375,000.00   = 300,000 + 100,000 − 25,000
 *   total expense   225,000.00   = 150,000 + 45,000 + 30,000
 *   NET INCOME      150,000.00
 *   distributions    40,000.00
 *   ΔRETAINED EARNINGS  110,000.00 = 150,000 − 40,000            (INV-09)
 *
 * AT 2041-06-30, once the four closing entries are in:
 *   1100 Bank        670,000.00  = 560,000 + 400,000 − 25,000 − 225,000 − 40,000
 *   3100 Capital     500,000.00
 *   3110 Profit Share 60,000.00  = 60,000 − 40,000 + 40,000 (closed back to zero
 *                                  movement by closing entry 4)
 *   3300 Retained Earnings 110,000.00
 *   3900 P&L Summary       0.00
 *   TOTAL EQUITY     670,000.00  — which equals total assets, there being no
 *                                  liabilities in this ledger.
 *
 * ══ WHAT YEAR-END MUST DO WITH THOSE FIGURES ═══════════════════════════
 *
 * Retained Earnings must stand at 110,000.00 on 30 June 2041 AND at
 * 110,000.00 on 1 July 2041. Not 220,000.00. The one way FR-146 goes wrong
 * is an "opening entry" that debits last year's retained earnings and credits
 * this year's — books that balance perfectly and are wrong by exactly one
 * year's profit. So the assertions below are as much about what is ABSENT as
 * about what is present: the journal must contain not one entry more after
 * the rollforward than before it.
 */

const dbAvailable = await isLiveDatabaseAvailable();

const FISCAL_YEAR = 2040;
const YEAR_END = utcDate('2041-06-30');
const BEFORE_THE_YEAR = utcDate('2040-06-15');
const IN_THE_YEAR = utcDate('2040-09-15');

const money = (value: string): Prisma.Decimal => new Prisma.Decimal(value);

/** Balance of one account as at a date, by raw SQL — deliberately NOT through
 * Balance Engine, which is what produced the figures under test. An assertion
 * that passes because the thing under test agreed with itself proves nothing. */
async function balanceAsOf(
  tx: Prisma.TransactionClient,
  code: string,
  asOf: Date,
): Promise<Prisma.Decimal> {
  const rows = await tx.$queryRaw<{ balance: Prisma.Decimal }[]>`
    SELECT COALESCE(
             CASE WHEN a.type::text IN ('ASSET', 'EXPENSE')
                  THEN SUM(jl.debit) - SUM(jl.credit)
                  ELSE SUM(jl.credit) - SUM(jl.debit)
             END, 0)::numeric(18,2) AS balance
      FROM accounts a
      LEFT JOIN journal_lines jl ON jl.account_id = a.id
      LEFT JOIN journal_entries je
             ON je.id = jl.journal_entry_id
            AND je.entry_date <= ${asOf}::date
     WHERE a.code = ${code}
       AND (je.id IS NOT NULL OR jl.id IS NULL)
     GROUP BY a.id, a.type
  `;
  return rows[0]?.balance ?? new Prisma.Decimal(0);
}

/**
 * The ledger described in the header, with the year's activity closed and the
 * whole grid settled, leaving the year's FINAL period CLOSED and ready for
 * year-end.
 *
 * `periodType` changes WHICH period the four closing entries run on, and that
 * distinction is the point of the monthly case. At YEAR granularity the year
 * is one period, so the period holding the activity and the period that ends
 * the year are the same row. At MONTH granularity they are not: the activity
 * sits in September 2040 and the year ends in June 2041, so September is what
 * gets closed and June is what year-end runs on. A test that closed June and
 * expected the year's profit in retained earnings would be asserting that a
 * month-end close sweeps a different month.
 */
async function closeTheYear(
  tx: Prisma.TransactionClient,
  close: CloseServiceImpl,
  periodType: 'MONTH' | 'YEAR' = 'YEAR',
): Promise<{ period: FiscalPeriod; finalPeriod: FiscalPeriod; founderId: string }> {
  const { maruf } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx, { name: 'FR-146 Bank' });
  const grid = await close.openFiscalYear({ fiscalYear: FISCAL_YEAR, periodType }, maruf.id);
  const finalPeriod = grid.at(-1)!;
  const period = grid.find(
    (candidate) => candidate.periodStart <= IN_THE_YEAR && IN_THE_YEAR <= candidate.periodEnd,
  )!;

  await post(tx, {
    entryType: 'OPENING_BALANCE',
    entryDate: BEFORE_THE_YEAR,
    founderId: maruf.id,
    reason: 'Opening capital and profit share',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', debit: '560000.00' }],
    lines: [
      { code: '3100', credit: '500000.00', founderId: maruf.id },
      { code: '3110', credit: '60000.00', founderId: maruf.id },
    ],
  });

  for (const [code, amount] of [
    ['4100', '300000.00'],
    ['4200', '100000.00'],
  ] as const) {
    await post(tx, {
      entryType: 'REVENUE',
      entryDate: IN_THE_YEAR,
      founderId: maruf.id,
      reason: `Revenue ${code}`,
      moneyAccountId: bank.id,
      moneyLines: [{ code: '1100', debit: amount }],
      lines: [{ code, credit: amount }],
    });
  }
  await post(tx, {
    entryType: 'REVENUE',
    entryDate: IN_THE_YEAR,
    founderId: maruf.id,
    reason: 'Sales return',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', credit: '25000.00' }],
    lines: [{ code: '4910', debit: '25000.00' }],
  });
  for (const [code, amount] of [
    ['5100', '150000.00'],
    ['6100', '45000.00'],
    ['6300', '30000.00'],
  ] as const) {
    await post(tx, {
      entryType: 'EXPENSE',
      entryDate: IN_THE_YEAR,
      founderId: maruf.id,
      reason: `Expense ${code}`,
      moneyAccountId: bank.id,
      moneyLines: [{ code: '1100', credit: amount }],
      lines: [{ code, debit: amount }],
    });
  }
  await post(tx, {
    entryType: 'PROFIT_WITHDRAWAL',
    entryDate: IN_THE_YEAR,
    founderId: maruf.id,
    reason: 'Profit withdrawal',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', credit: '40000.00' }],
    lines: [{ code: '3110', debit: '40000.00', founderId: maruf.id }],
  });

  await close.startClose(period.id, maruf.id);
  await settleReviewSteps(close, period.id, maruf.id);
  await close.postClosingEntries(period.id, maruf.id);

  // Every OTHER period of the year settled directly, without walking twelve
  // checklists: this fixture is about year-end, and eleven empty month-end
  // closes would add running time and no coverage — s15-period-close.test.ts
  // is what proves a close is correct.
  await tx.fiscalPeriod.updateMany({
    where: { fiscalYear: FISCAL_YEAR, status: { in: ['OPEN', 'CLOSING'] } },
    data: { status: 'CLOSED' },
  });

  return {
    period,
    finalPeriod: await tx.fiscalPeriod.findUniqueOrThrow({ where: { id: finalPeriod.id } }),
    founderId: maruf.id,
  };
}

describe.runIf(dbAvailable)('CloseService.rollForwardYearEnd (FR-146)', () => {
  it('closes the year on the hand-computed figures before year-end even runs', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      await closeTheYear(tx, close);

      // The premise the rest of this file rests on, checked against raw SQL
      // so a wrong close cannot make a right-looking rollforward.
      expect(await balanceAsOf(tx, '3300', YEAR_END)).toEqual(money('110000.00'));
      expect(await balanceAsOf(tx, '3900', YEAR_END)).toEqual(money('0.00'));
      expect(await balanceAsOf(tx, '4100', YEAR_END)).toEqual(money('0.00'));
      expect(await balanceAsOf(tx, '5100', YEAR_END)).toEqual(money('0.00'));
      expect(await balanceAsOf(tx, '1100', YEAR_END)).toEqual(money('670000.00'));
    });
  });

  it('carries retained earnings forward UNCHANGED and posts nothing at all', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { period, founderId } = await closeTheYear(tx, close);

      const entriesBefore = await tx.journalEntry.count();
      const result = await close.rollForwardYearEnd(period.id, founderId);
      const entriesAfter = await tx.journalEntry.count();

      // ── The whole of FR-146, in one assertion ─────────────────────────
      // Year-end posts NO journal entry. Retained earnings is a permanent
      // account; the closing entries already moved this year's result into
      // it, and an opening entry would move the same money a second time.
      expect(entriesAfter).toBe(entriesBefore);

      expect(result.carryForward.closingRetainedEarnings).toEqual(money('110000.00'));
      expect(result.carryForward.openingRetainedEarnings).toEqual(money('110000.00'));
      expect(result.carryForward.closingEquity).toEqual(money('670000.00'));
      expect(result.carryForward.openingEquity).toEqual(money('670000.00'));

      // Independently, through raw SQL: 110,000.00 on the last day of the old
      // year and 110,000.00 on the first day of the new one. Not 220,000.00.
      expect(await balanceAsOf(tx, '3300', YEAR_END)).toEqual(money('110000.00'));
      expect(await balanceAsOf(tx, '3300', utcDate('2041-07-01'))).toEqual(money('110000.00'));
      // And a full year into the new year, with nothing else happening —
      // the figure a "carried forward" balance is supposed to still be.
      expect(await balanceAsOf(tx, '3300', utcDate('2042-06-30'))).toEqual(money('110000.00'));
    });
  });

  it('opens the next financial year at the same granularity', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { period, founderId } = await closeTheYear(tx, close);

      const result = await close.rollForwardYearEnd(period.id, founderId);

      expect(result.fiscalYear).toBe(2040);
      expect(result.nextFiscalYear).toBe(2041);
      expect(result.openedPeriods).toHaveLength(1);
      expect(result.openedPeriods[0]!.periodStart).toEqual(utcDate('2041-07-01'));
      expect(result.openedPeriods[0]!.periodEnd).toEqual(utcDate('2042-06-30'));
      expect(result.openedPeriods[0]!.periodType).toBe('YEAR');
      expect(result.openedPeriods[0]!.fiscalYear).toBe(2041);
      expect(result.openedPeriods[0]!.status).toBe('OPEN');
    });
  });

  it('opens twelve months when the year being closed was a monthly grid', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { period, finalPeriod, founderId } = await closeTheYear(tx, close, 'MONTH');

      // September holds the activity and was the month actually closed; June
      // 2041 ends the year and is what year-end runs on. The granularity has
      // to carry into the new year, or the founder silently loses month-end
      // close next year.
      expect(period.periodStart).toEqual(utcDate('2040-09-01'));
      expect(finalPeriod.periodStart).toEqual(utcDate('2041-06-01'));

      const result = await close.rollForwardYearEnd(finalPeriod.id, founderId);

      expect(result.openedPeriods).toHaveLength(12);
      expect(result.openedPeriods.every((p) => p.periodType === 'MONTH')).toBe(true);
      // The year's profit reached retained earnings through SEPTEMBER's
      // close, and is still there in full at the year end nine months later.
      expect(result.carryForward.closingRetainedEarnings).toEqual(money('110000.00'));
      expect(result.carryForward.openingRetainedEarnings).toEqual(money('110000.00'));
    });
  });

  it('refuses while any period of the year is still open', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { finalPeriod, founderId } = await closeTheYear(tx, close, 'MONTH');
      // Put one month back to OPEN. A year whose December is unclosed has a
      // December's revenue still sitting in temporary accounts, so the figure
      // it would carry forward is not the year's result.
      await tx.fiscalPeriod.updateMany({
        where: { fiscalYear: FISCAL_YEAR, periodStart: utcDate('2040-12-01') },
        data: { status: 'OPEN' },
      });

      await expect(close.rollForwardYearEnd(finalPeriod.id, founderId)).rejects.toThrow(
        /are not closed yet/i,
      );
    });
  });

  it('is idempotent: a second run reports the same figures and opens nothing twice', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { period, founderId } = await closeTheYear(tx, close);

      const first = await close.rollForwardYearEnd(period.id, founderId);
      const second = await close.rollForwardYearEnd(period.id, founderId);

      expect(first.openedPeriods).toHaveLength(1);
      // Empty, not an error: a founder who already opened next year by hand
      // should still be able to finish year-end and see the figures.
      expect(second.openedPeriods).toEqual([]);
      expect(second.carryForward).toEqual(first.carryForward);
      expect(await tx.fiscalPeriod.count({ where: { fiscalYear: 2041 } })).toBe(1);
    });
  });

  it('refuses while the year’s final period is still being closed', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { maruf } = await getSeededFounders(tx);
      const grid = await close.openFiscalYear(
        { fiscalYear: FISCAL_YEAR, periodType: 'YEAR' },
        maruf.id,
      );
      const period = grid[0]!;

      // OPEN — nothing closed at all.
      await expect(close.rollForwardYearEnd(period.id, maruf.id)).rejects.toBeInstanceOf(
        ConflictError,
      );

      // CLOSING — the closing entries that decide the carried-forward figure
      // have not been recorded, so any figure reported now is about to change.
      await close.startClose(period.id, maruf.id);
      await expect(close.rollForwardYearEnd(period.id, maruf.id)).rejects.toThrow(
        /once its final period is closed/i,
      );
    });
  });

  it('refuses on a period that is not the last of its year', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { maruf } = await getSeededFounders(tx);
      const grid = await close.openFiscalYear({ fiscalYear: FISCAL_YEAR }, maruf.id);
      const july = grid[0]!;
      await tx.fiscalPeriod.update({ where: { id: july.id }, data: { status: 'CLOSED' } });

      await expect(close.rollForwardYearEnd(july.id, maruf.id)).rejects.toThrow(
        /is not the last period of financial year/i,
      );
    });
  });

  it('refuses on a period that belongs to no opened year', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { maruf } = await getSeededFounders(tx);
      // An ad-hoc period: no `fiscalYear`, so there is no year to roll
      // forward and no way to know which periods would make up one.
      const orphan = await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: utcDate('2045-01-01'),
          periodEnd: utcDate('2045-01-31'),
          periodType: 'MONTH',
          status: 'CLOSED',
        },
      });

      await expect(close.rollForwardYearEnd(orphan.id, maruf.id)).rejects.toBeInstanceOf(
        ValidationError,
      );
    });
  });
});

describe.runIf(dbAvailable)('the audit columns the close now writes', () => {
  it('records who closed the period, and who locked it, on the row itself', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx);
      const { period, founderId } = await closeTheYear(tx, close);

      const closed = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id: period.id } });
      expect(closed.status).toBe('CLOSED');
      expect(closed.closedByFounderId).toBe(founderId);
      expect(closed.closedAt).toBeInstanceOf(Date);
      expect(closed.lockedAt).toBeNull();
      expect(closed.lockedByFounderId).toBeNull();

      await close.lockPeriod(period.id, founderId);

      const locked = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id: period.id } });
      expect(locked.status).toBe('LOCKED');
      expect(locked.lockedByFounderId).toBe(founderId);
      expect(locked.lockedAt).toBeInstanceOf(Date);
      // Still set: "when were the closing entries recorded" and "when was
      // this sealed" are different questions, answered separately.
      expect(locked.closedAt).toBeInstanceOf(Date);
    });
  });

  it('records the reopen reason on the row, not only in the audit chain (FR-144)', async () => {
    await withRollback(async (tx) => {
      const close = makeCloseService(tx, undefined, { savepoints: true });
      const { period, founderId } = await closeTheYear(tx, close);

      await close.reopenPeriod(period.id, founderId, 'The September invoice was misstated');

      const reopened = await tx.fiscalPeriod.findUniqueOrThrow({ where: { id: period.id } });
      expect(reopened.status).toBe('OPEN');
      expect(reopened.reopenReason).toBe('The September invoice was misstated');
      expect(reopened.reopenedAt).toBeInstanceOf(Date);
      // Every seal is cleared together with the status — a period that says
      // OPEN and still carries a `closedAt` is one nothing can judge.
      expect(reopened.closedAt).toBeNull();
      expect(reopened.closedByFounderId).toBeNull();
      expect(reopened.lockedAt).toBeNull();
      expect(reopened.lockedByFounderId).toBeNull();
    });
  });
});
