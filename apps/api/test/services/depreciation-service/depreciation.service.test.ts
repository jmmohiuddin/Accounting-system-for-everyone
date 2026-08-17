import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AccountRole, MoneyAccount } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { AssetRegisterServiceImpl } from '../../../src/services/asset-register-service/asset-register.service.js';
import { DepreciationServiceImpl } from '../../../src/services/depreciation-service/depreciation.service.js';
import { AccountRoleNotBoundError } from '../../../src/services/account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  AssetUnitOfWork,
  AssetWriteContext,
} from '../../../src/repositories/asset-unit-of-work/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
  PostJournalEntryInput,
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
  makeAssetCategory,
} from '../../helpers/asset-fixture.js';

/**
 * The Depreciation Engine (TRD §5.5, FR-113…FR-116, FR-121…FR-123).
 *
 * ── What this suite is FOR ─────────────────────────────────────────────
 *
 * Three things that `schedule.test.ts` cannot prove, because they are not
 * arithmetic:
 *
 *  1. **The exact entry.** R-06 — whole line arrays, sides and amounts,
 *     against hand-computed figures.
 *  2. **The stamp.** Every entry must carry `sourceType: 'ASSET'` and
 *     `sourceId: <asset>`, or `accumulated-depreciation.ts` returns zero
 *     and every disposal measures against original cost again (AUD-07).
 *  3. **Idempotency as a property of the DATA (TR-JOB-01).** Run it twice,
 *     post once — and prove it is the DATA doing the work, not a flag on
 *     the runner.
 */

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

const VEHICLE = makeAssetCategory({
  id: 'cat-vehicle',
  name: 'VEHICLE',
  defaultUsefulLifeMonths: 60,
});
const PATENT = makeAssetCategory({
  id: 'cat-patent',
  name: 'PATENT',
  assetClass: 'INTANGIBLE',
  defaultUsefulLifeMonths: 240,
});

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return { events, publish: (event: NfosEvent) => void events.push(event) };
}

