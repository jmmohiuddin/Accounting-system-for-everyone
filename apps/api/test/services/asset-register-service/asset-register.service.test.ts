import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountRole, MoneyAccount } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { AssetRegisterServiceImpl } from '../../../src/services/asset-register-service/asset-register.service.js';
import { AccountRoleNotBoundError } from '../../../src/services/account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type { AssetWriteContext } from '../../../src/repositories/asset-unit-of-work/types.js';
import type { AssetUnitOfWork } from '../../../src/repositories/asset-unit-of-work/types.js';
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
import {
  FakeAssetCategoryRepo,
  FakeAssetRepo,
  FakeDepreciationScheduleRepo,
  d,
  makeAssetCategory,
} from '../../helpers/asset-fixture.js';

/**
 * Service-level orchestration rules NOT already covered by a live-database
 * test: validation guards, NotFoundError paths, the gain/zero/loss
 * branching of `disposeAsset`'s posted lines, the once-only disposal
 * guard, and — new in M12 — that acquisition writes the whole depreciation
 * schedule in the same call. Every ledger-writing dependency is a
 * hand-written fake here; this suite proves the SERVICE calls them
 * correctly, never that the ledger itself is correct (that's
 * asset-register.atomicity.test.ts, against the real database).
 *
 * ── R-06 ────────────────────────────────────────────────────────────────
 *
 * Every posted entry in this file is asserted as a WHOLE LINE ARRAY, with
 * each line's account, side and amount, against figures computed by hand
 * and written in as literals.
 */

// Codes are deliberately NOT the seeded ones: the service resolves these
// by semantic role, so a code can be anything and everything must still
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

const ACCUMULATED_DEPRECIATION_ACCOUNT = makeAccount({
  id: 'account-accumulated-depreciation',
  code: '9105',
  name: 'Accumulated Depreciation',
  type: 'ASSET',
  isContra: true,
  systemRole: 'ACCUMULATED_DEPRECIATION',
});

const DEPRECIATION_EXPENSE_ACCOUNT = makeAccount({
  id: 'account-depreciation-expense',
  code: '9106',
  name: 'Depreciation',
  type: 'EXPENSE',
  systemRole: 'DEPRECIATION_EXPENSE',
});

const INTANGIBLE_ASSET_ACCOUNT = makeAccount({
  id: 'account-intangible',
  code: '9107',
  name: 'Intangible Assets',
  type: 'ASSET',
  systemRole: 'INTANGIBLE_ASSET',
});

const ACCUMULATED_AMORTIZATION_ACCOUNT = makeAccount({
  id: 'account-accumulated-amortization',
  code: '9108',
  name: 'Accumulated Amortization',
  type: 'ASSET',
  isContra: true,
  systemRole: 'ACCUMULATED_AMORTIZATION',
});

const AMORTIZATION_EXPENSE_ACCOUNT = makeAccount({
  id: 'account-amortization-expense',
  code: '9109',
  name: 'Amortization',
  type: 'EXPENSE',
  systemRole: 'AMORTIZATION_EXPENSE',
});

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

const ELECTRONICS = makeAssetCategory({
  id: 'cat-electronics',
  name: 'ELECTRONICS',
  defaultUsefulLifeMonths: 36,
});
const VEHICLE = makeAssetCategory({
  id: 'cat-vehicle',
  name: 'VEHICLE',
  defaultUsefulLifeMonths: 60,
});
const FURNITURE = makeAssetCategory({
  id: 'cat-furniture',
  name: 'FURNITURE',
  defaultUsefulLifeMonths: 120,
});
const PATENT = makeAssetCategory({
  id: 'cat-patent',
  name: 'PATENT',
  assetClass: 'INTANGIBLE',
  defaultUsefulLifeMonths: 240,
});

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

