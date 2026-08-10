import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Account, Asset, MoneyAccount } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { AssetRegisterServiceImpl } from '../../../src/services/asset-register-service/asset-register.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { AssetRepository } from '../../../src/repositories/asset-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  AssetUnitOfWork,
  AssetWriteContext,
} from '../../../src/repositories/asset-unit-of-work/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
} from '../../../src/services/journal-posting/types.js';

/**
 * Service-level orchestration rules NOT already covered by a live-database
 * test: validation guards, NotFoundError paths, the gain/zero/loss
 * branching of `disposeAsset`'s posted lines, the once-only disposal
 * guard, and the IN_USE/IDLE-only restriction on `updateAsset`. Every
 * ledger-writing dependency is a hand-written fake here — this suite
 * proves the SERVICE calls them correctly, never that the ledger itself
 * is correct (that's asset-register.atomicity.test.ts, against the real
 * database).
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

class FakeAssetRepo implements AssetRepository {
  rows = new Map<string, Asset>();
  async create(data: Parameters<AssetRepository['create']>[0]): Promise<Asset> {
    const row: Asset = {
      id: data.id,
      name: data.name,
      category: data.category,
      status: 'IN_USE',
      purchaseDate: data.purchaseDate,
      cost: d(String(data.cost)),
      notes: data.notes ?? null,
      acquisitionJournalEntryId: data.acquisitionJournalEntryId,
      createdByFounderId: data.createdByFounderId,
      disposalJournalEntryId: null,
      disposalProceeds: null,
      disposedAt: null,
      disposedByFounderId: null,
      archivedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<AssetRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter(
      (a) =>
        (filter.includeArchived || !a.archivedAt) &&
        (!filter.category || a.category === filter.category) &&
        (!filter.status || a.status === filter.status),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<AssetRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const updated = { ...row, ...data };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
  async markDisposed(id: string, data: Parameters<AssetRepository['markDisposed']>[1]) {
    const row = this.rows.get(id)!;
    const updated: Asset = {
      ...row,
      disposalJournalEntryId: data.disposalJournalEntryId,
      disposalProceeds: d(String(data.disposalProceeds)),
      disposedAt: data.disposedAt,
      disposedByFounderId: data.disposedByFounderId,
      status: data.status,
    };
    this.rows.set(id, updated);
    return updated;
  }
}

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

const FIXED_ASSETS_ACCOUNT: Account = {
  id: 'account-fixed-assets',
  code: '1500',
  name: 'Fixed Assets',
  type: 'ASSET',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const BANK_GL_ACCOUNT: Account = {
  id: 'account-bank-gl',
  code: '1100',
  name: 'Bank Account(s)',
  type: 'ASSET',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const GAIN_ACCOUNT: Account = {
  id: 'account-gain',
  code: '7100',
  name: 'Gain on Asset Disposal',
  type: 'OTHER',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const LOSS_ACCOUNT: Account = {
  id: 'account-loss',
  code: '6800',
  name: 'Loss on Asset Disposal',
  type: 'EXPENSE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

describe('AssetRegisterServiceImpl', () => {
  let assets: FakeAssetRepo;
  let accounts: AccountRepository;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let assetUow: AssetUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: AssetRegisterServiceImpl;
  let postedInputs: { entryType: string; lines: JournalLineInput[] }[];

  beforeEach(() => {
    assets = new FakeAssetRepo();
    postedInputs = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      getByCodeOrThrow: vi.fn(async (code: string) => {
        if (code === '1500') return FIXED_ASSETS_ACCOUNT;
        if (code === '1100') return BANK_GL_ACCOUNT;
        if (code === '7100') return GAIN_ACCOUNT;
        if (code === '6800') return LOSS_ACCOUNT;
        throw new NotFoundError(`Account ${code} does not exist`);
      }),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(),
    };

    moneyAccounts = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => (id === MONEY_ACCOUNT.id ? MONEY_ACCOUNT : null)),
      archive: vi.fn(),
      rename: vi.fn(),
    };

    journalPosting = {
      post: vi.fn(),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(async (_ctx, input) => {
        postedInputs.push({ entryType: input.entryType, lines: input.lines });
        return {
          id: generateId(),
          entryType: input.entryType,
          referenceNumber: 'JE-2026-000001',
          entryDate: input.entryDate ?? new Date(),
          serverCreatedAt: new Date(),
          createdByFounderId: input.createdByFounderId,
          reason: input.reason ?? null,
          reversalOfEntryId: null,
          sourceEntryId: null,
          lines: input.lines.map((l: JournalLineInput) => ({ ...l, id: generateId() })),
        };
      }),
      reverseWithinTransaction: vi.fn(),
    };

    assetUow = {
      runSerializable: async <T>(fn: (ctx: AssetWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          assetRepository: assets,
        }),
    };

    events = fakeEvents();

    service = new AssetRegisterServiceImpl(
      assets,
      accounts,
      moneyAccounts,
      journalPosting,
      assetUow,
      events,
    );
  });

  describe('acquireAsset', () => {
    it('rejects a blank name', async () => {
      await expect(
        service.acquireAsset({
          name: '   ',
          category: 'EQUIPMENT',
          cost: '1000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a non-positive cost', async () => {
      await expect(
        service.acquireAsset({
          name: 'Laptop',
          category: 'ELECTRONICS',
          cost: '0.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('posts Dr Fixed Assets / Cr Money (2 lines) and creates a linked Asset row in one call', async () => {
      const asset = await service.acquireAsset({
        name: 'Laptop',
        category: 'ELECTRONICS',
        cost: '90000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      expect(postedInputs[0]!.entryType).toBe('ASSET_CONVERSION');
      expect(postedInputs[0]!.lines).toHaveLength(2);

      expect(asset.acquisitionJournalEntryId).toBeTruthy();
      expect(asset.status).toBe('IN_USE');
      expect(asset.category).toBe('ELECTRONICS');

      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('asset.created');
    });

    it('category is pure metadata — every acquisition posts to the same Fixed Assets account', async () => {
      await service.acquireAsset({
        name: 'Office Chair',
        category: 'FURNITURE',
        cost: '5000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      const line = postedInputs[0]!.lines.find((l) => l.debit);
      expect(line?.accountId).toBe(FIXED_ASSETS_ACCOUNT.id);
    });
  });

  describe('getAsset / updateAsset', () => {
    it('throws NotFoundError for an unknown asset', async () => {
      await expect(service.getAsset('missing')).rejects.toThrow(NotFoundError);
      await expect(service.updateAsset('missing', { name: 'X' })).rejects.toThrow(NotFoundError);
    });

    it('publishes asset.updated on a plain edit', async () => {
      const asset = await service.acquireAsset({
        name: 'Laptop',
        category: 'ELECTRONICS',
        cost: '90000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      const updated = await service.updateAsset(asset.id, { status: 'IDLE' });
      expect(updated.status).toBe('IDLE');
      expect(events.events.map((e) => e.eventType)).toContain('asset.updated');
    });
  });

  describe('disposeAsset', () => {
    async function makeAsset(cost = '10000.00') {
      return service.acquireAsset({
        name: 'Laptop',
        category: 'ELECTRONICS',
        cost,
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
    }

    it('rejects an unknown asset', async () => {
      await expect(
        service.disposeAsset({
          assetId: 'missing',
          disposalProceeds: '1000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          targetStatus: 'SOLD',
          disposedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects negative proceeds (defense in depth -- the route schema also rejects this shape)', async () => {
      const asset = await makeAsset();
      await expect(
        service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '-1.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          targetStatus: 'SOLD',
          disposedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('requires a Money Location when proceeds are greater than zero', async () => {
      const asset = await makeAsset();
      await expect(
        service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '1000.00',
          targetStatus: 'SOLD',
          disposedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('a sale at a GAIN posts Dr Money / Cr Fixed Assets / Cr Gain (3 lines)', async () => {
      const asset = await makeAsset('10000.00');
      postedInputs.length = 0;

      const disposed = await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '12000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0]!;
      expect(posted.entryType).toBe('ASSET_DISPOSAL');
      expect(posted.lines).toHaveLength(3);
      const gainLine = posted.lines.find((l) => l.accountId === GAIN_ACCOUNT.id);
      expect(gainLine?.credit?.toString()).toBe('2000');

      expect(disposed.status).toBe('SOLD');
      expect(disposed.disposalJournalEntryId).toBeTruthy();
      expect(events.events.map((e) => e.eventType)).toContain('asset.disposed');
    });

    it('a sale at exactly cost posts only 2 lines (no gain/loss line)', async () => {
      const asset = await makeAsset('10000.00');
      postedInputs.length = 0;

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      expect(postedInputs[0]!.lines).toHaveLength(2);
    });

    it('a disposal at a LOSS posts Dr Loss / Cr Fixed Assets / Dr Money (3 lines)', async () => {
      const asset = await makeAsset('10000.00');
      postedInputs.length = 0;

      const disposed = await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '3000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      const posted = postedInputs[0]!;
      expect(posted.lines).toHaveLength(3);
      const lossLine = posted.lines.find((l) => l.accountId === LOSS_ACCOUNT.id);
      expect(lossLine?.debit?.toString()).toBe('7000');
      expect(disposed.disposalProceeds?.toFixed(2)).toBe('3000.00');
    });

    it('a scrapped asset with zero proceeds posts only Dr Loss / Cr Fixed Assets (2 lines, no money line)', async () => {
      const asset = await makeAsset('10000.00');
      postedInputs.length = 0;

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '0.00',
        targetStatus: 'DISPOSED',
        disposedByFounderId: 'founder-1',
      });

      const posted = postedInputs[0]!;
      expect(posted.lines).toHaveLength(2);
      const lossLine = posted.lines.find((l) => l.accountId === LOSS_ACCOUNT.id);
      expect(lossLine?.debit?.toString()).toBe('10000');
      expect(posted.lines.some((l) => l.moneyAccountId)).toBe(false);
    });

    it('rejects a second disposal of the same asset', async () => {
      const asset = await makeAsset('10000.00');
      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      await expect(
        service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '1.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          targetStatus: 'SOLD',
          disposedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow('already been disposed');
    });

    it('rejects updating a disposed asset', async () => {
      const asset = await makeAsset('10000.00');
      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      await expect(service.updateAsset(asset.id, { name: 'New name' })).rejects.toThrow(
        ValidationError,
      );
    });
  });
});
