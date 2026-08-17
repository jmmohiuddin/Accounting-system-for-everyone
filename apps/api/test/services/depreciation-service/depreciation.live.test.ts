import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { PrismaAssetRepository } from '../../../src/repositories/asset-repository/asset.repository.js';
import { PrismaAssetCategoryRepository } from '../../../src/repositories/asset-category-repository/asset-category.repository.js';
import { PrismaDepreciationScheduleRepository } from '../../../src/repositories/depreciation-schedule-repository/depreciation-schedule.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaAssetUnitOfWork } from '../../../src/repositories/asset-unit-of-work/asset-unit-of-work.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { AssetRegisterServiceImpl } from '../../../src/services/asset-register-service/asset-register.service.js';
import { DepreciationServiceImpl } from '../../../src/services/depreciation-service/depreciation.service.js';
import { checkDepreciationWithinCeiling } from '../../../src/services/depreciation-service/inv-13.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE SEAM, against a real database
 * ═══════════════════════════════════════════════════════════════════════
 *
 * `asset-register.service.test.ts` proves disposal does the right thing
 * with an accumulated-depreciation figure, using a figure PLANTED in a
 * fake. `depreciation.service.test.ts` proves the engine posts entries
 * carrying the right stamp, into a fake ledger.
 *
 * Neither can prove the two MEET — that the entries the engine actually
 * writes are the entries the disposal reader actually finds. That join is
 * a `sourceType`/`sourceId` filter over `journal_lines` against a shared
 * contra account, and it is exactly the kind of thing that works in two
 * fakes and fails in Postgres. AUD-07 was live in this codebase for months
 * precisely because nothing tested the join.
 *
 * So this suite posts real depreciation through the real posting gateway
 * into a real ledger, then disposes the asset and requires the gain or
 * loss to reflect what was actually posted.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function build(tx: Prisma.TransactionClient) {
  const assets = new PrismaAssetRepository(tx);
  const schedules = new PrismaDepreciationScheduleRepository(tx);
  const journalLines = new PrismaJournalLineRepository(tx);
  const resolver = new AccountResolverImpl(new PrismaAccountRepository(tx));
  const journalPosting = new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx)));
  const assetUow = new PrismaAssetUnitOfWork(txAsClient(tx));

  return {
    register: new AssetRegisterServiceImpl(
      assets,
      resolver,
      new PrismaMoneyAccountRepository(tx),
      journalPosting,
      assetUow,
      undefined,
      journalLines,
      new PrismaAssetCategoryRepository(tx),
    ),
    depreciation: new DepreciationServiceImpl(
      assets,
      schedules,
      journalPosting,
      assetUow,
      undefined,
      journalLines,
      resolver,
      txAsClient(tx),
    ),
    journalPosting,
    schedules,
  };
}

async function fundAndAcquire(
  tx: Prisma.TransactionClient,
  opts: {
    categoryName?: string;
    cost?: string;
    usefulLifeMonths?: number;
    salvageValue?: string;
  } = {},
) {
  const { maruf } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx);
  const { register, depreciation, journalPosting, schedules } = build(tx);

  await journalPosting.post({
    entryType: 'CAPITAL_CONTRIBUTION',
    createdByFounderId: maruf.id,
    lines: [
      {
        accountId: (await getSeededAccount(tx, '1100')).id,
        debit: '1000000.00',
        moneyAccountId: bank.id,
      },
      { accountId: (await getSeededAccount(tx, '3100')).id, credit: '1000000.00' },
    ],
  });

  const category = await tx.assetCategory.findUniqueOrThrow({
    where: { name: opts.categoryName ?? 'VEHICLE' },
  });

  const asset = await register.acquireAsset({
    name: 'Delivery Van',
    categoryId: category.id,
    cost: opts.cost ?? '60000.00',
    salvageValue: opts.salvageValue ?? '0.00',
    usefulLifeMonths: opts.usefulLifeMonths ?? 60,
    // Deliberately in the past so periods are already due. The seeded
    // fiscal period is the current Bangladesh statutory year (July–June),
    // so a date inside the last few months is both due and postable.
    purchaseDate: monthsAgo(3),
    moneyAccountId: bank.id,
    createdByFounderId: maruf.id,
  });

  return { asset, bank, maruf, register, depreciation, schedules };
}

