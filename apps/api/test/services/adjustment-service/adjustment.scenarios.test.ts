import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaPrepaidItemRepository } from '../../../src/repositories/prepaid-item-repository/prepaid-item.repository.js';
import { PrismaDeferredRevenueItemRepository } from '../../../src/repositories/deferred-revenue-repository/deferred-revenue.repository.js';
import { PrismaAdjustmentScheduleRepository } from '../../../src/repositories/adjustment-schedule-repository/adjustment-schedule.repository.js';
import { PrismaAdjustmentUnitOfWork } from '../../../src/repositories/adjustment-unit-of-work/adjustment-unit-of-work.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { AdjustmentServiceImpl } from '../../../src/services/adjustment-service/adjustment.service.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * Document 3's adjustment scenarios, end to end against the real
 * database, with every figure hand-computed and asserted at EACH STEP —
 * not only at the end, because "it came out right eventually" would also
 * be true of a schedule that released the wrong amounts in the wrong
 * months and happened to sum correctly.
 *
 *   S-10  a quarter's rent paid in advance, released monthly
 *   S-11  an annual retainer received in advance, recognized monthly
 *   S-12  an expense incurred in one period and paid in the next,
 *         NETTING TO ZERO once settled
 */

const dbAvailable = await isLiveDatabaseAvailable();

function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function buildService(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  return new AdjustmentServiceImpl(
    new PrismaPrepaidItemRepository(tx),
    new PrismaDeferredRevenueItemRepository(tx),
    new PrismaAdjustmentScheduleRepository(tx),
    accounts,
    new AccountResolverImpl(accounts),
    new PrismaMoneyAccountRepository(tx),
    new PrismaJournalRepository(tx),
    new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx))),
    new PrismaAdjustmentUnitOfWork(txAsClient(tx)),
  );
}

/** SUM(debit) - SUM(credit) over journal_lines — the only way a balance is
 * ever computed in this system (principle A2). */
async function balanceOf(
  tx: Prisma.TransactionClient,
  accountCode: string,
): Promise<Prisma.Decimal> {
  const account = await getSeededAccount(tx, accountCode);
  const lines = await tx.journalLine.findMany({ where: { accountId: account.id } });
  return lines.reduce(
    (total, line) => total.plus(line.debit).minus(line.credit),
    new Prisma.Decimal(0),
  );
}

/** The whole ledger's debits and credits. Asserted alongside the specific
 * account balances because an adjustment that got the accounts right and
 * the totals wrong would be a different, worse bug. */
async function trialBalance(tx: Prisma.TransactionClient) {
  const lines = await tx.journalLine.findMany();
  return lines.reduce(
    (totals, line) => ({
      debit: totals.debit.plus(line.debit),
      credit: totals.credit.plus(line.credit),
    }),
    { debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(0) },
  );
}

async function fundBank(
  tx: Prisma.TransactionClient,
  founderId: string,
  moneyAccountId: string,
  amount: string,
) {
  const posting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));
  await posting.post({
    entryType: 'CAPITAL_CONTRIBUTION',
    entryDate: utc('2026-01-01'),
    createdByFounderId: founderId,
    lines: [
      { accountId: (await getSeededAccount(tx, '1100')).id, debit: amount, moneyAccountId },
      { accountId: (await getSeededAccount(tx, '3100')).id, credit: amount, founderId },
    ],
  });
}

