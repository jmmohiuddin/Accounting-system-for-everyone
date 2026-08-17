import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AdjustmentItemType } from '@prisma/client';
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
import { ValidationError } from '../../../src/errors/AppError.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * The Adjustment Engine against the REAL database, because every rule
 * worth checking here is one the database itself participates in: the
 * journal-balance trigger judging each posted pair, the Two-Check Rule
 * judging the money location, and the guarded UPDATE that makes posting
 * idempotent (TR-JOB-01).
 *
 * R-06: every posting rule in Document 1 §3.1/§3.2 has a test below
 * asserting its EXACT debit and credit against a hand-computed
 * expectation — not "the entry balances", which any wrong entry also does.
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

/** A live balance for one Chart of Accounts row, computed the only way
 * this system ever computes a balance: SUM(debit) - SUM(credit) over
 * journal_lines (principle A2 — nothing is stored). Positive means a net
 * debit balance, negative a net credit balance. */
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

/** Puts real money in a Money Location so the Two-Check Rule (Trigger 3)
 * has something to approve against — every outflow below would otherwise
 * be rejected for taking the location negative, which is correct
 * behaviour but not what these tests are about. */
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

/** One entry's lines, reduced to the shape a hand-computed expectation is
 * written in: account CODE, debit, credit — resolved through the accounts
 * table so a test never has to know an account id. */
async function linesOf(tx: Prisma.TransactionClient, entryId: string) {
  const lines = await tx.journalLine.findMany({
    where: { journalEntryId: entryId },
    orderBy: { createdAt: 'asc' },
  });
  const accounts = await tx.account.findMany({
    where: { id: { in: lines.map((line) => line.accountId) } },
  });
  const codeById = new Map(accounts.map((a) => [a.id, a.code]));
  return lines.map((line) => ({
    code: codeById.get(line.accountId)!,
    debit: line.debit.toFixed(2),
    credit: line.credit.toFixed(2),
  }));
}