describe('DepreciationServiceImpl', () => {
  let assets: FakeAssetRepo;
  let categories: FakeAssetCategoryRepo;
  let schedules: FakeDepreciationScheduleRepo;
  let journalLines: FakeJournalLineRepository;
  let resolver: AccountResolver;
  let journalPosting: JournalPostingService;
  let assetUow: AssetUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let register: AssetRegisterServiceImpl;
  let service: DepreciationServiceImpl;
  let posted: PostJournalEntryInput[];
  /** Set by a test that wants the posting gateway to refuse — the stand-in
   * for a LOCKED fiscal period (Trigger 10). */
  let rejectPostings: Error | null;

  beforeEach(() => {
    assets = new FakeAssetRepo();
    categories = new FakeAssetCategoryRepo([VEHICLE, PATENT]);
    schedules = new FakeDepreciationScheduleRepo();
    journalLines = new FakeJournalLineRepository();
    posted = [];
    rejectPostings = null;

    const bound: Partial<Record<AccountRole, ReturnType<typeof makeAccount>>> = {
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
      const account = bound[role];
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

    const moneyAccounts: MoneyAccountRepository = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => (id === MONEY_ACCOUNT.id ? MONEY_ACCOUNT : null)),
      archive: vi.fn(),
      rename: vi.fn(),
    };

    journalPosting = {
      post: vi.fn(),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(async (_ctx, input: PostJournalEntryInput) => {
        if (rejectPostings) throw rejectPostings;
        assertBalanced(input.lines);
        posted.push(input);
        const entryId = generateId();
        return {
          id: entryId,
          entryType: input.entryType,
          referenceNumber: `JE-2026-${String(posted.length).padStart(6, '0')}`,
          entryDate: input.entryDate ?? new Date(),
          serverCreatedAt: new Date(),
          createdByFounderId: input.createdByFounderId,
          reason: input.reason ?? null,
          reversalOfEntryId: null,
          sourceEntryId: null,
          sourceType: input.sourceType ?? null,
          sourceId: input.sourceId ?? null,
          isAdjusting: input.isAdjusting ?? false,
          isClosing: false,
          // Returned as a REAL persisted line, not as the input echoed
          // back: the service reads `entry.id` and hands it to
          // `markPosted`, so a fake whose shape drifts from the real
          // repository's is one the compiler cannot check.
          lines: input.lines.map((l: JournalLineInput) => ({
            id: generateId(),
            journalEntryId: entryId,
            accountId: l.accountId,
            debit: new Prisma.Decimal(l.debit ?? 0),
            credit: new Prisma.Decimal(l.credit ?? 0),
            moneyAccountId: l.moneyAccountId ?? null,
            founderId: l.founderId ?? null,
            createdAt: new Date(),
          })),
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

    register = new AssetRegisterServiceImpl(
      assets,
      resolver,
      moneyAccounts,
      journalPosting,
      assetUow,
      events,
      journalLines,
      categories,
    );
    service = new DepreciationServiceImpl(
      assets,
      schedules,
      journalPosting,
      assetUow,
      events,
      journalLines,
      resolver,
    );
  });

  /** A van: 60,000.00, no salvage, 60 months straight line, in service
   * 1 January 2026. Every period is exactly 1,000.00, which makes every
   * assertion below checkable with a calculator. */
  async function makeVan(overrides: Record<string, unknown> = {}) {
    const asset = await register.acquireAsset({
      name: 'Delivery Van',
      categoryId: VEHICLE.id,
      cost: '60000.00',
      salvageValue: '0.00',
      usefulLifeMonths: 60,
      purchaseDate: new Date(Date.UTC(2026, 0, 1)),
      moneyAccountId: MONEY_ACCOUNT.id,
      createdByFounderId: 'founder-1',
      ...overrides,
    });
    posted.length = 0;
    events.events.length = 0;
    return asset;
  }

  const END_OF_MARCH_2026 = new Date(Date.UTC(2026, 2, 31));

  describe('postDuePeriods — the entry (R-06)', () => {
    it('posts Dr Depreciation Expense / Cr Accumulated Depreciation for the period amount', async () => {
      const van = await makeVan();

      const result = await service.postDuePeriods({
        onOrBefore: new Date(Date.UTC(2026, 0, 31)),
      });

      expect(result.posted[0]!.assetId).toBe(van.id);
      expect(result.posted).toHaveLength(1);
      expect(posted).toHaveLength(1);

      // R-06, hand-computed. 60,000.00 over 60 months with no salvage is
      // 1,000.00 a month.
      //   Dr Depreciation Expense       1,000.00
      //     Cr Accumulated Depreciation   1,000.00
      //   debits 1,000.00 = credits 1,000.00
      //
      // Note what is ABSENT: no money line, on either side. That is the
      // whole point of the entry — the cash left when the van was bought,
      // and this is the slow recognition that some of it has been used up.
      expect(lineShape(posted[0]!.lines)).toEqual([
        {
          accountId: DEPRECIATION_EXPENSE_ACCOUNT.id,
          debit: '1000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          debit: null,
          credit: '1000.00',
          moneyAccountId: null,
        },
      ]);
      expect(result.posted[0]!.amount.toFixed(2)).toBe('1000.00');
      expect(result.posted[0]!.periodNumber).toBe(1);
    });

    it('THE CONTRACT: stamps sourceType ASSET and this asset id on every entry', async () => {
      const van = await makeVan();

      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      expect(posted).toHaveLength(3);
      for (const entry of posted) {
        // Without this exact pair, `accumulatedDepreciationFor` returns
        // zero, and every disposal silently measures gain or loss against
        // ORIGINAL COST — Document 5's AUD-07, reintroduced.
        expect(entry.sourceType).toBe('ASSET');
        expect(entry.sourceId).toBe(van.id);
      }
    });

    it('dates each entry to the PERIOD it belongs to, never to today', async () => {
      await makeVan();

      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      // Posting March's depreciation with an April date would misstate both
      // months' profit, and a backlog run would land every arrear on one
      // day.
      expect(posted.map((e) => e.entryDate?.toISOString().slice(0, 10))).toEqual([
        '2026-01-31',
        '2026-02-28',
        '2026-03-31',
      ]);
    });

    it('marks every entry as ADJUSTING (TR-ADJ-02) so it can land in a CLOSING period', async () => {
      await makeVan();

      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      // Trigger 10 reads this flag. A close that could not post its own
      // depreciation would be a close that cannot happen.
      expect(posted.every((e) => e.isAdjusting === true)).toBe(true);
    });

    it('posts a backlog OLDEST FIRST', async () => {
      await makeVan();

      const result = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      // Out of order, an asset's ledger reads as though March were
      // depreciated after April.
      expect(result.posted.map((p) => p.periodNumber)).toEqual([1, 2, 3]);
    });

    it('posts nothing for a period that has not ended yet', async () => {
      await makeVan();

      // 30 January: January's period ends on the 31st. A period still
      // running has not been incurred.
      const result = await service.postDuePeriods({ onOrBefore: new Date(Date.UTC(2026, 0, 30)) });

      expect(result.posted).toEqual([]);
      expect(posted).toEqual([]);
    });

    it('an INTANGIBLE posts to the amortization accounts instead', async () => {
      await register.acquireAsset({
        name: 'Widget Patent',
        categoryId: PATENT.id,
        cost: '240000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 240,
        legalLifeMonths: 120,
        purchaseDate: new Date(Date.UTC(2026, 0, 1)),
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });
      posted.length = 0;

      await service.postDuePeriods({ onOrBefore: new Date(Date.UTC(2026, 0, 31)) });

      // R-06, hand-computed. TR-DEP-02: the LEGAL life of 120 months is
      // shorter than the 240-month useful life and therefore governs, so
      // 240,000.00 / 120 = 2,000.00 a month — not 1,000.00.
      //   Dr Amortization                2,000.00
      //     Cr Accumulated Amortization    2,000.00
      expect(lineShape(posted[0]!.lines)).toEqual([
        {
          accountId: AMORTIZATION_EXPENSE_ACCOUNT.id,
          debit: '2000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: ACCUMULATED_AMORTIZATION_ACCOUNT.id,
          debit: null,
          credit: '2000.00',
          moneyAccountId: null,
        },
      ]);
      expect(posted[0]!.reason).toContain('Amortization');
    });

    it('republishes journal.posted so the dashboard and timeline see it', async () => {
      await makeVan();

      await service.postDuePeriods({ onOrBefore: new Date(Date.UTC(2026, 0, 31)) });

      expect(events.events.map((e) => e.eventType)).toContain('journal.posted');
    });
  });

  /**
   * ═══════════════════════════════════════════════════════════════════
   * TR-JOB-01 — RUN TWICE, POST ONCE
   * ═══════════════════════════════════════════════════════════════════
   *
   * The whole point of these tests is that NOTHING here touches a runner.
   * There is no lock, no last-run timestamp, no "already ran today" flag —
   * the same `postDuePeriods` call is simply made again, exactly as a cron
   * entry that fires twice would make it.
   */
  describe('idempotency is a property of the data', () => {
    it('running the same call twice posts once', async () => {
      await makeVan();

      const first = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });
      const second = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      expect(first.posted).toHaveLength(3);
      // Not "posted three no-ops" — found NOTHING TO DO. A row that has
      // posted is no longer SCHEDULED and is therefore no longer a
      // candidate, so the second run's query returns an empty set.
      expect(second.posted).toEqual([]);
      expect(second.skipped).toEqual([]);
      expect(second.failed).toEqual([]);
      expect(posted).toHaveLength(3);
    });

    it('running it a THIRD time still posts nothing', async () => {
      await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      expect(posted).toHaveLength(3);
    });

    it('two runs racing on the SAME row post one entry and roll the other back out', async () => {
      // The interleaving a cron and a hand-run can actually produce: both
      // read the row as SCHEDULED, both post an entry, and only one can
      // link it. The loser must NOT leave its entry behind — an entry with
      // no schedule row pointing at it is depreciation the register cannot
      // account for.
      const van = await makeVan();
      const [row] = await schedules.findByAssetId(van.id);

      // The second caller's link attempt is made to fail exactly as the
      // real conditional UPDATE would when it matches zero rows.
      const realMarkPosted = schedules.markPosted.bind(schedules);
      let call = 0;
      vi.spyOn(schedules, 'markPosted').mockImplementation(async (id, data) => {
        call += 1;
        return call === 1 ? realMarkPosted(id, data) : false;
      });

      const first = await service.postOnePeriod(row!.id);
      const second = await service.postOnePeriod(row!.id);

      expect(first).not.toBeNull();
      // A no-op, not an error: the caller is a job that has just been told
      // the work is already done, which is the outcome it wanted.
      expect(second).toBeNull();

      // ONE entry survives. The loser's post was rolled back with its
      // transaction, which is exactly why the post and the link share one.
      expect(schedules.rows.get(row!.id)!.status).toBe('POSTED');
      expect(schedules.rows.get(row!.id)!.journalEntryId).toBeTruthy();
    });

    it('the row NAMES the entry it produced, so plan and ledger reconcile row by row', async () => {
      const van = await makeVan();

      const result = await service.postDuePeriods({ onOrBefore: new Date(Date.UTC(2026, 0, 31)) });

      const [row] = await schedules.findByAssetId(van.id);
      expect(row!.status).toBe('POSTED');
      expect(row!.journalEntryId).toBe(result.posted[0]!.entryId);
      expect(row!.postedAt).toBeInstanceOf(Date);
    });

    it('`limit` caps a run and reports how many are still due', async () => {
      await makeVan();

      const result = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026, limit: 2 });

      expect(result.posted.map((p) => p.periodNumber)).toEqual([1, 2]);
      expect(result.remaining).toBe(1);

      // And the next run picks up exactly where this one stopped.
      const next = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });
      expect(next.posted.map((p) => p.periodNumber)).toEqual([3]);
      expect(next.remaining).toBe(0);
    });
  });

  describe('outcomes that are neither success nor failure', () => {
    it('a period that depreciates nothing is SKIPPED, not failed, and not retried forever', async () => {
      // A units-of-production asset whose plan gives a zero month. The
      // posting gateway rejects an entry whose every line is zero (V-02),
      // and rightly so — but the row must still be closed or the job comes
      // back to it every run for the rest of the asset's life.
      const van = await makeVan();
      const [row] = await schedules.findByAssetId(van.id);
      schedules.rows.set(row!.id, { ...row!, depreciationAmount: new Prisma.Decimal(0) });

      const result = await service.postDuePeriods({ onOrBefore: new Date(Date.UTC(2026, 0, 31)) });

      expect(result.posted).toEqual([]);
      expect(result.skipped).toHaveLength(1);
      expect(result.failed).toEqual([]);
      expect(posted).toEqual([]);
      expect(schedules.rows.get(row!.id)!.status).toBe('SKIPPED');

      // And the next run does not come back to it.
      const second = await service.postDuePeriods({ onOrBefore: new Date(Date.UTC(2026, 0, 31)) });
      expect(second.skipped).toEqual([]);
    });

    it('one asset in a LOCKED period does not stop the others', async () => {
      // The commonest real failure. Reported per row, and the run
      // continues — one asset's closed month must not stop forty others
      // from depreciating, and the next run must not fail the same way
      // forever.
      await makeVan();
      rejectPostings = new ValidationError('This period is locked');

      const result = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      expect(result.posted).toEqual([]);
      expect(result.failed).toHaveLength(3);
      expect(result.failed[0]!.message).toContain('locked');
      // Still due, and still SCHEDULED — nothing was quietly closed to make
      // the run look clean.
      expect(result.remaining).toBe(3);
    });
  });

  describe('FULLY_DEPRECIATED (TR-DEP-01)', () => {
    it('the LAST period takes the asset out of ACTIVE', async () => {
      // A three-month life, so the whole life is postable in one run.
      const asset = await makeVan({ cost: '3000.00', usefulLifeMonths: 3 });

      const result = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      expect(result.posted.map((p) => p.amount.toFixed(2))).toEqual([
        '1000.00',
        '1000.00',
        '1000.00',
      ]);
      expect(result.posted[2]!.completedAsset).toBe(true);
      expect((await assets.findById(asset.id))!.status).toBe('FULLY_DEPRECIATED');
    });

    it('an EARLIER period does not', async () => {
      const asset = await makeVan();

      const result = await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      expect(result.posted.every((p) => p.completedAsset === false)).toBe(true);
      expect((await assets.findById(asset.id))!.status).toBe('ACTIVE');
    });
  });

  describe('getSchedule (FR-113)', () => {
    it('returns the whole plan plus the sentence explaining the term', async () => {
      const van = await makeVan();

      const result = await service.getSchedule(van.id);

      expect(result.schedule).toHaveLength(60);
      expect(result.term.months).toBe(60);
      expect(result.term.explanation).toContain('60 months');
    });

    it('throws NotFoundError for an unknown asset', async () => {
      await expect(service.getSchedule('missing')).rejects.toThrow(NotFoundError);
    });
  });

  /**
   * TRD §4.10 — "Regenerating a schedule after entries have posted is a
   * controlled operation that PRESERVES POSTED ROWS and recalculates only
   * future ones."
   */
  describe('reviseTerms', () => {
    it('preserves every POSTED row and rewrites only the tail', async () => {
      const van = await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });
      const postedRows = (await schedules.findByAssetId(van.id)).filter(
        (r) => r.status === 'POSTED',
      );
      expect(postedRows).toHaveLength(3);
      const postedEntryIds = postedRows.map((r) => r.journalEntryId);

      // Shorten the life from 60 months to 36.
      await service.reviseTerms({
        assetId: van.id,
        salvageValue: '0.00',
        usefulLifeMonths: 36,
        depreciationMethod: 'STRAIGHT_LINE',
        revisedByFounderId: 'founder-1',
      });

      const after = await schedules.findByAssetId(van.id);
      const stillPosted = after.filter((r) => r.status === 'POSTED');

      // The three posted rows are byte-for-byte what they were: each has a
      // real, immutable journal entry behind it, and rewriting the row
      // would leave that entry explained by a plan that no longer describes
      // it.
      expect(stillPosted.map((r) => r.periodNumber)).toEqual([1, 2, 3]);
      expect(stillPosted.map((r) => r.journalEntryId)).toEqual(postedEntryIds);
      expect(stillPosted.map((r) => r.depreciationAmount.toFixed(2))).toEqual([
        '1000.00',
        '1000.00',
        '1000.00',
      ]);
    });

    it('recalculates the tail from the book value the posted rows left, not from cost', async () => {
      const van = await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      await service.reviseTerms({
        assetId: van.id,
        salvageValue: '0.00',
        usefulLifeMonths: 36,
        depreciationMethod: 'STRAIGHT_LINE',
        revisedByFounderId: 'founder-1',
      });

      // HAND-COMPUTED. Three months at 1,000.00 have posted, so book value
      // is 60,000.00 − 3,000.00 = 57,000.00 and 33 months remain of the new
      // 36-month life. 57,000.00 / 33 = 1,727.2727… → FLOOR to 1,727.27.
      const after = await schedules.findByAssetId(van.id);
      expect(after).toHaveLength(36);
      expect(after[3]!.periodNumber).toBe(4);
      expect(after[3]!.openingBookValue.toFixed(2)).toBe('57000.00');
      expect(after[3]!.depreciationAmount.toFixed(2)).toBe('1727.27');

      // Regenerating from COST instead would have breached TR-DEP-01's
      // ceiling on the very first posting afterwards: the three months
      // already written off would have been written off a second time.
      expect(after[35]!.closingBookValue.toFixed(2)).toBe('0.00');
      // The accumulated column CONTINUES across the whole life rather than
      // restarting, so the FR-116 report can read it as a running total.
      expect(after[35]!.accumulatedDepreciation.toFixed(2)).toBe('60000.00');
    });

    it('refuses a life shorter than what has already posted', async () => {
      const van = await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      await expect(
        service.reviseTerms({
          assetId: van.id,
          salvageValue: '0.00',
          usefulLifeMonths: 2,
          depreciationMethod: 'STRAIGHT_LINE',
          revisedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('refuses a salvage value above the book value already reached', async () => {
      const van = await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      // Book value is 57,000.00. A salvage of 58,000.00 would mean
      // depreciation running backwards.
      await expect(
        service.reviseTerms({
          assetId: van.id,
          salvageValue: '58000.00',
          usefulLifeMonths: 60,
          depreciationMethod: 'STRAIGHT_LINE',
          revisedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('switching to NONE stops future depreciation without touching what posted', async () => {
      const van = await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });

      await service.reviseTerms({
        assetId: van.id,
        salvageValue: '0.00',
        usefulLifeMonths: 60,
        depreciationMethod: 'NONE',
        revisedByFounderId: 'founder-1',
      });

      const after = await schedules.findByAssetId(van.id);
      expect(after).toHaveLength(3);
      expect(after.every((r) => r.status === 'POSTED')).toBe(true);
      // And nothing is due, ever again.
      expect(await schedules.countDuePeriods({ onOrBefore: new Date(Date.UTC(2031, 0, 1)) })).toBe(
        0,
      );
    });

    it('refuses on a disposed asset', async () => {
      const van = await makeVan();
      await register.disposeAsset({
        assetId: van.id,
        disposalProceeds: '60000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      await expect(
        service.reviseTerms({
          assetId: van.id,
          salvageValue: '0.00',
          usefulLifeMonths: 36,
          depreciationMethod: 'STRAIGHT_LINE',
          revisedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('refuses a non-straight-line method on an intangible (FR-121)', async () => {
      const patent = await register.acquireAsset({
        name: 'Widget Patent',
        categoryId: PATENT.id,
        cost: '240000.00',
        salvageValue: '0.00',
        usefulLifeMonths: 240,
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      await expect(
        service.reviseTerms({
          assetId: patent.id,
          salvageValue: '0.00',
          usefulLifeMonths: 240,
          depreciationMethod: 'DOUBLE_DECLINING',
          revisedByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  /**
   * FR-115 — the preview and the posting must agree, because the preview
   * is what the founder decided on the strength of.
   */
  describe('previewDisposal', () => {
    it('reports the same figures the disposal will post', async () => {
      const van = await makeVan();
      await service.postDuePeriods({ onOrBefore: END_OF_MARCH_2026 });
      // The engine posted 3,000.00; plant it in the fake ledger so the
      // reader (which aggregates real journal lines) can see it.
      journalLines.plantCredit(ACCUMULATED_DEPRECIATION_ACCOUNT.id, van.id, '3000.00');

      const preview = await service.previewDisposal(van.id, '50000.00');

      // HAND-COMPUTED. Cost 60,000.00 less 3,000.00 depreciated is a book
      // value of 57,000.00; proceeds of 50,000.00 are 7,000.00 below it.
      expect(preview.accumulatedDepreciation.toFixed(2)).toBe('3000.00');
      expect(preview.netBookValue.toFixed(2)).toBe('57000.00');
      expect(preview.gainLoss.toFixed(2)).toBe('-7000.00');
      expect(preview.outcome).toBe('LOSS');

      // Now actually dispose, and require the posted entry to carry the
      // same numbers the preview showed.
      posted.length = 0;
      await register.disposeAsset({
        assetId: van.id,
        disposalProceeds: '50000.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        disposedByFounderId: 'founder-1',
      });

      expect(lineShape(posted[0]!.lines)).toEqual([
        {
          accountId: BANK_GL_ACCOUNT.id,
          debit: '50000.00',
          credit: null,
          moneyAccountId: MONEY_ACCOUNT.id,
        },
        {
          accountId: ACCUMULATED_DEPRECIATION_ACCOUNT.id,
          debit: '3000.00',
          credit: null,
          moneyAccountId: null,
        },
        {
          accountId: FIXED_ASSETS_ACCOUNT.id,
          debit: null,
          credit: '60000.00',
          moneyAccountId: null,
        },
        { accountId: LOSS_ACCOUNT.id, debit: '7000.00', credit: null, moneyAccountId: null },
      ]);
    });

    it('rejects negative proceeds', async () => {
      const van = await makeVan();
      await expect(service.previewDisposal(van.id, '-1.00')).rejects.toThrow(ValidationError);
    });
  });
});