describe.skipIf(!dbAvailable)('S-10 — a quarter of rent paid in advance, released monthly', () => {
  /**
   * Deliberately 100,000.00 over three months, which does NOT divide
   * evenly: 100000.00 / 3 = 33333.333... Hand-computed against the proof
   * in rounding.ts —
   *
   *   T = 10,000,000 paisa, N = 3
   *   q = floor(10,000,000 / 3) = 3,333,333 paisa = 33,333.33
   *   r = 10,000,000 - 9,999,999 = 1 paisa = 0.01
   *
   * so the plan is 33,333.33 / 33,333.33 / 33,333.34, and the third
   * release is the one that empties 1300 to EXACTLY zero. A schedule that
   * released 33,333.33 three times would strand a paisa on the balance
   * sheet permanently.
   */
  it('releases month by month and closes 1300 Prepayments to exactly zero', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '500000.00');
      const service = buildService(tx);

      const { schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026 (paid 1 January)',
        totalAmount: '100000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      // Step 0 — paid, nothing yet expensed. The asset is the whole
      // amount; the P&L has not been touched.
      expect(schedule.map((row) => row.amount.toFixed(2))).toEqual([
        '33333.33',
        '33333.33',
        '33333.34',
      ]);
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('100000.00');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('0.00');
      expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('400000.00');

      // Step 1 — January elapses.
      await service.postAdjustment({ scheduleId: schedule[0]!.id, createdByFounderId: maruf.id });
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('66666.67');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('33333.33');

      // Step 2 — February elapses.
      await service.postAdjustment({ scheduleId: schedule[1]!.id, createdByFounderId: maruf.id });
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('33333.34');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('66666.66');

      // Step 3 — March elapses, carrying the 0.01 residual. The prepaid
      // asset is gone and the whole cost is in the P&L, to the paisa.
      await service.postAdjustment({ scheduleId: schedule[2]!.id, createdByFounderId: maruf.id });
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('0.00');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('100000.00');
      // Cash moved once, in January, and never again — the releases are
      // adjusting entries, not payments.
      expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('400000.00');

      const totals = await trialBalance(tx);
      expect(totals.debit.toFixed(2)).toBe(totals.credit.toFixed(2));

      // Every release is flagged as adjusting (AC-186); the payment that
      // created the asset is not.
      const adjusting = await tx.journalEntry.findMany({ where: { isAdjusting: true } });
      expect(adjusting).toHaveLength(3);
    });
  });
});

describe.skipIf(!dbAvailable)(
  'S-11 — an annual retainer received in advance, recognized monthly',
  () => {
    it('recognizes 10,000.00 a month and closes 2200 Deferred Revenue to exactly zero', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await createTestMoneyAccount(tx);
        const service = buildService(tx);

        // 120,000.00 for twelve months of retainer, paid up front on
        // 1 January. Hand-computed: 120000.00 / 12 = 10000.00 exactly, so
        // there is no residual to place here.
        const { schedule } = await service.createDeferredRevenueItem({
          description: 'Annual retainer, ACME Ltd',
          totalAmount: '120000.00',
          coverageStart: utc('2026-01-01'),
          coverageEnd: utc('2026-12-31'),
          periodCount: 12,
          revenueAccountId: (await getSeededAccount(tx, '4300')).id,
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        });

        // Step 0 — cash in hand, nothing earned. This is the whole point of
        // the register: the business has the money and owes the work.
        expect(schedule).toHaveLength(12);
        expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('120000.00');
        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-120000.00');
        expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('0.00');

        // Step 1 — one quarter delivered.
        for (const row of schedule.slice(0, 3)) {
          await service.postAdjustment({ scheduleId: row.id, createdByFounderId: maruf.id });
        }
        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-90000.00');
        expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('-30000.00');

        // Step 2 — half the year delivered.
        for (const row of schedule.slice(3, 6)) {
          await service.postAdjustment({ scheduleId: row.id, createdByFounderId: maruf.id });
        }
        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-60000.00');
        expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('-60000.00');

        // Step 3 — the year is delivered. The liability is gone, the
        // revenue is all recognized, and cash never moved again.
        for (const row of schedule.slice(6)) {
          await service.postAdjustment({ scheduleId: row.id, createdByFounderId: maruf.id });
        }
        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('0.00');
        expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('-120000.00');
        expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('120000.00');

        const totals = await trialBalance(tx);
        expect(totals.debit.toFixed(2)).toBe(totals.credit.toFixed(2));
      });
    });

    it('recognizes an amount that does not divide evenly without losing a paisa', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await createTestMoneyAccount(tx);
        const service = buildService(tx);

        // 1000.00 over three months — the uneven-division case, run all the
        // way through the ledger: 333.33 / 333.33 / 333.34.
        const { schedule } = await service.createDeferredRevenueItem({
          description: 'Quarterly support retainer',
          totalAmount: '1000.00',
          coverageStart: utc('2026-01-01'),
          coverageEnd: utc('2026-03-31'),
          periodCount: 3,
          revenueAccountId: (await getSeededAccount(tx, '4300')).id,
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        });

        expect(schedule.map((row) => row.amount.toFixed(2))).toEqual([
          '333.33',
          '333.33',
          '333.34',
        ]);

        await service.postAdjustment({ scheduleId: schedule[0]!.id, createdByFounderId: maruf.id });
        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-666.67');
        await service.postAdjustment({ scheduleId: schedule[1]!.id, createdByFounderId: maruf.id });
        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-333.34');
        await service.postAdjustment({ scheduleId: schedule[2]!.id, createdByFounderId: maruf.id });

        expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('0.00');
        expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('-1000.00');
      });
    });
  },
);

