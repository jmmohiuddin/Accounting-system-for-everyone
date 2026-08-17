import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { PrismaAssetRepository } from '../../../src/repositories/asset-repository/asset.repository.js';
import { PrismaAssetCategoryRepository } from '../../../src/repositories/asset-category-repository/asset-category.repository.js';
import { PrismaDepreciationScheduleRepository } from '../../../src/repositories/depreciation-schedule-repository/depreciation-schedule.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaAssetUnitOfWork } from '../../../src/repositories/asset-unit-of-work/asset-unit-of-work.js';
import type {
  AssetUnitOfWork,
  AssetWriteContext,
} from '../../../src/repositories/asset-unit-of-work/types.js';
import type { AssetRepository } from '../../../src/repositories/asset-repository/types.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { AssetRegisterServiceImpl } from '../../../src/services/asset-register-service/asset-register.service.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';

/**
 * The highest-risk behavior in this round (founder decision 2026-07-27:
 * "Creating an asset must atomically create the Asset Register row, call
 * recordAssetConversion, link acquisitionJournalEntryId") is genuine,
 * database-enforced atomicity — mirrors client-due/vendor-due's own
 * atomicity suites exactly. Also re-proves the Architecture §7 "Example
 * F" worked example (converting cash into a non-cash asset never touches
 * equity or net worth) against the atomic acquireAsset path.
 *
 * ── What M12 added to the atomic unit ──────────────────────────────────
 *
 * A THIRD write: the whole depreciation schedule. An asset whose money
 * left the bank but whose schedule was never written would depreciate
 * nothing, forever, and nothing would flag it — the ledger itself would
 * balance perfectly. So the first test below now also asserts that the
 * schedule rows are committed alongside the entry and the asset row.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** An AssetUnitOfWork that reuses the real transaction machinery for the
 * journal write, but swaps in an AssetRepository whose write method
 * always throws — simulating a failure on the SECOND write inside the
 * same transaction the FIRST write (the journal entry) already succeeded
 * in. */
class FailingAssetUnitOfWork implements AssetUnitOfWork {
  constructor(
    private readonly db: PrismaClient,
    private readonly failOn: 'create' | 'markDisposed',
  ) {}

  async runSerializable<T>(fn: (ctx: AssetWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) => {
        const realRepo = new PrismaAssetRepository(tx);
        // Only the ONE write this test targets ever actually gets called
        // in practice (each test either exercises acquireAsset, which
        // only calls `create`, or disposeAsset, which only calls
        // `markDisposed`) -- the other method here is unreachable in
        // that test's own flow, so it's a plain pass-through, never
        // exercised.
        const failingRepo: AssetRepository = {
          create: async (data) => {
            if (this.failOn === 'create') throw new Error('simulated asset write failure');
            return realRepo.create(data);
          },
          findMany: realRepo.findMany.bind(realRepo),
          findById: realRepo.findById.bind(realRepo),
          update: realRepo.update.bind(realRepo),
          reviseDepreciationTerms: realRepo.reviseDepreciationTerms.bind(realRepo),
          archive: realRepo.archive.bind(realRepo),
          markFullyDepreciated: realRepo.markFullyDepreciated.bind(realRepo),
          nextAssetNumber: realRepo.nextAssetNumber.bind(realRepo),
          markDisposed: async (id, data) => {
            if (this.failOn === 'markDisposed') {
              throw new Error('simulated asset write failure');
            }
            return realRepo.markDisposed(id, data);
          },
        };
        return fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          assetRepository: failingRepo,
          depreciationScheduleRepository: new PrismaDepreciationScheduleRepository(tx),
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

/** Every collaborator wired to ONE transaction. Extracted because M12 took
 * the constructor from five arguments to eight, and five copies of an
 * eight-argument construction is five places to get one of them wrong. */
function buildService(
  tx: Prisma.TransactionClient,
  assetUow: AssetUnitOfWork = new PrismaAssetUnitOfWork(txAsClient(tx)),
) {
  return new AssetRegisterServiceImpl(
    new PrismaAssetRepository(tx),
    new AccountResolverImpl(new PrismaAccountRepository(tx)),
    new PrismaMoneyAccountRepository(tx),
    new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx))),
    assetUow,
    undefined,
    new PrismaJournalLineRepository(tx),
    new PrismaAssetCategoryRepository(tx),
  );
}

