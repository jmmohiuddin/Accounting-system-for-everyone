import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AccountRole, Asset, MoneyAccount } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { AssetRegisterServiceImpl } from '../../../src/services/asset-register-service/asset-register.service.js';
import { AccountRoleNotBoundError } from '../../../src/services/account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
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
import { makeAccount } from '../../helpers/account-fixture.js';
import {
  FakeJournalLineRepository,
  assertBalanced,
  lineShape,
} from '../../helpers/balanced-posting.js';

/**
 * Service-level orchestration rules NOT already covered by a live-database
 * test: validation guards, NotFoundError paths, the gain/zero/loss
 * branching of `disposeAsset`'s posted lines, the once-only disposal
 * guard, and the IN_USE/IDLE-only restriction on `updateAsset`. Every
 * ledger-writing dependency is a hand-written fake here — this suite
 * proves the SERVICE calls them correctly, never that the ledger itself
 * is correct (that's asset-register.atomicity.test.ts, against the real
 * database).
 *
 * ── R-06 ────────────────────────────────────────────────────────────────
 *
 * Every posted entry in this file is asserted as a WHOLE LINE ARRAY, with
 * each line's account, side and amount, against figures computed by hand
 * and written in as literals. It used to be `expect(lines).toHaveLength(2)`
 * in the two places that mattered most, which is an assertion a
 * debit/credit swap passes unnoticed.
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

// Codes are deliberately NOT the seeded ones: the service resolves these
// by semantic role now, so a code can be anything and everything must still
// work. If a code lookup ever creeps back in, this suite fails.
const FIXED_ASSETS_ACCOUNT = makeAccount({
  id: 'account-fixed-assets',
  code: '9101',
  name: 'Fixed Assets',
  type: 'ASSET',
  systemRole: 'FIXED_ASSET',
});

const BANK_GL_ACCOUNT = makeAccount({
  id: 'account-bank-gl',
  code: '9102',
  name: 'Bank Account(s)',
  type: 'ASSET',
  systemRole: 'BANK',
});

const GAIN_ACCOUNT = makeAccount({
  id: 'account-gain',
  code: '9103',
  name: 'Gain on Asset Disposal',
  // REVENUE, matching the seeded chart (TRD §4.3). A gain is earnings of
  // the period, and the period close sweeps earnings BY TYPE — a fixture
  // typed anything else would exercise a disposal whose gain the close
  // would never close into equity.
  type: 'REVENUE',
  systemRole: 'GAIN_ON_DISPOSAL',
});

const LOSS_ACCOUNT = makeAccount({
  id: 'account-loss',
  code: '9104',
  name: 'Loss on Asset Disposal',
  type: 'EXPENSE',
  systemRole: 'LOSS_ON_DISPOSAL',
});

/** Bound ONLY by the tests that plant depreciation into the ledger. The
 * default chart below deliberately leaves ACCUMULATED_DEPRECIATION unbound,
 * because today's `prisma/seed.ts` does too — so the bulk of this suite
 * proves disposal still behaves exactly as it always has on a chart that
 * has never had an accumulated-depreciation account. */
const ACCUMULATED_DEPRECIATION_ACCOUNT = makeAccount({
  id: 'account-accumulated-depreciation',
  code: '9105',
  name: 'Accumulated Depreciation',
  type: 'ASSET',
  isContra: true,
  systemRole: 'ACCUMULATED_DEPRECIATION',
});

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