describe.skipIf(!dbAvailable)('S-12 — incurred in one period, paid in the next', () => {
  /**
   * The scenario that proves an accrual is a timing device and nothing
   * more. January's statements must carry the cost; February's must carry
   * the cash; and once settled, 2600 Accrued Expenses must net to EXACTLY
   * zero with the expense counted ONCE, not twice.
   */
  it('accrues in January, settles in February, and nets 2600 to zero with the cost counted once', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '50000.00');
      const service = buildService(tx);

      const openingBank = await balanceOf(tx, '1100');
      expect(openingBank.toFixed(2)).toBe('50000.00');

      // Step 1 — 31 January. The electricity was used in January; the
      // bill arrives in February. Without this entry January's profit is
      // overstated by 4,500.00.
      const accrual = await service.recordAccruedExpense({
        description: 'January electricity, billed in February',
        amount: '4500.00',
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        entryDate: utc('2026-01-31'),
        createdByFounderId: maruf.id,
      });

      expect(accrual.isAdjusting).toBe(true);
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('4500.00');
      expect((await balanceOf(tx, '2600')).toFixed(2)).toBe('-4500.00');
      // Cash has not moved. That is exactly the point.
      expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('50000.00');

      // Step 2 — 10 February, the bill is paid. The liability clears; the
      // expense is NOT touched again.
      const settlement = await service.settleAccruedExpense({
        description: 'January electricity',
        amount: '4500.00',
        moneyAccountId: bank.id,
        entryDate: utc('2026-02-10'),
        createdByFounderId: maruf.id,
      });

      expect(settlement.isAdjusting).toBe(false);
      expect((await balanceOf(tx, '2600')).toFixed(2)).toBe('0.00');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('4500.00');
      expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('45500.00');

      // The pair, taken together, moved cash and expense once each and
      // left the liability at nothing — which is what "nets to zero"
      // means and what makes double-counting visible if it ever happens.
      const accrualLines = await tx.journalLine.findMany({
        where: { journalEntryId: { in: [accrual.id, settlement.id] } },
      });
      const netByAccount = accrualLines.reduce((totals, line) => {
        const running = totals.get(line.accountId) ?? new Prisma.Decimal(0);
        totals.set(line.accountId, running.plus(line.debit).minus(line.credit));
        return totals;
      }, new Map<string, Prisma.Decimal>());
      const accruedLiability = await getSeededAccount(tx, '2600');
      expect(netByAccount.get(accruedLiability.id)!.toFixed(2)).toBe('0.00');

      const totals = await trialBalance(tx);
      expect(totals.debit.toFixed(2)).toBe(totals.credit.toFixed(2));
    });
  });

  it('mirrors on the revenue side: accrued in January, collected in February, 1400 nets to zero', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      await service.recordAccruedRevenue({
        description: 'January consulting, invoiced in February',
        amount: '18000.00',
        revenueAccountId: (await getSeededAccount(tx, '4400')).id,
        entryDate: utc('2026-01-31'),
        createdByFounderId: maruf.id,
      });
      expect((await balanceOf(tx, '1400')).toFixed(2)).toBe('18000.00');
      expect((await balanceOf(tx, '4400')).toFixed(2)).toBe('-18000.00');
      expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('0.00');

      await service.collectAccruedRevenue({
        description: 'January consulting',
        amount: '18000.00',
        moneyAccountId: bank.id,
        entryDate: utc('2026-02-20'),
        createdByFounderId: maruf.id,
      });

      expect((await balanceOf(tx, '1400')).toFixed(2)).toBe('0.00');
      // Revenue is still counted exactly once, in the period it was
      // earned — collecting it is not a second sale.
      expect((await balanceOf(tx, '4400')).toFixed(2)).toBe('-18000.00');
      expect((await balanceOf(tx, '1100')).toFixed(2)).toBe('18000.00');
    });
  });
});