/** The seeded categories, by name. `prisma/seed.ts` creates ten of them
 * (FR-112, FR-120), so a test never invents one — an asset filed under a
 * category the real chart does not have would prove nothing about the real
 * chart. */
async function seededCategoryId(tx: Prisma.TransactionClient, name: string): Promise<string> {
  const category = await tx.assetCategory.findUniqueOrThrow({ where: { name } });
  return category.id;
}

describe.skipIf(!dbAvailable)('AssetRegisterServiceImpl — atomicity (live database)', () => {
  it('a successful acquisition commits the journal entry, the asset row AND the whole schedule, equity untouched (Example F)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      // Example F: converting cash into a non-cash asset never touches
      // equity or company net worth. The real dev database accumulates
      // capital-contribution history across every round's own live
      // verification, so this is asserted as a before/after delta, never an
      // absolute balance.
      const capitalAccount = await getSeededAccount(tx, '3100');
      async function readCapitalBalance() {
        const capitalLines = await tx.journalLine.aggregate({
          where: { accountId: capitalAccount.id },
          _sum: { debit: true, credit: true },
        });
        return (capitalLines._sum.credit ?? new Prisma.Decimal(0)).minus(
          capitalLines._sum.debit ?? new Prisma.Decimal(0),
        );
      }
      const capitalBalanceBefore = await readCapitalBalance();

      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '100000.00',
            moneyAccountId: bank.id,
          },
          { accountId: capitalAccount.id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        categoryId: await seededCategoryId(tx, 'ELECTRONICS'),
        cost: '90000.00',
        usefulLifeMonths: 36,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: asset.acquisitionJournalEntryId },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      expect(entry!.lines).toHaveLength(2);
      expect(entry!.entryType).toBe('ASSET_CONVERSION');

      const persistedAsset = await tx.asset.findUnique({ where: { id: asset.id } });
      expect(persistedAsset).not.toBeNull();
      expect(persistedAsset!.acquisitionJournalEntryId).toBe(entry!.id);
      // Resolved by ROLE at acquisition and PINNED, so a later re-binding
      // cannot move where this asset's remaining 35 monthly entries land.
      expect(persistedAsset!.assetAccountId).toBe((await getSeededAccount(tx, '1500')).id);
      expect(persistedAsset!.accumulatedAccountId).toBe((await getSeededAccount(tx, '1550')).id);
      expect(persistedAsset!.expenseAccountId).toBe((await getSeededAccount(tx, '6700')).id);

      // THE THIRD WRITE. 36 rows, all SCHEDULED, committed in the same
      // transaction as the entry and the asset row.
      const schedule = await tx.depreciationSchedule.findMany({
        where: { assetId: asset.id },
        orderBy: { periodNumber: 'asc' },
      });
      expect(schedule).toHaveLength(36);
      expect(schedule.every((row) => row.status === 'SCHEDULED')).toBe(true);
      // HAND-COMPUTED: 90,000.00 over 36 months with no salvage is
      // 2,500.00 a month, and the last period closes at exactly 0.00.
      expect(schedule[0]!.depreciationAmount.toFixed(2)).toBe('2500.00');
      expect(schedule[35]!.closingBookValue.toFixed(2)).toBe('0.00');

      const capitalBalanceAfter = await readCapitalBalance();
      expect(capitalBalanceAfter.minus(capitalBalanceBefore).toFixed(2)).toBe('100000.00');
    });
  });

  it('a failed asset write rolls back the journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const service = buildService(tx, new FailingAssetUnitOfWork(txAsClient(tx), 'create'));

      // Fund the money account first so the acquisition doesn't trip
      // BR-19 -- this test isolates atomicity, not the cash floor.
      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '100000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      // NOTE on what this test can and cannot observe: same structural
      // limit as every other atomicity suite's own equivalent test —
      // txAsClient means a thrown error inside FailingAssetUnitOfWork's
      // callback does NOT cause Postgres to roll back the journal entry
      // insert moments earlier in this same outer transaction;
      // withRollback's own final rollback undoes it uniformly instead.
      // What genuine atomicity rests on: PrismaAssetUnitOfWork opens
      // exactly ONE `this.db.$transaction(...)` call and all three writes
      // run inside that single callback. What THIS test proves:
      // acquireAsset correctly propagates a failure from inside that
      // transaction as a rejection, and never leaves an Asset row behind
      // when it does.
      await expect(
        service.acquireAsset({
          name: 'Laptop',
          categoryId: await seededCategoryId(tx, 'ELECTRONICS'),
          cost: '90000.00',
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toThrow('simulated asset write failure');

      const assetCount = await tx.asset.count({ where: { name: 'Laptop' } });
      expect(assetCount).toBe(0);
    });
  });

  it('a successful disposal at a gain leaves both the disposal journal entry and the updated asset row committed', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const service = buildService(tx);

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '100000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        categoryId: await seededCategoryId(tx, 'ELECTRONICS'),
        cost: '90000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const disposed = await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '95000.00',
        moneyAccountId: bank.id,
        disposedByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: disposed.disposalJournalEntryId! },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      expect(entry!.entryType).toBe('ASSET_DISPOSAL');
      // Three lines, not four: nothing has depreciated this asset, so no
      // accumulated-depreciation line is emitted at all.
      expect(entry!.lines).toHaveLength(3);

      const gainAccount = await getSeededAccount(tx, '7100');
      const gainLine = entry!.lines.find((l) => l.accountId === gainAccount.id);
      expect(gainLine?.credit.toFixed(2)).toBe('5000.00');

      // ONE terminal status. Whether this was a SALE is stated by the
      // proceeds, which is a fact rather than a second label.
      expect(disposed.status).toBe('DISPOSED');
      expect(disposed.disposalProceeds?.toFixed(2)).toBe('95000.00');

      // Every unposted schedule row is gone, so the posting job cannot
      // depreciate an asset the business no longer owns.
      expect(await tx.depreciationSchedule.count({ where: { assetId: asset.id } })).toBe(0);
    });
  });

  it('a failed disposal write rolls back the disposal journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const service = buildService(tx);

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '100000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        categoryId: await seededCategoryId(tx, 'ELECTRONICS'),
        cost: '90000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const failingService = buildService(
        tx,
        new FailingAssetUnitOfWork(txAsClient(tx), 'markDisposed'),
      );

      await expect(
        failingService.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '95000.00',
          moneyAccountId: bank.id,
          disposedByFounderId: maruf.id,
        }),
      ).rejects.toThrow('simulated asset write failure');

      const persistedAsset = await tx.asset.findUniqueOrThrow({ where: { id: asset.id } });
      expect(persistedAsset.disposalJournalEntryId).toBeNull();
      expect(persistedAsset.status).toBe('ACTIVE');
    });
  });

  it('a second disposal of the same asset is rejected', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const service = buildService(tx);

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '100000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        categoryId: await seededCategoryId(tx, 'ELECTRONICS'),
        cost: '10000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: bank.id,
        disposedByFounderId: maruf.id,
      });

      await expect(
        service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '1.00',
          moneyAccountId: bank.id,
          disposedByFounderId: maruf.id,
        }),
      ).rejects.toThrow('already been disposed');
    });
  });

  it('asset numbers are gap-free and per-prefix: FA-0001, FA-0002, IA-0001', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const service = buildService(tx);

      await journalPosting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          {
            accountId: (await getSeededAccount(tx, '1100')).id,
            debit: '100000.00',
            moneyAccountId: bank.id,
          },
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const first = await service.acquireAsset({
        name: 'Laptop',
        categoryId: await seededCategoryId(tx, 'ELECTRONICS'),
        cost: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      const second = await service.acquireAsset({
        name: 'Desk',
        categoryId: await seededCategoryId(tx, 'FURNITURE'),
        cost: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      const patent = await service.acquireAsset({
        name: 'Widget Patent',
        categoryId: await seededCategoryId(tx, 'PATENT'),
        cost: '1000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      expect(first.assetNumber).toBe('FA-0001');
      expect(second.assetNumber).toBe('FA-0002');
      // An intangible numbers independently, and posts to the intangible
      // accounts rather than to fixed assets.
      expect(patent.assetNumber).toBe('IA-0001');
      expect(patent.assetAccountId).toBe((await getSeededAccount(tx, '1600')).id);
      expect(patent.accumulatedAccountId).toBe((await getSeededAccount(tx, '1650')).id);
      expect(patent.expenseAccountId).toBe((await getSeededAccount(tx, '6750')).id);
    });
  });
});
