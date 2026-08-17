import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { createMonthlyPeriod, makeCloseService, utcDate } from '../close-service/close-fixture.js';
import { post, settleReviewSteps } from '../close-service/september-ledger.js';

/**
 * ONE path from a period's profit to equity, and it is the close.
 *
 * The failure mode this file exists to keep dead is DOUBLE ALLOCATION. Two
 * engines used to drain the same Income Summary account:
 *
 *   - Equity Engine's `allocateProfitOrLoss` swept it 50/50 into the two
 *     founders' Profit Share accounts (old SEC-01), leaving only the
 *     rounding residual for Retained Earnings; and
 *   - Close Service's step 3 (FR-142) drains it into Retained Earnings.
 *
 * Neither knew about the other. Running both would have credited the same
 * net income to equity twice and left Income Summary at minus one period's
 * profit. `allocateProfitOrLoss` is now removed, and this test is the proof
 * that the remaining path is single: closing a period with a profit must
 * move Retained Earnings by EXACTLY the net income, and must not touch any
 * per-owner Profit Share account at all.
 *
 * ── October 2026, computed by hand ─────────────────────────────────────
 *
 *   revenue 4100 Project Revenue            250,000.00 CREDIT
 *   expense 6100 Facilities                  90,000.00 DEBIT
 *   ────────────────────────────────────────────────────────
 *   NET INCOME                               160,000.00
 *   distributions (none withdrawn)                 0.00
 *   ΔRetained Earnings = 160,000.00 − 0.00 = 160,000.00   (INV-09)
 *
 * Under the retired 50/50 engine the same period would instead have put
 * 80,000.00 into each founder's Profit Share and 0.00 into Retained
 * Earnings — so the per-owner assertions below are not decoration. They are
 * the exact figures that would appear if the old sweep ever came back.
 */

const dbAvailable = await isLiveDatabaseAvailable();

const OCTOBER_START = utcDate('2026-10-01');
const OCTOBER_END = utcDate('2026-10-31');
const IN_OCTOBER = utcDate('2026-10-15');

const REVENUE = '250000.00';
const EXPENSE = '90000.00';
const NET_INCOME = '160000.00';

/** Movement over October in the account's own normal direction, read with
 * raw SQL rather than through Balance Engine or Close Service — so an
 * assertion cannot pass merely because the code under test agrees with
 * itself. */
async function octoberMovement(
  tx: Prisma.TransactionClient,
  code: string,
): Promise<Prisma.Decimal> {
  const rows = await tx.$queryRaw<{ movement: Prisma.Decimal }[]>`
    SELECT COALESCE(
             CASE WHEN a.type::text IN ('ASSET', 'EXPENSE')
                  THEN SUM(jl.debit) - SUM(jl.credit)
                  ELSE SUM(jl.credit) - SUM(jl.debit)
             END, 0)::numeric(18,2) AS movement
      FROM accounts a
      LEFT JOIN journal_lines jl ON jl.account_id = a.id
      LEFT JOIN journal_entries je
             ON je.id = jl.journal_entry_id
            AND je.entry_date >= ${OCTOBER_START}::date
            AND je.entry_date <= ${OCTOBER_END}::date
     WHERE a.code = ${code}
       AND (je.id IS NOT NULL OR jl.id IS NULL)
     GROUP BY a.id, a.type
  `;
  return rows[0]?.movement ?? new Prisma.Decimal(0);
}

async function seedOctoberProfit(tx: Prisma.TransactionClient) {
  const { maruf, mohiuddin } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx, { name: 'Single-path Bank' });
  const period = await createMonthlyPeriod(tx, OCTOBER_START, OCTOBER_END);

  await post(tx, {
    entryType: 'REVENUE',
    entryDate: IN_OCTOBER,
    founderId: maruf.id,
    reason: 'Project revenue',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', debit: REVENUE }],
    lines: [{ code: '4100', credit: REVENUE }],
  });
  await post(tx, {
    entryType: 'EXPENSE',
    entryDate: IN_OCTOBER,
    founderId: maruf.id,
    reason: 'Facilities',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', credit: EXPENSE }],
    lines: [{ code: '6100', debit: EXPENSE }],
  });

  return { period, marufId: maruf.id, mohiuddinId: mohiuddin.id };
}