describe.skipIf(!dbAvailable)('AdjustmentServiceImpl — posting rules (live database)', () => {
  // Document 1 §3.1: "I paid ahead for something" -> debit Prepaid
  // Expense (asset), credit money location.
  it('paying ahead debits 1300 Prepayments and credits the money location', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      const { item, sourceEntry, schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, sourceEntry.id)).toEqual([
        { code: '1300', debit: '30000.00', credit: '0.00' },
        { code: '1100', debit: '0.00', credit: '30000.00' },
      ]);
      // The entry that CREATES a prepaid asset is not itself adjusting —
      // a real payment happened on a real date; the releases are the
      // adjusting entries.
      expect(sourceEntry.isAdjusting).toBe(false);
      expect(sourceEntry.sourceType).toBe('prepaid-item');
      expect(sourceEntry.sourceId).toBe(item.id);

      expect(schedule).toHaveLength(3);
      expect(schedule.map((row) => row.amount.toFixed(2))).toEqual([
        '10000.00',
        '10000.00',
        '10000.00',
      ]);
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('30000.00');
    });
  });

  // Document 1 §3.1: "The prepaid period has elapsed" -> debit the
  // expense category, credit Prepaid Expense.
  it('a fired prepaid release debits the expense category and credits 1300, flagged isAdjusting', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      const { schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const posted = await service.postAdjustment({
        scheduleId: schedule[0]!.id,
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, posted.journalEntry.id)).toEqual([
        { code: '6100', debit: '10000.00', credit: '0.00' },
        { code: '1300', debit: '0.00', credit: '10000.00' },
      ]);
      expect(posted.journalEntry.isAdjusting).toBe(true);
      expect(posted.journalEntry.sourceType).toBe('adjustment-schedule');
      expect(posted.journalEntry.sourceId).toBe(schedule[0]!.id);
      // The entry lands on the period it adjusts, not on the day it ran.
      expect(posted.journalEntry.entryDate.toISOString().slice(0, 10)).toBe('2026-01-31');
      expect(posted.schedule.status).toBe('POSTED');
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('20000.00');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('10000.00');
    });
  });

  // Document 1 §3.2: "A customer paid before I delivered" -> debit money
  // location, credit Unearned Revenue. Note what is absent: no revenue.
  it('a customer paying ahead debits the money location and credits 2200, touching no revenue account', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      const { item, sourceEntry } = await service.createDeferredRevenueItem({
        description: 'Annual retainer, ACME',
        totalAmount: '120000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-12-31'),
        periodCount: 12,
        revenueAccountId: (await getSeededAccount(tx, '4300')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, sourceEntry.id)).toEqual([
        { code: '1100', debit: '120000.00', credit: '0.00' },
        { code: '2200', debit: '0.00', credit: '120000.00' },
      ]);
      expect(sourceEntry.isAdjusting).toBe(false);
      expect(sourceEntry.sourceId).toBe(item.id);
      // 2200 is a LIABILITY, so a credit balance shows as negative here.
      expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-120000.00');
      expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('0.00');
    });
  });

  // Document 1 §3.2: "I delivered what was prepaid" -> debit Unearned
  // Revenue, credit the revenue category.
  it('a fired recognition debits 2200 and credits the revenue category, flagged isAdjusting', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      const { schedule } = await service.createDeferredRevenueItem({
        description: 'Annual retainer, ACME',
        totalAmount: '120000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-12-31'),
        periodCount: 12,
        revenueAccountId: (await getSeededAccount(tx, '4300')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const posted = await service.postAdjustment({
        scheduleId: schedule[0]!.id,
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, posted.journalEntry.id)).toEqual([
        { code: '2200', debit: '10000.00', credit: '0.00' },
        { code: '4300', debit: '0.00', credit: '10000.00' },
      ]);
      expect(posted.journalEntry.isAdjusting).toBe(true);
      expect((await balanceOf(tx, '2200')).toFixed(2)).toBe('-110000.00');
      expect((await balanceOf(tx, '4300')).toFixed(2)).toBe('-10000.00');
    });
  });

  // Document 1 §3.2: "I owe it but haven't paid" -> debit the expense
  // category, credit Accrued Liability.
  it('an accrued expense debits the expense category and credits 2600, flagged isAdjusting', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const service = buildService(tx);

      const entry = await service.recordAccruedExpense({
        description: 'December electricity, billed in January',
        amount: '4500.00',
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        entryDate: utc('2026-01-31'),
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, entry.id)).toEqual([
        { code: '6100', debit: '4500.00', credit: '0.00' },
        { code: '2600', debit: '0.00', credit: '4500.00' },
      ]);
      expect(entry.isAdjusting).toBe(true);
      expect((await balanceOf(tx, '2600')).toFixed(2)).toBe('-4500.00');
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('4500.00');
    });
  });

  // Document 1 §3.2: "I paid an accrued amount" -> debit Accrued
  // Liability, credit money location. Deliberately NOT adjusting.
  it('settling an accrued expense debits 2600 and credits the money location, not adjusting', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '50000.00');
      const service = buildService(tx);

      const entry = await service.settleAccruedExpense({
        description: 'December electricity',
        amount: '4500.00',
        moneyAccountId: bank.id,
        entryDate: utc('2026-02-05'),
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, entry.id)).toEqual([
        { code: '2600', debit: '4500.00', credit: '0.00' },
        { code: '1100', debit: '0.00', credit: '4500.00' },
      ]);
      // Recognizing the expense again here would double the cost — the
      // settlement moves a liability, it does not adjust anything.
      expect(entry.isAdjusting).toBe(false);
    });
  });

  // Document 1 §3.2: "I earned it but haven't billed yet" -> debit
  // Accrued Revenue (asset), credit the revenue category.
  it('accrued revenue debits 1400 and credits the revenue category, flagged isAdjusting', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const service = buildService(tx);

      const entry = await service.recordAccruedRevenue({
        description: 'Work delivered in December, invoiced in January',
        amount: '18000.00',
        revenueAccountId: (await getSeededAccount(tx, '4400')).id,
        entryDate: utc('2026-01-31'),
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, entry.id)).toEqual([
        { code: '1400', debit: '18000.00', credit: '0.00' },
        { code: '4400', debit: '0.00', credit: '18000.00' },
      ]);
      expect(entry.isAdjusting).toBe(true);
      expect((await balanceOf(tx, '1400')).toFixed(2)).toBe('18000.00');
    });
  });

  it('collecting accrued revenue debits the money location and credits 1400, clearing it', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      await service.recordAccruedRevenue({
        description: 'Work delivered in December',
        amount: '18000.00',
        revenueAccountId: (await getSeededAccount(tx, '4400')).id,
        entryDate: utc('2026-01-31'),
        createdByFounderId: maruf.id,
      });
      const entry = await service.collectAccruedRevenue({
        description: 'Work delivered in December',
        amount: '18000.00',
        moneyAccountId: bank.id,
        entryDate: utc('2026-02-20'),
        createdByFounderId: maruf.id,
      });

      expect(await linesOf(tx, entry.id)).toEqual([
        { code: '1100', debit: '18000.00', credit: '0.00' },
        { code: '1400', debit: '0.00', credit: '18000.00' },
      ]);
      expect(entry.isAdjusting).toBe(false);
      expect((await balanceOf(tx, '1400')).toFixed(2)).toBe('0.00');
    });
  });

  it('refuses a category account of the wrong type', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const service = buildService(tx);

      await expect(
        service.recordAccruedExpense({
          description: 'Miscategorised',
          amount: '100.00',
          // 2600 is the LIABILITY side of this very entry — posting the
          // debit there too would balance and mean nothing.
          expenseAccountId: (await getSeededAccount(tx, '2600')).id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toThrow(ValidationError);
    });
  });
});

