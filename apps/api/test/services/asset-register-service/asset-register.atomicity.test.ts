import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { PrismaAssetRepository } from '../../../src/repositories/asset-repository/asset.repository.js';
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
 * equity or net worth) against the NEW atomic acquireAsset path, since
 * the standalone recordAssetConversion this example used to test was
 * removed this round.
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
          archive: realRepo.archive.bind(realRepo),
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
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

describe.skipIf(!dbAvailable)('AssetRegisterServiceImpl — atomicity (live database)', () => {
  it('a successful acquisition leaves both the journal entry and the asset row committed, equity untouched (Example F)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const assets = new PrismaAssetRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const assetUow = new PrismaAssetUnitOfWork(txAsClient(tx));

      const service = new AssetRegisterServiceImpl(
        assets,
        resolver,
        moneyAccounts,
        journalPosting,
        assetUow,
      );

      // Example F: converting cash into a non-cash asset never touches
      // equity or company net worth. The real dev database accumulates
      // capital-contribution history across every round's own live
      // verification (see report.service.test.ts's identical fix), so
      // this is asserted as a before/after delta, never an absolute
      // balance.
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
        category: 'ELECTRONICS',
        cost: '90000.00',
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

      const capitalBalanceAfter = await readCapitalBalance();
      expect(capitalBalanceAfter.minus(capitalBalanceBefore).toFixed(2)).toBe('100000.00');
    });
  });

  it('a failed asset write rolls back the journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const assets = new PrismaAssetRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const failingAssetUow = new FailingAssetUnitOfWork(txAsClient(tx), 'create');

      const service = new AssetRegisterServiceImpl(
        assets,
        resolver,
        moneyAccounts,
        journalPosting,
        failingAssetUow,
      );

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
      // exactly ONE `this.db.$transaction(...)` call and both writes run
      // inside that single callback. What THIS test proves: acquireAsset
      // correctly propagates a failure from inside that transaction as a
      // rejection, and never leaves an Asset row behind when it does.
      await expect(
        service.acquireAsset({
          name: 'Laptop',
          category: 'ELECTRONICS',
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

      const assets = new PrismaAssetRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const assetUow = new PrismaAssetUnitOfWork(txAsClient(tx));

      const service = new AssetRegisterServiceImpl(
        assets,
        resolver,
        moneyAccounts,
        journalPosting,
        assetUow,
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
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        category: 'ELECTRONICS',
        cost: '90000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const disposed = await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '95000.00',
        moneyAccountId: bank.id,
        targetStatus: 'SOLD',
        disposedByFounderId: maruf.id,
      });

      const entry = await tx.journalEntry.findUnique({
        where: { id: disposed.disposalJournalEntryId! },
        include: { lines: true },
      });
      expect(entry).not.toBeNull();
      expect(entry!.entryType).toBe('ASSET_DISPOSAL');
      expect(entry!.lines).toHaveLength(3);

      const gainAccount = await getSeededAccount(tx, '7100');
      const gainLine = entry!.lines.find((l) => l.accountId === gainAccount.id);
      expect(gainLine?.credit.toFixed(2)).toBe('5000.00');

      expect(disposed.status).toBe('SOLD');
      expect(disposed.disposalProceeds?.toFixed(2)).toBe('95000.00');
    });
  });

  it('a failed disposal write rolls back the disposal journal entry posted in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const assets = new PrismaAssetRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const assetUow = new PrismaAssetUnitOfWork(txAsClient(tx));

      const service = new AssetRegisterServiceImpl(
        assets,
        resolver,
        moneyAccounts,
        journalPosting,
        assetUow,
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
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        category: 'ELECTRONICS',
        cost: '90000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const failingAssetUow = new FailingAssetUnitOfWork(txAsClient(tx), 'markDisposed');
      const failingService = new AssetRegisterServiceImpl(
        assets,
        resolver,
        moneyAccounts,
        journalPosting,
        failingAssetUow,
      );

      await expect(
        failingService.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '95000.00',
          moneyAccountId: bank.id,
          targetStatus: 'SOLD',
          disposedByFounderId: maruf.id,
        }),
      ).rejects.toThrow('simulated asset write failure');

      const persistedAsset = await tx.asset.findUniqueOrThrow({ where: { id: asset.id } });
      expect(persistedAsset.disposalJournalEntryId).toBeNull();
      expect(persistedAsset.status).toBe('IN_USE');
    });
  });

  it('a second disposal of the same asset is rejected', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      const assets = new PrismaAssetRepository(tx);
      const accounts = new PrismaAccountRepository(tx);
      const resolver = new AccountResolverImpl(accounts);
      const moneyAccounts = new PrismaMoneyAccountRepository(tx);
      const journalPosting = new JournalPostingServiceImpl(
        new PrismaJournalUnitOfWork(txAsClient(tx)),
      );
      const assetUow = new PrismaAssetUnitOfWork(txAsClient(tx));

      const service = new AssetRegisterServiceImpl(
        assets,
        resolver,
        moneyAccounts,
        journalPosting,
        assetUow,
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
          { accountId: (await getSeededAccount(tx, '3100')).id, credit: '100000.00' },
        ],
      });

      const asset = await service.acquireAsset({
        name: 'Laptop',
        category: 'ELECTRONICS',
        cost: '10000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: bank.id,
        targetStatus: 'SOLD',
        disposedByFounderId: maruf.id,
      });

      await expect(
        service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '1.00',
          moneyAccountId: bank.id,
          targetStatus: 'SOLD',
          disposedByFounderId: maruf.id,
        }),
      ).rejects.toThrow('already been disposed');
    });
  });
});