describe('AssetRegisterServiceImpl', () => {
  let assets: FakeAssetRepo;
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let assetUow: AssetUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: AssetRegisterServiceImpl;
  let journalLines: FakeJournalLineRepository;
  let postedInputs: { entryType: string; lines: JournalLineInput[] }[];
  /** Roles this test's chart binds. Mutated by the depreciation tests, which
   * add ACCUMULATED_DEPRECIATION before constructing their asset. */
  let boundRoles: Partial<Record<AccountRole, ReturnType<typeof makeAccount>>>;

  beforeEach(() => {
    assets = new FakeAssetRepo();
    journalLines = new FakeJournalLineRepository();
    postedInputs = [];

    boundRoles = {
      FIXED_ASSET: FIXED_ASSETS_ACCOUNT,
      BANK: BANK_GL_ACCOUNT,
      GAIN_ON_DISPOSAL: GAIN_ACCOUNT,
      LOSS_ON_DISPOSAL: LOSS_ACCOUNT,
    };

    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        const account = boundRoles[role];
        // AccountRoleNotBoundError, not NotFoundError — this is what the
        // REAL resolver throws for an unbound role, and production code now
        // distinguishes it (accumulated-depreciation.ts treats "no such
        // account exists" as "therefore zero", but must rethrow anything
        // else). A fake throwing the wrong error type would have let that
        // distinction go untested.
        if (!account) throw new AccountRoleNotBoundError([role]);
        return account;
      }),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(),
      verifyRolesBound: vi.fn(),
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
        // The real JournalPostingService (and Trigger 1 behind it) rejects
        // an unbalanced entry; this fake used to accept anything, so an
        // unbalanced posting rule was invisible in this whole suite. Now
        // EVERY entry is checked, not only the ones a test inspects.
        assertBalanced(input.lines);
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
          sourceType: null,
          sourceId: null,
          isAdjusting: false,
          isClosing: false,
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
      resolver,
      moneyAccounts,
      journalPosting,
      assetUow,
      events,
      journalLines,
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

      // R-06, hand-computed. Cost 90,000.00 moves out of the bank and into
      // Fixed Assets; nothing else happens, because converting cash into a
      // non-cash asset changes neither equity nor net worth (Architecture
      // §7 "Example F").
      //   Dr Fixed Assets  90,000.00
      //     Cr Bank          90,000.00   (tagged to Money Location money-1)
      //   debits 90,000.00 = credits 90,000.00
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: '90000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: null,
          credit: '90000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
        },
      ]);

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

      // R-06, hand-computed. Cost 10,000.00, accumulated depreciation 0.00
      // (nothing posts depreciation yet), so book value 10,000.00 and the
      // gain is 12,000.00 - 10,000.00 = 2,000.00.
      //   Dr Bank          12,000.00   (Money Location money-1)
      //     Cr Fixed Assets  10,000.00
      //     Cr Gain           2,000.00
      //   debits 12,000.00 = credits 12,000.00
      expect(lineShape(posted.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '12000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '10000.00',
          moneyAccountId: null,
        },
        { accountId: GAIN_ACCOUNT.id, debit: null, credit: '2000.00', moneyAccountId: null },
      ]);

      expect(disposed.status).toBe('SOLD');
      expect(disposed.disposalJournalEntryId).toBeTruthy();
      expect(events.events.map((e) => e.eventType)).toContain('asset.disposed');
    });

    it('a sale at exactly book value posts only 2 lines (no gain/loss line)', async () => {
      const asset = await makeAsset('10000.00');
      postedInputs.length = 0;

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Cost 10,000.00, accumulated depreciation 0.00,
      // so book value 10,000.00 and gain/loss is exactly 10,000.00 -
      // 10,000.00 = 0.00 — which is why NO gain or loss line is emitted at
      // all, rather than a zero-amount one.
      //   Dr Bank          10,000.00   (Money Location money-1)
      //     Cr Fixed Assets  10,000.00
      //   debits 10,000.00 = credits 10,000.00
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '10000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '10000.00',
          moneyAccountId: null,
        },
      ]);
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

      // R-06, hand-computed. Cost 10,000.00, accumulated depreciation 0.00,
      // so book value 10,000.00 and the loss is 3,000.00 - 10,000.00 =
      // -7,000.00, posted as a 7,000.00 DEBIT (a loss is an expense).
      //   Dr Bank           3,000.00   (Money Location money-1)
      //   Dr Loss           7,000.00
      //     Cr Fixed Assets  10,000.00
      //   debits 10,000.00 = credits 10,000.00
      //
      // THE 7,000.00 IS NEITHER ARBITRARY NOR PERMANENT. It is 7,000.00
      // only because accumulated depreciation is 0.00 — true of every asset
      // today, and not true forever. The SAME disposal of the SAME asset
      // with 6,000.00 already depreciated is a 1,000.00 loss (book value
      // 4,000.00, proceeds 3,000.00), plus a 6,000.00 debit clearing the
      // contra account. The "once depreciation exists" block below asserts
      // exactly that shape. If you are editing this literal, work out which
      // of the two worlds you are in first.
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '3000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '10000.00',
          moneyAccountId: null,
        },
        { accountId: LOSS_ACCOUNT.id, debit: '7000.00', credit: null, moneyAccountId: null },
      ]);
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

      // R-06, hand-computed. Cost 10,000.00, accumulated depreciation 0.00,
      // proceeds 0.00: the whole 10,000.00 book value is lost, and no money
      // line exists at all because no money moved.
      //   Dr Loss          10,000.00
      //     Cr Fixed Assets  10,000.00
      //   debits 10,000.00 = credits 10,000.00
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '10000.00',
          moneyAccountId: null,
        },
        { accountId: LOSS_ACCOUNT.id, debit: '10000.00', credit: null, moneyAccountId: null },
      ]);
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

  /**
   * FR-115 / AUD-07 — DISPOSAL IS MEASURED AGAINST BOOK VALUE, NOT COST.
   *
   * These are the tests the old `proceeds.minus(asset.cost)` rule could not
   * pass. Every one of them fails against it, and every one of them is a
   * case that will occur on the first working day after depreciation ships.
   *
   * Nothing in this codebase posts depreciation yet, so the only way to
   * reach these paths is to plant the credits directly into the ledger the
   * production code reads — which is exactly what
   * `FakeJournalLineRepository.plantCredit` does, against the
   * ACCUMULATED_DEPRECIATION account, attributed to this asset by the
   * entry's `sourceId` (the FR-46 origin stamp).
   */
  describe('disposeAsset — once depreciation exists', () => {
    /** Binds ACCUMULATED_DEPRECIATION in the chart and plants `accumulated`
     * against the asset, then returns the asset. */
    async function makeDepreciatedAsset(cost: string, accumulated: string) {
      boundRoles.ACCUMULATED_DEPRECIATION = ACCUMULATED_DEPRECIATION_ACCOUNT;
      const asset = await service.acquireAsset({
        name: 'Delivery Van',
        category: 'VEHICLE',
        cost,
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
      journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, asset.id, accumulated);
      postedInputs.length = 0;
      return asset;
    }

    it('reads accumulated depreciation from the ACCUMULATED_DEPRECIATION account, scoped to THIS asset', async () => {
      const asset = await makeDepreciatedAsset('100000.00', '60000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '50000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      // Not merely "it got a number": the query must name the account bound
      // to the ROLE (never a code — R-11) and must be narrowed to this one
      // asset. An unscoped query would hand a single laptop's disposal the
      // whole company's accumulated depreciation.
      expect(journalLines.queries).toEqual([
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          journalEntry: { sourceType: 'ASSET', sourceId: asset.id },
        },
      ]);
    });

    it('a sale ABOVE book value but BELOW cost is a GAIN (the case the old cost-based rule called a loss)', async () => {
      const asset = await makeDepreciatedAsset('100000.00', '60000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '50000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Cost 100,000.00, accumulated depreciation
      // 60,000.00, so book value 40,000.00. Proceeds 50,000.00 exceed that
      // by 10,000.00, so this is a GAIN of 10,000.00.
      //   Dr Bank                       50,000.00   (money-1)
      //   Dr Accumulated Depreciation   60,000.00
      //     Cr Fixed Assets              100,000.00
      //     Cr Gain                       10,000.00
      //   debits 110,000.00 = credits 110,000.00
      //
      // The old rule computed 50,000.00 - 100,000.00 = -50,000.00 and
      // posted a 50,000.00 LOSS on a van that was sold at a profit, while
      // leaving 60,000.00 of accumulated depreciation stranded on the
      // balance sheet against an asset that no longer exists.
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '50000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          debit: '60000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '100000.00',
          moneyAccountId: null,
        },
        { accountId: GAIN_ACCOUNT.id, debit: null, credit: '10000.00', moneyAccountId: null },
      ]);
    });

    it('a sale BELOW book value is a loss of only the shortfall, not of the whole cost', async () => {
      const asset = await makeDepreciatedAsset('100000.00', '60000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '25000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Book value 100,000.00 - 60,000.00 = 40,000.00.
      // Proceeds 25,000.00, so the loss is 40,000.00 - 25,000.00 =
      // 15,000.00 — not the 75,000.00 the old cost-based rule produced.
      //   Dr Bank                       25,000.00   (money-1)
      //   Dr Accumulated Depreciation   60,000.00
      //   Dr Loss                       15,000.00
      //     Cr Fixed Assets              100,000.00
      //   debits 100,000.00 = credits 100,000.00
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '25000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          debit: '60000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '100000.00',
          moneyAccountId: null,
        },
        { accountId: LOSS_ACCOUNT.id, debit: '15000.00', credit: null, moneyAccountId: null },
      ]);
    });

    it('a sale at EXACTLY book value posts no gain or loss line at all', async () => {
      const asset = await makeDepreciatedAsset('100000.00', '60000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '40000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        targetStatus: 'SOLD',
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Book value 40,000.00, proceeds 40,000.00, so
      // gain/loss is exactly 0.00 and neither disposal role is even
      // resolved.
      //   Dr Bank                       40,000.00   (money-1)
      //   Dr Accumulated Depreciation   60,000.00
      //     Cr Fixed Assets              100,000.00
      //   debits 100,000.00 = credits 100,000.00
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '40000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          debit: '60000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '100000.00',
          moneyAccountId: null,
        },
      ]);
    });

    it('scrapping a FULLY depreciated asset costs nothing — it was already expensed', async () => {
      const asset = await makeDepreciatedAsset('100000.00', '100000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '0.00',
        targetStatus: 'DISPOSED',
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed, and the worst of the old rule's failures.
      // Book value 100,000.00 - 100,000.00 = 0.00, proceeds 0.00, so
      // gain/loss is 0.00: the entry does nothing but retire the asset and
      // its contra balance together.
      //   Dr Accumulated Depreciation  100,000.00
      //     Cr Fixed Assets             100,000.00
      //   debits 100,000.00 = credits 100,000.00
      //
      // The old rule posted a 100,000.00 LOSS here — expensing the van's
      // entire cost a SECOND time, on top of the depreciation that had
      // already expensed it over its life.
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          debit: '100000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '100000.00',
          moneyAccountId: null,
        },
      ]);
    });
  });

  /**
   * THE COMPATIBILITY CHECK for FR-115.
   *
   * While accumulated depreciation is zero — which it is for every asset in
   * every deployment today — book value IS cost, so the new rule must
   * produce numerically identical postings to the old
   * `proceeds.minus(asset.cost)` one. This asserts that directly: it
   * recomputes the OLD rule inline and requires the new posting to match it,
   * line for line.
   */
  describe('disposeAsset — identical to the old cost-based rule while depreciation is zero', () => {
    const cases = [
      { label: 'gain', cost: '10000.00', proceeds: '12000.00' },
      { label: 'exactly cost', cost: '10000.00', proceeds: '10000.00' },
      { label: 'loss', cost: '10000.00', proceeds: '3000.00' },
      { label: 'scrapped, no proceeds', cost: '10000.00', proceeds: '0.00' },
      { label: 'fractional', cost: '1234.56', proceeds: '999.99' },
    ];

    for (const { label, cost, proceeds } of cases) {
      it(`${label}: cost ${cost}, proceeds ${proceeds}`, async () => {
        const asset = await service.acquireAsset({
          name: 'Laptop',
          category: 'ELECTRONICS',
          cost,
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: 'founder-1',
        });
        postedInputs.length = 0;

        await service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: proceeds,
          moneyAccountId: proceeds === '0.00' ? undefined : MONEY_ACCOUNT.id,
          targetStatus: proceeds === '0.00' ? 'DISPOSED' : 'SOLD',
          disposedByFounderId: 'founder-1',
        });

        // THE OLD RULE, spelled out: gain/loss = proceeds - COST, with no
        // accumulated-depreciation line anywhere.
        const oldGainLoss = d(proceeds).minus(d(cost));
        const expected: ReturnType<typeof lineShape> = [];
        if (d(proceeds).greaterThan(0)) {
          expected.push({
            accountId: BANK_GL_ACCOUNT.id,
            debit: d(proceeds).toFixed(2),
            credit: null,
            moneyAccountId: MONEY_ACCOUNT.id,
          });
        }
        expected.push({
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: d(cost).toFixed(2),
          moneyAccountId: null,
        });
        if (oldGainLoss.greaterThan(0)) {
          expected.push({
            accountId: GAIN_ACCOUNT.id,
            debit: null,
            credit: oldGainLoss.toFixed(2),
            moneyAccountId: null,
          });
        } else if (oldGainLoss.lessThan(0)) {
          expected.push({
            accountId: LOSS_ACCOUNT.id,
            debit: oldGainLoss.abs().toFixed(2),
            credit: null,
            moneyAccountId: null,
          });
        }

        expect(lineShape(postedInputs[0]!.lines)).toEqual(expected);

        // And it got there on a chart with NO accumulated-depreciation
        // account, which is every deployment today (prisma/seed.ts binds
        // DEPRECIATION_EXPENSE and nothing else). The role is asked for,
        // the resolver says it is not bound, and that answer is correctly
        // read as "therefore zero" rather than blowing up the disposal.
        expect(
          (resolver.resolve as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0]),
        ).toContain('ACCUMULATED_DEPRECIATION');
        expect(boundRoles.ACCUMULATED_DEPRECIATION).toBeUndefined();
        // Nothing was queried from the ledger either — with no account to
        // query, there is nothing to attribute.
        expect(journalLines.queries).toEqual([]);
      });
    }
  });
});