describe.skipIf(!dbAvailable)('AdjustmentServiceImpl — idempotency (TR-JOB-01)', () => {
  it('posting the same schedule row twice posts exactly one entry', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      const { schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      const row = schedule[0]!;

      const first = await service.postAdjustment({
        scheduleId: row.id,
        createdByFounderId: maruf.id,
      });
      const second = await service.postAdjustment({
        scheduleId: row.id,
        createdByFounderId: maruf.id,
      });

      expect(first.alreadyPosted).toBe(false);
      expect(second.alreadyPosted).toBe(true);
      // The SAME entry, not a second one that happens to look alike.
      expect(second.journalEntry.id).toBe(first.journalEntry.id);
      expect(second.journalEntry.referenceNumber).toBe(first.journalEntry.referenceNumber);

      const produced = await tx.journalEntry.findMany({
        where: { sourceType: 'adjustment-schedule', sourceId: row.id },
      });
      expect(produced).toHaveLength(1);

      // And the ledger says so too: one release, not two.
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('10000.00');
      expect((await balanceOf(tx, '1300')).toFixed(2)).toBe('20000.00');
    });
  });

  it('a skipped row never posts, and a posted row can never be skipped', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      const { schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const skipped = await service.skipAdjustment(schedule[2]!.id);
      expect(skipped.status).toBe('SKIPPED');
      await expect(
        service.postAdjustment({ scheduleId: schedule[2]!.id, createdByFounderId: maruf.id }),
      ).rejects.toThrow(ValidationError);

      await service.postAdjustment({ scheduleId: schedule[0]!.id, createdByFounderId: maruf.id });
      await expect(service.skipAdjustment(schedule[0]!.id)).rejects.toThrow(ValidationError);
    });
  });

  it('regenerating a schedule returns the existing plan rather than duplicating it', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      const { item, schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const again = await service.generatePrepaidSchedule(item);
      expect(again.map((row) => row.id).sort()).toEqual(schedule.map((row) => row.id).sort());
      expect(await tx.adjustmentSchedule.count({ where: { itemId: item.id } })).toBe(3);
    });
  });
});

describe.skipIf(!dbAvailable)('AdjustmentServiceImpl — proposals (TR-ADJ-01, FR-135)', () => {
  it('proposes only what is DUE in the window, with its entry and its explanation', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await service.createDeferredRevenueItem({
        description: 'Annual retainer, ACME',
        totalAmount: '120000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-12-31'),
        periodCount: 12,
        revenueAccountId: (await getSeededAccount(tx, '4300')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const february = await service.proposeAdjustments(utc('2026-02-01'), utc('2026-02-28'));

      // Exactly two: February's rent release and February's retainer
      // recognition. January's and March's periods do not end in this
      // window, so they are not yet due.
      expect(descriptionsOf(february)).toEqual(['Annual retainer, ACME', 'Office rent, Q1 2026']);

      const rent = february.find((p) => p.itemType === 'PREPAID_EXPENSE')!;
      expect(rent.amount.toFixed(2)).toBe('10000.00');
      expect(rent.debit.accountCode).toBe('6100');
      expect(rent.credit.accountCode).toBe('1300');
      expect(rent.explanation).toContain('10000.00');
      expect(rent.explanation).toContain('Prepayments');
      expect(rent.explanation).toContain('assets are overstated');

      const retainer = february.find((p) => p.itemType === 'DEFERRED_REVENUE')!;
      expect(retainer.amount.toFixed(2)).toBe('10000.00');
      expect(retainer.debit.accountCode).toBe('2200');
      expect(retainer.credit.accountCode).toBe('4300');
      expect(retainer.explanation).toContain('liabilities are overstated');

      // Nothing posted: a proposal is a proposal (TR-ADJ-01).
      expect((await balanceOf(tx, '6100')).toFixed(2)).toBe('0.00');
      expect(await tx.adjustmentSchedule.count({ where: { status: 'POSTED' } })).toBe(0);
    });
  });

  it('drops a row from the proposals once it has posted', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      await fundBank(tx, maruf.id, bank.id, '100000.00');
      const service = buildService(tx);

      const { schedule } = await service.createPrepaidItem({
        description: 'Office rent, Q1 2026',
        totalAmount: '30000.00',
        coverageStart: utc('2026-01-01'),
        coverageEnd: utc('2026-03-31'),
        periodCount: 3,
        expenseAccountId: (await getSeededAccount(tx, '6100')).id,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect(await service.proposeAdjustments(utc('2026-01-01'), utc('2026-01-31'))).toHaveLength(
        1,
      );
      await service.postAdjustment({ scheduleId: schedule[0]!.id, createdByFounderId: maruf.id });
      expect(await service.proposeAdjustments(utc('2026-01-01'), utc('2026-01-31'))).toHaveLength(
        0,
      );
    });
  });
});

/** Sorted, so the assertion is about WHICH items were proposed and not
 * about the order the proposal list happened to come back in — that order
 * has its own assertion inside proposeAdjustments' own sort. */
function descriptionsOf(
  proposals: { description: string; itemType: AdjustmentItemType }[],
): string[] {
  return proposals.map((p) => p.description).sort();
}