describe('AssetRegisterServiceImpl', () => {
  let assets: FakeAssetRepo;
  let categories: FakeAssetCategoryRepo;
  let schedules: FakeDepreciationScheduleRepo;
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let assetUow: AssetUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: AssetRegisterServiceImpl;
  let journalLines: FakeJournalLineRepository;
  let postedInputs: {
    entryType: string;
    lines: JournalLineInput[];
    sourceType?: string;
    sourceId?: string;
  }[];
  let boundRoles: Partial<Record<AccountRole, ReturnType<typeof makeAccount>>>;

  beforeEach(() => {
    assets = new FakeAssetRepo();
    categories = new FakeAssetCategoryRepo([ELECTRONICS, VEHICLE, FURNITURE, PATENT]);
    schedules = new FakeDepreciationScheduleRepo();
    journalLines = new FakeJournalLineRepository();
    postedInputs = [];

    // All six asset roles are bound, because all six are in
    // REQUIRED_ACCOUNT_ROLES as of M12/M13 — a chart missing one now fails
    // at BOOT, so a suite that modelled one as unbound would be testing a
    // state the application refuses to start in.
    boundRoles = {
      FIXED_ASSET: FIXED_ASSETS_ACCOUNT,
      ACCUMULATED_DEPRECIATION: ACCUMULATED_DEPRECIATION_ACCOUNT,
      DEPRECIATION_EXPENSE: DEPRECIATION_EXPENSE_ACCOUNT,
      INTANGIBLE_ASSET: INTANGIBLE_ASSET_ACCOUNT,
      ACCUMULATED_AMORTIZATION: ACCUMULATED_AMORTIZATION_ACCOUNT,
      AMORTIZATION_EXPENSE: AMORTIZATION_EXPENSE_ACCOUNT,
      BANK: BANK_GL_ACCOUNT,
      GAIN_ON_DISPOSAL: GAIN_ACCOUNT,
      LOSS_ON_DISPOSAL: LOSS_ACCOUNT,
    };

    const resolveOne = async (role: AccountRole) => {
      const account = boundRoles[role];
      // AccountRoleNotBoundError, not NotFoundError — this is what the REAL
      // resolver throws for an unbound role.
      if (!account) throw new AccountRoleNotBoundError([role]);
      return account;
    };

    resolver = {
      resolve: vi.fn(resolveOne),
      // Same shape as `resolve`, but null for an unbound role rather than a
      // throw — see `AccountResolver.tryResolve`. New service tests should use
      // `test/helpers/account-resolver-fake.ts` rather than hand-rolling this.
      tryResolve: vi.fn(async (role: AccountRole) => resolveOne(role).catch(() => null)),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(async (roles: AccountRole[]) => {
        const map = new Map();
        for (const role of roles) map.set(role, await resolveOne(role));
        return map;
      }),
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
        // an unbalanced entry, so EVERY entry this suite posts is checked,
        // not only the ones a test inspects.
        assertBalanced(input.lines);
        postedInputs.push({
          entryType: input.entryType,
          lines: input.lines,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
        });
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
          sourceType: input.sourceType ?? null,
          sourceId: input.sourceId ?? null,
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
          depreciationScheduleRepository: schedules,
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
      categories,
    );
  });

  function acquire(overrides: Partial<Parameters<typeof service.acquireAsset>[0]> = {}) {
    return service.acquireAsset({
      name: 'Laptop',
      categoryId: ELECTRONICS.id,
      cost: '90000.00',
      moneyAccountId: MONEY_ACCOUNT.id,
      createdByFounderId: 'founder-1',
      ...overrides,
    });
  }

  describe('acquireAsset', () => {
    it('rejects a blank name', async () => {
      await expect(acquire({ name: '   ' })).rejects.toThrow(ValidationError);
    });

    it('rejects a non-positive cost', async () => {
      await expect(acquire({ cost: '0.00' })).rejects.toThrow(ValidationError);
    });

    it('rejects an unknown category', async () => {
      await expect(acquire({ categoryId: 'nope' })).rejects.toThrow(NotFoundError);
    });

    it('posts Dr Fixed Assets / Cr Money (2 lines) and creates a linked Asset row in one call', async () => {
      const asset = await acquire({ cost: '90000.00' });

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
      expect(asset.status).toBe('ACTIVE');
      expect(asset.categoryId).toBe(ELECTRONICS.id);
      expect(asset.assetNumber).toBe('FA-0001');

      const eventTypes = events.events.map((e) => e.eventType);
      expect(eventTypes).toContain('journal.posted');
      expect(eventTypes).toContain('asset.created');
    });

    it('stamps the acquisition entry with sourceType ASSET and this asset id (FR-46)', async () => {
      const asset = await acquire();
      expect(postedInputs[0]!.sourceType).toBe('ASSET');
      expect(postedInputs[0]!.sourceId).toBe(asset.id);
    });

    it('every tangible acquisition posts to the same Fixed Assets account regardless of category', async () => {
      await acquire({ categoryId: FURNITURE.id, cost: '5000.00' });
      const line = postedInputs[0]!.lines.find((l) => l.debit);
      expect(line?.accountId).toBe(FIXED_ASSETS_ACCOUNT.id);
    });

    // ── FR-112: the category's editable defaults ─────────────────────

    it('takes the useful life and method from the category when the caller states neither', async () => {
      const asset = await acquire({ categoryId: VEHICLE.id });
      expect(asset.usefulLifeMonths).toBe(60);
      expect(asset.depreciationMethod).toBe('STRAIGHT_LINE');
    });

    it('the caller can override the category default for one asset', async () => {
      const asset = await acquire({ categoryId: VEHICLE.id, usefulLifeMonths: 84 });
      expect(asset.usefulLifeMonths).toBe(84);
    });

    // ── FR-113: the whole schedule is written in the same call ───────

    it('writes the entire depreciation schedule atomically with the acquisition', async () => {
      const asset = await acquire({
        categoryId: VEHICLE.id,
        cost: '60000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 60,
        purchaseDate: new Date(Date.UTC(2026, 0, 15)),
      });

      const schedule = await schedules.findByAssetId(asset.id);
      expect(schedule).toHaveLength(60);

      // R-06, hand-computed. 60,000.00 with no salvage over 60 months is
      // exactly 1,000.00 a month, and the closing value walks down by that
      // amount every period until it reaches 0.00 in month 60.
      expect(schedule[0]!.periodNumber).toBe(1);
      expect(schedule[0]!.openingBookValue.toFixed(2)).toBe('60000.00');
      expect(schedule[0]!.depreciationAmount.toFixed(2)).toBe('1000.00');
      expect(schedule[0]!.closingBookValue.toFixed(2)).toBe('59000.00');
      expect(schedule[59]!.depreciationAmount.toFixed(2)).toBe('1000.00');
      expect(schedule[59]!.accumulatedDepreciation.toFixed(2)).toBe('60000.00');
      expect(schedule[59]!.closingBookValue.toFixed(2)).toBe('0.00');
      expect(schedule.every((row) => row.status === 'SCHEDULED')).toBe(true);
    });

    it('an asset on method NONE gets no schedule at all — not an empty one, none', async () => {
      const asset = await acquire({ depreciationMethod: 'NONE' });
      expect(await schedules.findByAssetId(asset.id)).toEqual([]);
    });

    it('in-service date, not purchase date, decides which month is period 1', async () => {
      const asset = await acquire({
        cost: '3600.00',
        usefulLifeMonths: 36,
        purchaseDate: new Date(Date.UTC(2026, 2, 3)),
        inServiceDate: new Date(Date.UTC(2026, 4, 20)),
      });
      const schedule = await schedules.findByAssetId(asset.id);
      // Period 1 is MAY, the month it entered service — not March, when it
      // was bought, and not April.
      expect(schedule[0]!.periodEnd.toISOString().slice(0, 10)).toBe('2026-05-31');
      // And it starts on the 20th, because the asset was not in service on
      // the 1st (see schedule.ts: no half-month convention anywhere).
      expect(schedule[0]!.periodStart.toISOString().slice(0, 10)).toBe('2026-05-20');
    });

    it('rejects an in-service date before the purchase date', async () => {
      await expect(
        acquire({
          purchaseDate: new Date(Date.UTC(2026, 4, 1)),
          inServiceDate: new Date(Date.UTC(2026, 3, 1)),
        }),
      ).rejects.toThrow(ValidationError);
    });

    // ── The term guards ──────────────────────────────────────────────

    it('rejects a salvage value above cost', async () => {
      await expect(acquire({ cost: '1000.00', salvageValue: '2000.00' })).rejects.toThrow(
        ValidationError,
      );
    });

    it('rejects units of production with no expected units — the rate would divide by nothing', async () => {
      await expect(acquire({ depreciationMethod: 'UNITS_OF_PRODUCTION' })).rejects.toThrow(
        ValidationError,
      );
    });

    it('rejects expected units on a method that does not use them', async () => {
      await expect(
        acquire({ depreciationMethod: 'STRAIGHT_LINE', totalExpectedUnits: '1000' }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a legal life on a TANGIBLE asset — only an intangible has one', async () => {
      await expect(acquire({ legalLifeMonths: 60 })).rejects.toThrow(ValidationError);
    });

    // ── M13: intangibles ─────────────────────────────────────────────

    it('an INTANGIBLE posts to the intangible accounts and takes an IA number', async () => {
      const asset = await acquire({
        name: 'Widget Patent',
        categoryId: PATENT.id,
        cost: '240000.00',
        legalLifeMonths: 120,
      });

      expect(asset.assetClass).toBe('INTANGIBLE');
      expect(asset.assetNumber).toBe('IA-0001');
      expect(asset.assetAccountId).toBe(INTANGIBLE_ASSET_ACCOUNT.id);
      expect(asset.accumulatedAccountId).toBe(ACCUMULATED_AMORTIZATION_ACCOUNT.id);
      expect(asset.expenseAccountId).toBe(AMORTIZATION_EXPENSE_ACCOUNT.id);

      // R-06, hand-computed: an intangible's acquisition debits INTANGIBLE
      // ASSETS, not FIXED ASSETS.
      //   Dr Intangible Assets  240,000.00
      //     Cr Bank              240,000.00
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: INTANGIBLE_ASSET_ACCOUNT.id,
          debit: '240000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: null,
          credit: '240000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
        },
      ]);
    });

    it('TR-DEP-02: an intangible amortizes over the SHORTER of the two lives', async () => {
      const asset = await acquire({
        categoryId: PATENT.id,
        cost: '240000.00',
        usefulLifeMonths: 240,
        legalLifeMonths: 120,
      });

      const schedule = await schedules.findByAssetId(asset.id);
      // 120 periods, not 240: the legal life is shorter and therefore
      // governs. 240,000.00 / 120 = 2,000.00 a month.
      expect(schedule).toHaveLength(120);
      expect(schedule[0]!.depreciationAmount.toFixed(2)).toBe('2000.00');
      expect(schedule[0]!.governingLife).toBe('LEGAL');
      expect(schedule[119]!.closingBookValue.toFixed(2)).toBe('0.00');
    });

    it('FR-121: an intangible cannot be depreciated by any method but straight line', async () => {
      await expect(
        acquire({ categoryId: PATENT.id, depreciationMethod: 'DOUBLE_DECLINING' }),
      ).rejects.toThrow(ValidationError);
    });

    it('a tangible and an intangible number independently — FA-0001 and IA-0001 coexist', async () => {
      const laptop = await acquire();
      const patent = await acquire({ categoryId: PATENT.id, name: 'Patent' });
      expect(laptop.assetNumber).toBe('FA-0001');
      expect(patent.assetNumber).toBe('IA-0001');
      expect(assets.numberPrefixes).toEqual(['FA', 'IA']);
    });
  });

  describe('getAsset / updateAsset', () => {
    it('throws NotFoundError for an unknown asset', async () => {
      await expect(service.getAsset('missing')).rejects.toThrow(NotFoundError);
      await expect(service.updateAsset('missing', { name: 'X' })).rejects.toThrow(NotFoundError);
    });

    it('publishes asset.updated on a plain edit, and the in-use toggle is operational only', async () => {
      const asset = await acquire();

      const updated = await service.updateAsset(asset.id, { inUse: false });
      // The ACCOUNTING status is untouched — an idle asset is still ACTIVE,
      // which is exactly the distinction the old single enum could not make.
      expect(updated.inUse).toBe(false);
      expect(updated.status).toBe('ACTIVE');
      expect(events.events.map((e) => e.eventType)).toContain('asset.updated');
    });

    it('refuses to move an asset between tangible and intangible categories', async () => {
      const asset = await acquire();
      await expect(service.updateAsset(asset.id, { categoryId: PATENT.id })).rejects.toThrow(
        ValidationError,
      );
    });

    it('allows a move within the same class', async () => {
      const asset = await acquire();
      const updated = await service.updateAsset(asset.id, { categoryId: FURNITURE.id });
      expect(updated.categoryId).toBe(FURNITURE.id);
    });
  });

  describe('disposeAsset', () => {
    async function makeAsset(cost = '10000.00') {
      const asset = await acquire({ cost, depreciationMethod: 'NONE' });
      postedInputs.length = 0;
      return asset;
    }

    it('rejects an unknown asset', async () => {
      await expect(
        service.disposeAsset({
          assetId: 'missing',
          disposalProceeds: '1000.00',
          moneyAccountId: MONEY_ACCOUNT.id,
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
          disposedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('a sale at a GAIN posts Dr Money / Cr Fixed Assets / Cr Gain (3 lines)', async () => {
      const asset = await makeAsset('10000.00');

      const disposed = await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '12000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0]!;
      expect(posted.entryType).toBe('ASSET_DISPOSAL');

      // R-06, hand-computed. Cost 10,000.00, accumulated depreciation 0.00
      // (this asset is on method NONE, so nothing has ever depreciated it),
      // so book value 10,000.00 and the gain is 12,000.00 - 10,000.00 =
      // 2,000.00.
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

      // ONE terminal status now, not two. Whether this was a SALE is stated
      // by the proceeds — a fact, rather than a second label that could
      // contradict it.
      expect(disposed.status).toBe('DISPOSED');
      expect(disposed.disposalJournalEntryId).toBeTruthy();
      expect(events.events.map((e) => e.eventType)).toContain('asset.disposed');
    });

    it('a sale at exactly book value posts only 2 lines (no gain/loss line)', async () => {
      const asset = await makeAsset('10000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '10000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Book value 10,000.00 and proceeds 10,000.00,
      // so gain/loss is exactly 0.00 — which is why NO gain or loss line is
      // emitted at all, rather than a zero-amount one.
      //   Dr Bank          10,000.00   (Money Location money-1)
      //     Cr Fixed Assets  10,000.00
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

    it('a disposal at a LOSS posts Dr Money / Dr Loss / Cr Fixed Assets (3 lines)', async () => {
      const asset = await makeAsset('10000.00');

      const disposed = await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '3000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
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
      // THE 7,000.00 IS 7,000.00 BECAUSE THIS ASSET IS ON METHOD NONE.
      // It used to be 7,000.00 because NOTHING in the codebase posted
      // depreciation; that annotation is now obsolete, and the test was
      // changed rather than left with a comment that had stopped being
      // true. `makeAsset` builds a non-depreciating asset explicitly, so
      // the zero here is a stated property of the fixture rather than a
      // property of the whole system. The SAME disposal of the SAME asset
      // with 6,000.00 already depreciated is a 1,000.00 loss (book value
      // 4,000.00, proceeds 3,000.00) plus a 6,000.00 debit clearing the
      // contra account — asserted in "once depreciation exists" below.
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

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '0.00',
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Book value 10,000.00, proceeds 0.00: the whole
      // 10,000.00 is lost, and no money line exists at all because no money
      // moved.
      //   Dr Loss          10,000.00
      //     Cr Fixed Assets  10,000.00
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
        disposedByFounderId: 'founder-1',
      });

      await expect(
        service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: '1.00',
          moneyAccountId: MONEY_ACCOUNT.id,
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
        disposedByFounderId: 'founder-1',
      });

      await expect(service.updateAsset(asset.id, { name: 'New name' })).rejects.toThrow(
        ValidationError,
      );
    });

    /**
     * Disposal closes the schedule, and this is not housekeeping.
     *
     * A SCHEDULED row left behind is picked up by the very next run of the
     * posting job and depreciates an asset the business no longer owns —
     * straight through TR-DEP-01's ceiling, because the disposal has
     * already credited the cost back out.
     */
    it('closes every not-yet-posted schedule row so the job cannot depreciate a sold asset', async () => {
      const asset = await acquire({
        cost: '60000.00',
        usefulLifeMonths: 60,
        purchaseDate: new Date(Date.UTC(2026, 0, 1)),
      });
      expect(await schedules.findByAssetId(asset.id)).toHaveLength(60);
      postedInputs.length = 0;

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '60000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      expect(await schedules.findByAssetId(asset.id)).toEqual([]);
      expect(await schedules.countDuePeriods({ onOrBefore: new Date(Date.UTC(2031, 0, 1)) })).toBe(
        0,
      );
    });
  });

  /**
   * FR-115 / AUD-07 — DISPOSAL IS MEASURED AGAINST BOOK VALUE, NOT COST.
   *
   * These are the tests the old `proceeds.minus(asset.cost)` rule could not
   * pass. **This path is now live**: depreciation posts, so accumulated
   * depreciation is a real number for a real asset, and every case below is
   * one that occurs in ordinary use rather than one being simulated ahead
   * of a future module.
   *
   * The credits are still planted directly into the fake ledger rather than
   * posted through the depreciation engine, and deliberately so — this
   * suite is about what DISPOSAL does with a figure, not about how the
   * figure got there. `depreciation.service.test.ts` proves the engine
   * writes it, and `asset-register.atomicity.test.ts` proves the two meet
   * in a real database.
   */
  describe('disposeAsset — once depreciation exists', () => {
    async function makeDepreciatedAsset(cost: string, accumulated: string) {
      const asset = await acquire({
        name: 'Delivery Van',
        categoryId: VEHICLE.id,
        cost,
        depreciationMethod: 'NONE',
      });
      journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, asset.id, accumulated);
      postedInputs.length = 0;
      return asset;
    }

    it("reads accumulated depreciation from the asset's OWN accumulated account, scoped to THIS asset", async () => {
      const asset = await makeDepreciatedAsset('100000.00', '60000.00');

      await service.disposeAsset({
        assetId: asset.id,
        disposalProceeds: '50000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      // Not merely "it got a number": the query must name the account the
      // asset itself points at (pinned by ROLE at acquisition — never a
      // code, R-11) and must be narrowed to this one asset. An unscoped
      // query would hand a single laptop's disposal the whole company's
      // accumulated depreciation.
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
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Book value 40,000.00, proceeds 40,000.00, so
      // gain/loss is exactly 0.00 and neither disposal role is even
      // resolved.
      //   Dr Bank                       40,000.00   (money-1)
      //   Dr Accumulated Depreciation   60,000.00
      //     Cr Fixed Assets              100,000.00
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
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed, and the worst of the old rule's failures.
      // Book value 100,000.00 - 100,000.00 = 0.00, proceeds 0.00, so
      // gain/loss is 0.00: the entry does nothing but retire the asset and
      // its contra balance together.
      //   Dr Accumulated Depreciation  100,000.00
      //     Cr Fixed Assets             100,000.00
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

    it('an AMORTIZED intangible clears its own contra account, not the depreciation one', async () => {
      const patent = await acquire({
        name: 'Widget Patent',
        categoryId: PATENT.id,
        cost: '240000.00',
        depreciationMethod: 'NONE',
      });
      journalLines.plantCredit(ACCUMULATED_AMORTIZATION_ACCOUNT.id, patent.id, '90000.00');
      postedInputs.length = 0;

      await service.disposeAsset({
        assetId: patent.id,
        disposalProceeds: '100000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      // R-06, hand-computed. Cost 240,000.00, accumulated AMORTIZATION
      // 90,000.00, so book value 150,000.00 and proceeds of 100,000.00 are
      // a 50,000.00 loss.
      //   Dr Bank                        100,000.00   (money-1)
      //   Dr Accumulated Amortization     90,000.00
      //   Dr Loss                         50,000.00
      //     Cr Intangible Assets          240,000.00
      //   debits 240,000.00 = credits 240,000.00
      //
      // This is the case a role-resolving reader would have got wrong. It
      // would have looked up ACCUMULATED_DEPRECIATION, found no lines
      // against this asset, returned zero, and posted a 140,000.00 loss
      // against full cost — AUD-07 reintroduced for one class of asset.
      expect(lineShape(postedInputs[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '100000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: ACCUMULATED_AMORTIZATION_ACCOUNT.id,
          debit: '90000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: INTANGIBLE_ASSET_ACCOUNT.id,
          debit: null,
          credit: '240000.00',
          moneyAccountId: null,
        },
        { accountId: LOSS_ACCOUNT.id, debit: '50000.00', credit: null, moneyAccountId: null },
      ]);
    });
  });

  /**
   * THE COMPATIBILITY CHECK for FR-115.
   *
   * While an asset's accumulated depreciation is zero — a brand-new asset,
   * one on method NONE, one whose first period has not posted yet — book
   * value IS cost, so the book-value rule must produce numerically
   * identical postings to the old `proceeds.minus(asset.cost)` one. This
   * asserts that directly: it recomputes the OLD rule inline and requires
   * the new posting to match it, line for line.
   *
   * The claim this block USED to make — "which it is for every asset in
   * every deployment today" — is no longer true and was removed rather
   * than left standing. What remains true, and is what this proves, is
   * that the book-value rule degenerates exactly to the cost rule when
   * there is nothing to depreciate.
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
        const asset = await acquire({ cost, depreciationMethod: 'NONE' });
        postedInputs.length = 0;

        await service.disposeAsset({
          assetId: asset.id,
          disposalProceeds: proceeds,
          moneyAccountId: proceeds === '0.00' ? undefined : MONEY_ACCOUNT.id,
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

        // The ledger WAS queried this time — the account is pinned on the
        // asset row and always exists now, so there is no short-circuit.
        // It came back zero because nothing has ever credited it for this
        // asset, which is a different and more honest reason than "the
        // account does not exist".
        expect(journalLines.queries).toEqual([
          {
            accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
            journalEntry: { sourceType: 'ASSET', sourceId: asset.id },
          },
        ]);
      });
    }
  });

  describe('categories (FR-112)', () => {
    it('lists them, and hides archived ones by default', async () => {
      expect(await service.listCategories()).toHaveLength(4);
      await service.archiveCategory(FURNITURE.id);
      expect(await service.listCategories()).toHaveLength(3);
      expect(await service.listCategories({ includeArchived: true })).toHaveLength(4);
    });

    it('rejects a duplicate name', async () => {
      await expect(
        service.createCategory({
          name: 'VEHICLE',
          assetClass: 'TANGIBLE',
          defaultUsefulLifeMonths: 60,
        }),
      ).rejects.toThrow('already exists');
    });

    it('rejects a default useful life of zero — the schedule would divide by it', async () => {
      await expect(
        service.createCategory({
          name: 'BUILDING',
          assetClass: 'TANGIBLE',
          defaultUsefulLifeMonths: 0,
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('editing a default does NOT touch an asset already classified under it', async () => {
      const asset = await acquire({ categoryId: VEHICLE.id });
      expect(asset.usefulLifeMonths).toBe(60);

      await service.updateCategory(VEHICLE.id, { defaultUsefulLifeMonths: 96 });

      // The asset keeps the 60 months its schedule was actually built from.
      // A default that reached backwards would silently restate a plan that
      // may already have posted entries.
      expect((await service.getAsset(asset.id)).usefulLifeMonths).toBe(60);
      expect((await schedules.findByAssetId(asset.id)).length).toBe(60);
    });

    it('refuses to point an intangible category at a non-straight-line method (FR-121)', async () => {
      await expect(
        service.updateCategory(PATENT.id, { defaultDepreciationMethod: 'DOUBLE_DECLINING' }),
      ).rejects.toThrow(ValidationError);
    });

    it('archiving a category blocks new acquisitions into it but leaves existing assets alone', async () => {
      const asset = await acquire({ categoryId: VEHICLE.id });
      await service.archiveCategory(VEHICLE.id);

      await expect(acquire({ categoryId: VEHICLE.id })).rejects.toThrow(ValidationError);
      expect((await service.getAsset(asset.id)).categoryId).toBe(VEHICLE.id);
    });
  });
});