describe.skipIf(!dbAvailable)('Profit reaches equity by exactly one path (the close)', () => {
  it('closing a profitable period moves Retained Earnings by exactly the net income and leaves every Profit Share account at zero movement', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedOctoberProfit(tx);
      const close = makeCloseService(tx);

      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      const { plan } = await close.postClosingEntries(period.id, marufId);

      expect(plan.netIncome.toFixed(2)).toBe(NET_INCOME);
      expect(plan.totalDistributions.toFixed(2)).toBe('0.00');

      // The one figure the whole retirement is about.
      expect((await octoberMovement(tx, '3300')).toFixed(2)).toBe(NET_INCOME);

      // Not 80,000.00 each, which is what the retired 50/50 sweep produced.
      expect((await octoberMovement(tx, '3110')).toFixed(2)).toBe('0.00');
      expect((await octoberMovement(tx, '3210')).toFixed(2)).toBe('0.00');

      // Income Summary opened and drained in the same period: net zero.
      expect((await octoberMovement(tx, '3900')).toFixed(2)).toBe('0.00');

      // Temporary accounts closed to zero, as the four steps require.
      expect((await octoberMovement(tx, '4100')).toFixed(2)).toBe('0.00');
      expect((await octoberMovement(tx, '6100')).toFixed(2)).toBe('0.00');
    });
  });

  it('step 3 posts exactly one debit to Income Summary and one credit to Retained Earnings, both for the net income', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedOctoberProfit(tx);
      const close = makeCloseService(tx);
      const incomeSummary = await getSeededAccount(tx, '3900');
      const retainedEarnings = await getSeededAccount(tx, '3300');

      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      const { entries } = await close.postClosingEntries(period.id, marufId);

      // Posting order is revenue, expenses, income summary, distributions —
      // and step 4 is absent here because nothing was withdrawn, so three
      // entries is itself the assertion that no distribution was invented.
      expect(entries).toHaveLength(3);
      const step3 = entries.at(2);
      expect(step3).toBeDefined();

      expect(
        step3?.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit.toFixed(2),
          credit: line.credit.toFixed(2),
          founderId: line.founderId,
        })),
      ).toEqual([
        {
          accountId: incomeSummary.id,
          debit: NET_INCOME,
          credit: '0.00',
          founderId: null,
        },
        {
          accountId: retainedEarnings.id,
          debit: '0.00',
          credit: NET_INCOME,
          founderId: null,
        },
      ]);
    });
  });

  /**
   * This used to end by counting PROFIT_ALLOCATION/LOSS_ALLOCATION entries
   * in the period and asserting zero. That count is gone, and its absence is
   * the point: 20260817130000 dropped both values from the enum, so the
   * query would not compile and the state it guarded against is now
   * unrepresentable rather than merely unobserved. A test asserting that an
   * impossible row is absent proves nothing.
   *
   * What survives is the assertion that still has content — every closing
   * entry is a FORMAL_EQUITY_ADJUSTMENT and no equity line carries a
   * founderId. That is the double-allocation guarantee stated positively:
   * profit reaches equity by the close and by nothing else, and it lands in
   * Retained Earnings rather than in anyone's personal Profit Share.
   */
  it('every closing entry is a formal equity adjustment with no owner on its equity lines', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedOctoberProfit(tx);
      const close = makeCloseService(tx);

      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      const { entries } = await close.postClosingEntries(period.id, marufId);

      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.entryType).toBe('FORMAL_EQUITY_ADJUSTMENT');
        for (const line of entry.lines) {
          expect(line.founderId).toBeNull();
        }
      }
    });
  });
});