/** The first of the month, `n` whole months back from today — always
 * inside the seeded fiscal year for any n up to about five, and never a
 * 29/30/31 that could clamp. */
function monthsAgo(n: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1));
}

describe.skipIf(!dbAvailable)('Depreciation engine (live database)', () => {
  it('posts a real entry whose lines are Dr Depreciation / Cr Accumulated Depreciation', async () => {
    await withRollback(async (tx) => {
      const { asset, depreciation } = await fundAndAcquire(tx);

      const result = await depreciation.postDuePeriods({ onOrBefore: new Date() });

      expect(result.failed).toEqual([]);
      expect(result.posted.length).toBeGreaterThan(0);

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: result.posted[0]!.entryId },
        include: { lines: true },
      });

      // HAND-COMPUTED: 60,000.00 over 60 months with no salvage is 1,000.00
      // a month.
      const expense = await getSeededAccount(tx, '6700');
      const accumulated = await getSeededAccount(tx, '1550');
      const debit = entry.lines.find((l) => l.debit.greaterThan(0))!;
      const credit = entry.lines.find((l) => l.credit.greaterThan(0))!;

      expect(entry.lines).toHaveLength(2);
      expect(debit.accountId).toBe(expense.id);
      expect(debit.debit.toFixed(2)).toBe('1000.00');
      expect(credit.accountId).toBe(accumulated.id);
      expect(credit.credit.toFixed(2)).toBe('1000.00');
      // No money moved, on either side. That is the whole point of the
      // entry.
      expect(entry.lines.every((l) => l.moneyAccountId === null)).toBe(true);

      // TR-ADJ-02, and the stamp the disposal reader depends on.
      expect(entry.isAdjusting).toBe(true);
      expect(entry.sourceType).toBe('ASSET');
      expect(entry.sourceId).toBe(asset.id);
    });
  });

  /**
   * THE test this whole suite exists for.
   *
   * Depreciation is posted through the real gateway; the disposal then
   * reads it back out of the real ledger through
   * `accumulatedDepreciationFor`. If the stamp the engine writes and the
   * filter the reader applies ever disagree, the reader returns zero, the
   * disposal measures against original cost, and this test is what says so.
   */
  it('a disposal measures gain or loss against depreciation THE ENGINE ACTUALLY POSTED', async () => {
    await withRollback(async (tx) => {
      const { asset, bank, maruf, register, depreciation } = await fundAndAcquire(tx);

      const posted = await depreciation.postDuePeriods({ onOrBefore: new Date() });
      const monthsPosted = posted.posted.length;
      expect(monthsPosted).toBeGreaterThan(0);

      // HAND-COMPUTED from what actually posted: `monthsPosted` months at
      // 1,000.00 each.
      const accumulated = new Prisma.Decimal(1000).times(monthsPosted);
      const bookValue = new Prisma.Decimal('60000.00').minus(accumulated);

      // Sell for 1,000.00 ABOVE book value. Under the old cost-based rule
      // this same sale would have been a LOSS of `accumulated − 1,000.00`;
      // it is a 1,000.00 GAIN.
      const proceeds = bookValue.plus(1000);

      const preview = await depreciation.previewDisposal(asset.id, proceeds.toFixed(2));
      expect(preview.accumulatedDepreciation.toFixed(2)).toBe(accumulated.toFixed(2));
      expect(preview.netBookValue.toFixed(2)).toBe(bookValue.toFixed(2));
      expect(preview.gainLoss.toFixed(2)).toBe('1000.00');
      expect(preview.outcome).toBe('GAIN');

      const disposed = await register.disposeAsset({
        assetId: asset.id,
        disposalProceeds: proceeds.toFixed(2),
        moneyAccountId: bank.id,
        disposedByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: disposed.disposalJournalEntryId! },
        include: { lines: true },
      });

      const accumulatedAccount = await getSeededAccount(tx, '1550');
      const fixedAssets = await getSeededAccount(tx, '1500');
      const gainAccount = await getSeededAccount(tx, '7100');

      // Four lines: the money in, the contra account cleared at its FULL
      // balance, the asset out at FULL cost, and the gain as the balancing
      // amount.
      expect(entry.lines).toHaveLength(4);
      expect(entry.lines.find((l) => l.accountId === accumulatedAccount.id)!.debit.toFixed(2)).toBe(
        accumulated.toFixed(2),
      );
      expect(entry.lines.find((l) => l.accountId === fixedAssets.id)!.credit.toFixed(2)).toBe(
        '60000.00',
      );
      expect(entry.lines.find((l) => l.accountId === gainAccount.id)!.credit.toFixed(2)).toBe(
        '1000.00',
      );

      // And the contra account is left with NOTHING against this asset —
      // no stranded accumulated depreciation for an asset that no longer
      // exists.
      const remaining = await tx.journalLine.aggregate({
        where: {
          accountId: accumulatedAccount.id,
          journalEntry: { sourceType: 'ASSET', sourceId: asset.id },
        },
        _sum: { debit: true, credit: true },
      });
      const net = (remaining._sum.credit ?? new Prisma.Decimal(0)).minus(
        remaining._sum.debit ?? new Prisma.Decimal(0),
      );
      // The disposal entry is deliberately NOT stamped (see
      // accumulated-depreciation.ts), so this nets to the full accumulated
      // balance rather than to zero — the stamped entries are the
      // depreciation ones only. What matters is that the DISPOSAL debited
      // the whole of it back out, which the line assertion above proves.
      expect(net.toFixed(2)).toBe(accumulated.toFixed(2));
    });
  });

  it('TR-JOB-01 in Postgres: the same call twice posts once', async () => {
    await withRollback(async (tx) => {
      const { asset, depreciation } = await fundAndAcquire(tx);

      const first = await depreciation.postDuePeriods({ onOrBefore: new Date() });
      const second = await depreciation.postDuePeriods({ onOrBefore: new Date() });

      expect(first.posted.length).toBeGreaterThan(0);
      expect(second.posted).toEqual([]);

      // One entry per period, counted from the LEDGER rather than from the
      // service's own report.
      const entries = await tx.journalEntry.count({
        where: { sourceType: 'ASSET', sourceId: asset.id, entryType: 'EXPENSE' },
      });
      expect(entries).toBe(first.posted.length);
    });
  });

  it('the UNIQUE index makes a second link impossible even with the service bypassed', async () => {
    await withRollback(async (tx) => {
      const { asset, depreciation, schedules } = await fundAndAcquire(tx);
      const posted = await depreciation.postDuePeriods({ onOrBefore: new Date() });
      const rows = await schedules.findByAssetId(asset.id);
      const alreadyPosted = rows.find((r) => r.status === 'POSTED')!;
      const stillScheduled = rows.find((r) => r.status === 'SCHEDULED')!;

      // Layer 3 of TR-JOB-01, with every line of application code above it
      // removed: point a SECOND schedule row at an entry that is already
      // spoken for, straight through Prisma.
      await expect(
        tx.depreciationSchedule.update({
          where: { id: stillScheduled.id },
          data: {
            journalEntryId: alreadyPosted.journalEntryId,
            postedAt: new Date(),
            status: 'POSTED',
          },
        }),
      ).rejects.toThrow();

      expect(posted.posted.length).toBeGreaterThan(0);
    });
  });

  it('INV-13 passes on a correctly depreciated asset and FAILS on an over-depreciated one', async () => {
    await withRollback(async (tx) => {
      const { asset, depreciation, maruf } = await fundAndAcquire(tx);
      await depreciation.postDuePeriods({ onOrBefore: new Date() });

      // R-09 / TR-VER-02: a check that cannot fail is worse than a missing
      // one. This half proves it PASSES on real, correct data.
      const clean = await checkDepreciationWithinCeiling(tx);
      expect(clean.status).toBe('PASS');

      // Now manufacture the corruption the check exists to find: a
      // hand-posted entry that credits accumulated depreciation far past
      // `cost − salvage`, stamped to this asset. The entry BALANCES, so
      // nothing else in the verification engine notices.
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      await journalPosting.post({
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
        reason: 'Manufactured over-depreciation',
        sourceType: 'ASSET',
        sourceId: asset.id,
        isAdjusting: true,
        lines: [
          { accountId: (await getSeededAccount(tx, '6700')).id, debit: '90000.00' },
          { accountId: (await getSeededAccount(tx, '1550')).id, credit: '90000.00' },
        ],
      });

      const corrupted = await checkDepreciationWithinCeiling(tx);
      expect(corrupted.status).toBe('FAIL');
      expect(corrupted.message).toContain('depreciated past their salvage value');
      expect((corrupted.details as unknown[]).length).toBe(1);
    });
  });

  it('an intangible amortizes to its own accounts, over the shorter of its two lives', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const { register, depreciation, journalPosting } = build(tx);

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '1000000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '1000000.00' },
        ],
      });

      const category = await tx.assetCategory.findUniqueOrThrow({ where: { name: 'PATENT' } });
      const patent = await register.acquireAsset({
        name: 'Widget Patent',
        categoryId: category.id,
        cost: '240000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 240,
        legalLifeMonths: 120,
        purchaseDate: monthsAgo(2),
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const schedule = await tx.depreciationSchedule.findMany({
        where: { assetId: patent.id },
        orderBy: { periodNumber: 'asc' },
      });
      // TR-DEP-02: 120 periods, not 240 — the legal life is shorter and
      // therefore governs, and every row records that it did.
      expect(schedule).toHaveLength(120);
      expect(schedule.every((row) => row.governingLife === 'LEGAL')).toBe(true);

      const result = await depreciation.postDuePeriods({ onOrBefore: new Date() });
      expect(result.failed).toEqual([]);

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: result.posted[0]!.entryId },
        include: { lines: true },
      });

      // HAND-COMPUTED: 240,000.00 / 120 = 2,000.00 a month, debited to
      // AMORTIZATION (6750) and credited to ACCUMULATED AMORTIZATION
      // (1650) — never to the depreciation pair.
      const amortizationExpense = await getSeededAccount(tx, '6750');
      const accumulatedAmortization = await getSeededAccount(tx, '1650');
      expect(entry.lines.find((l) => l.debit.greaterThan(0))!.accountId).toBe(
        amortizationExpense.id,
      );
      expect(entry.lines.find((l) => l.debit.greaterThan(0))!.debit.toFixed(2)).toBe('2000.00');
      expect(entry.lines.find((l) => l.credit.greaterThan(0))!.accountId).toBe(
        accumulatedAmortization.id,
      );
    });
  });

  it('the FR-116 schedule report reads depreciation from the LEDGER, not from the plan', async () => {
    await withRollback(async (tx) => {
      const { depreciation } = await fundAndAcquire(tx);

      // Before anything posts: the plan has 60 rows, and the report says
      // ZERO depreciation. That is the truth — the plan is not the ledger,
      // and a report that showed what the plan predicted could not be
      // reconciled against a trial balance.
      const before = await depreciation.getAssetScheduleReport({ assetClass: 'TANGIBLE' });
      const beforeTotal = before.totals;
      expect(beforeTotal.accumulatedDepreciation.toFixed(2)).toBe('0.00');
      expect(beforeTotal.netBookValue.toFixed(2)).toBe(beforeTotal.cost.toFixed(2));

      const posted = await depreciation.postDuePeriods({ onOrBefore: new Date() });
      const expected = new Prisma.Decimal(1000).times(posted.posted.length);

      const after = await depreciation.getAssetScheduleReport({ assetClass: 'TANGIBLE' });
      expect(after.totals.accumulatedDepreciation.toFixed(2)).toBe(expected.toFixed(2));
      expect(after.totals.netBookValue.toFixed(2)).toBe(
        after.totals.cost.minus(expected).toFixed(2),
      );
      expect(after.title).toBe('Fixed Asset Schedule');
      // Every category row's assets sum to the category, and the categories
      // sum to the total — the property an accountant checks first.
      const categorySum = after.categories.reduce(
        (sum, c) => sum.plus(c.netBookValue),
        new Prisma.Decimal(0),
      );
      expect(categorySum.toFixed(2)).toBe(after.totals.netBookValue.toFixed(2));
    });
  });
});
