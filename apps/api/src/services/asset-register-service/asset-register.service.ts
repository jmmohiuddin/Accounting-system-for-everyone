import { Prisma, type Asset, type AssetCategory, type AssetClass } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { ConflictError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { assetRepository } from '../../repositories/asset-repository/asset.repository.js';
import type { AssetRepository } from '../../repositories/asset-repository/types.js';
import { assetCategoryRepository } from '../../repositories/asset-category-repository/asset-category.repository.js';
import type { AssetCategoryRepository } from '../../repositories/asset-category-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { assetUnitOfWork } from '../../repositories/asset-unit-of-work/asset-unit-of-work.js';
import type { AssetUnitOfWork } from '../../repositories/asset-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService, JournalLineInput } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import type { AccountRole } from '@prisma/client';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { generateSchedule, startOfUtcDay } from '../depreciation-service/schedule.js';
import { computeDisposal } from '../depreciation-service/disposal.js';
import { accumulatedDepreciationFor } from './accumulated-depreciation.js';
import type {
  AssetListFilter,
  AssetRegisterService,
  CreateAssetCategoryInput,
  CreateAssetInput,
  DisposeAssetInput,
  UpdateAssetCategoryInput,
  UpdateAssetInput,
} from './types.js';

/**
 * The three account roles an asset posts through, by class.
 *
 * ── Why this is a table and not an if ─────────────────────────────────
 *
 * A tangible asset and an intangible one differ in exactly six ways: three
 * account roles, one number prefix, and two words in the UI. Spelling the
 * difference once, as data, is what stops "depreciation" and
 * "amortization" from being two parallel code paths that drift — which is
 * the shape M13 would otherwise take, and the reason TRD §4.10 models both
 * on ONE `Asset` with an `assetClass` discriminator rather than on two
 * models.
 *
 * All six roles are in `REQUIRED_ACCOUNT_ROLES` as of this change, so a
 * chart missing one fails at BOOT rather than at the first acquisition.
 */
const ACCOUNT_ROLES_BY_CLASS: Record<
  AssetClass,
  { asset: AccountRole; accumulated: AccountRole; expense: AccountRole; numberPrefix: string }
> = {
  TANGIBLE: {
    asset: 'FIXED_ASSET',
    accumulated: 'ACCUMULATED_DEPRECIATION',
    expense: 'DEPRECIATION_EXPENSE',
    numberPrefix: 'FA',
  },
  INTANGIBLE: {
    asset: 'INTANGIBLE_ASSET',
    accumulated: 'ACCUMULATED_AMORTIZATION',
    expense: 'AMORTIZATION_EXPENSE',
    numberPrefix: 'IA',
  },
};

export class AssetRegisterServiceImpl implements AssetRegisterService {
  constructor(
    private readonly assets: AssetRepository = assetRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly assetUow: AssetUnitOfWork = assetUnitOfWork,
    private readonly events: EventPublisher = eventBus,
    /** Appended following this codebase's append-only constructor
     * convention, so no existing positional construction had to change.
     * Read by `accumulatedDepreciationFor` only — disposal needs the
     * asset's accumulated depreciation, and the ledger is where that
     * lives. Deliberately read OUTSIDE the unit of work, like every other
     * lookup `disposeAsset` performs before it opens one. */
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    /** Added for M12: an asset's category supplies the defaults FR-112
     * requires and the `assetClass` that decides which three accounts it
     * posts through. */
    private readonly categories: AssetCategoryRepository = assetCategoryRepository,
  ) {}

  async acquireAsset(input: CreateAssetInput): Promise<Asset> {
    if (!input.name.trim()) {
      throw new ValidationError('An asset needs a name');
    }
    const cost = new Prisma.Decimal(input.cost);
    if (!cost.greaterThan(0)) {
      throw new ValidationError('An asset cost must be greater than zero');
    }

    const category = await this.categories.findById(input.categoryId);
    if (!category) {
      throw new NotFoundError(`Asset category ${input.categoryId} does not exist`);
    }
    if (category.archivedAt) {
      throw new ValidationError(
        `The category "${category.name}" is archived. Choose an active category for a new asset.`,
      );
    }

    // The class comes from the CATEGORY, never from the caller. A patent
    // filed under EQUIPMENT and a laptop filed under PATENT are both states
    // the API would otherwise have to police on every request; deriving the
    // class from the classification removes the disagreement instead of
    // validating it.
    const assetClass = category.assetClass;
    const roles = ACCOUNT_ROLES_BY_CLASS[assetClass];

    // FR-112: any term the caller leaves out falls back to the category's
    // editable default.
    const usefulLifeMonths = input.usefulLifeMonths ?? category.defaultUsefulLifeMonths;
    const depreciationMethod = input.depreciationMethod ?? category.defaultDepreciationMethod;
    const salvageValue = new Prisma.Decimal(input.salvageValue ?? '0');
    const totalExpectedUnits =
      input.totalExpectedUnits == null ? null : new Prisma.Decimal(input.totalExpectedUnits);

    this.validateTerms({
      assetClass,
      cost,
      salvageValue,
      usefulLifeMonths,
      legalLifeMonths: input.legalLifeMonths,
      depreciationMethod,
      totalExpectedUnits,
    });

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    // Resolved by ROLE (R-11) — never the account that happens to sit at
    // one code today — and then PINNED onto the Asset row, so re-binding a
    // role tomorrow cannot retroactively move where this asset's remaining
    // 239 monthly entries land.
    const accounts = await this.resolver.resolveMany([
      roles.asset,
      roles.accumulated,
      roles.expense,
    ]);
    const assetAccount = accounts.get(roles.asset)!;
    const accumulatedAccount = accounts.get(roles.accumulated)!;
    const expenseAccount = accounts.get(roles.expense)!;

    const purchaseDate = startOfUtcDay(input.purchaseDate ?? new Date());
    const inServiceDate = startOfUtcDay(input.inServiceDate ?? purchaseDate);
    if (inServiceDate < purchaseDate) {
      throw new ValidationError(
        'An asset cannot be in service before it was purchased. Check the in-service date.',
      );
    }

    // Generated BEFORE the transaction opens: it is pure arithmetic over
    // the inputs (see schedule.ts), so it neither needs nor should hold a
    // SERIALIZABLE transaction open while it runs. The same reasoning, and
    // the same placement, as LoanService's own schedule generation.
    const plan = generateSchedule({
      cost,
      salvageValue,
      usefulLifeMonths,
      legalLifeMonths: input.legalLifeMonths,
      inServiceDate,
      method: depreciationMethod,
      totalExpectedUnits,
    });

    let postedReferenceNumber = '';
    const assetId = generateId();
    const asset = await this.assetUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'ASSET_CONVERSION',
        entryDate: purchaseDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Asset acquired: ${input.name}`,
        // Stamped from the moment of acquisition, so an asset's COMPLETE
        // ledger history — the purchase, every month of depreciation — is
        // one query on the same pair.
        sourceType: 'ASSET',
        sourceId: assetId,
        lines: [
          { accountId: assetAccount.id, debit: cost },
          { accountId: moneyGLAccount.id, credit: cost, moneyAccountId: moneyAccount.id },
        ],
      });
      postedReferenceNumber = entry.referenceNumber;

      // MAX+1, read inside this SERIALIZABLE transaction — see
      // `nextAssetNumber` for why that is the whole concurrency argument.
      const assetNumber = await ctx.assetRepository.nextAssetNumber(roles.numberPrefix);

      const created = await ctx.assetRepository.create({
        id: assetId,
        assetNumber,
        name: input.name,
        description: input.description,
        assetClass,
        categoryId: category.id,
        purchaseDate,
        inServiceDate,
        cost,
        salvageValue,
        usefulLifeMonths,
        legalLifeMonths: input.legalLifeMonths ?? null,
        depreciationMethod,
        totalExpectedUnits,
        assetAccountId: assetAccount.id,
        accumulatedAccountId: accumulatedAccount.id,
        expenseAccountId: expenseAccount.id,
        notes: input.notes,
        acquisitionJournalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });

      await ctx.depreciationScheduleRepository.createMany(
        plan.map((period) => ({
          id: generateId(),
          assetId: created.id,
          periodNumber: period.periodNumber,
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          openingBookValue: period.openingBookValue,
          depreciationAmount: period.depreciationAmount,
          accumulatedDepreciation: period.accumulatedDepreciation,
          closingBookValue: period.closingBookValue,
          unitsThisPeriod: period.unitsThisPeriod,
          governingLife: period.governingLife,
        })),
      );

      return created;
    });

    this.publishAcquired(asset, postedReferenceNumber);
    return asset;
  }

  async listAssets(filter: AssetListFilter = {}): Promise<Asset[]> {
    return this.assets.findMany(filter);
  }

  async getAsset(id: string): Promise<Asset> {
    const asset = await this.assets.findById(id);
    if (!asset) {
      throw new NotFoundError(`Asset ${id} does not exist`);
    }
    return asset;
  }

  async updateAsset(id: string, input: UpdateAssetInput): Promise<Asset> {
    const existing = await this.assets.findById(id);
    if (!existing) {
      throw new NotFoundError(`Asset ${id} does not exist`);
    }
    if (existing.disposalJournalEntryId) {
      throw new ValidationError('Cannot update a disposed asset');
    }

    if (input.categoryId && input.categoryId !== existing.categoryId) {
      const category = await this.categories.findById(input.categoryId);
      if (!category) {
        throw new NotFoundError(`Asset category ${input.categoryId} does not exist`);
      }
      // Moving a fixed asset into an intangible category (or the reverse)
      // would change which three accounts it posts through, while its
      // acquisition entry and every posted depreciation entry stay where
      // they already are. The register would then disagree with the ledger
      // about where this asset's cost lives — and nothing would fail,
      // because both sets of entries balance.
      if (category.assetClass !== existing.assetClass) {
        // Document 8 §13.3 V-01: no Tier 1 term ("posting") and no rule id
        // in anything a founder reads. The REASON is in the comment above;
        // the message says what to do about it.
        throw new ValidationError(
          `"${category.name}" is for ${category.assetClass === 'INTANGIBLE' ? 'things you cannot touch, like patents and software' : 'physical things'}, ` +
            `and this is not one of those. An item cannot be moved between the two — its money is ` +
            'already recorded under the kind it was set up as. Create it again under the right kind instead.',
        );
      }
    }

    const updated = await this.assets.update(id, input);
    this.events.publish(createEvent('asset.updated', { assetId: updated.id, name: updated.name }));
    return updated;
  }

  async archiveAsset(id: string): Promise<void> {
    const existing = await this.assets.findById(id);
    if (!existing) {
      throw new NotFoundError(`Asset ${id} does not exist`);
    }
    await this.assets.archive(id);
    this.events.publish(createEvent('asset.archived', { assetId: id }));
  }

  async disposeAsset(input: DisposeAssetInput): Promise<Asset> {
    const asset = await this.assets.findById(input.assetId);
    if (!asset) {
      throw new NotFoundError(`Asset ${input.assetId} does not exist`);
    }
    if (asset.archivedAt) {
      throw new ValidationError('Cannot dispose an archived asset');
    }
    if (asset.disposalJournalEntryId) {
      throw new ValidationError('This asset has already been disposed');
    }

    const proceeds = new Prisma.Decimal(input.disposalProceeds);
    if (proceeds.lessThan(0)) {
      throw new ValidationError('Disposal proceeds cannot be negative');
    }
    if (proceeds.greaterThan(0) && !input.moneyAccountId) {
      throw new ValidationError(
        'A Money Location is required when disposal proceeds are greater than zero',
      );
    }

    // FR-115: a disposal removes the asset's COST **and** its ACCUMULATED
    // DEPRECIATION, and gain or loss is whatever balances the entry. So the
    // figure the sale is measured against is BOOK VALUE, never cost.
    //
    // This used to read `proceeds.minus(asset.cost)` (AUD-07). That was
    // only correct while accumulated depreciation was zero — which it was
    // for the whole life of the register up to this change, and which is
    // precisely what made it dangerous instead of obviously wrong: right
    // numbers then, silently wrong ones on every disposal the moment
    // depreciation landed, with nothing failing. **Depreciation has now
    // landed.** This path is live.
    //
    // `accumulated-depreciation.ts` is the single source of this number.
    const accumulatedDepreciation = await accumulatedDepreciationFor(
      asset.id,
      asset.accumulatedAccountId,
      this.journalLines,
    );

    // The SAME pure function the preview endpoint calls, so what the
    // founder was shown and what actually posts cannot differ.
    const disposal = computeDisposal(asset.cost, accumulatedDepreciation, proceeds);
    const disposedDate = startOfUtcDay(input.entryDate ?? new Date());

    const lines: JournalLineInput[] = [];

    if (proceeds.greaterThan(0)) {
      const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
        this.moneyAccounts,
        this.resolver,
        input.moneyAccountId!,
      );
      lines.push({
        accountId: moneyGLAccount.id,
        debit: proceeds,
        moneyAccountId: moneyAccount.id,
      });
    }

    // Clearing the contra-asset: depreciation credited it up over the
    // asset's life, so disposal debits the whole accumulated balance back
    // out. Emitted only when there is something to clear — an asset
    // disposed before its first period posts has nothing, and an asset on
    // method NONE never will. The account comes from the ASSET ROW, pinned
    // at acquisition, so it is necessarily the same one the depreciation
    // credited.
    if (accumulatedDepreciation.greaterThan(0)) {
      lines.push({
        accountId: asset.accumulatedAccountId,
        debit: accumulatedDepreciation,
      });
    }

    lines.push({ accountId: asset.assetAccountId, credit: asset.cost });

    // Selling above or below BOOK VALUE lands in whichever of the two
    // disposal roles the sign calls for — resolved only on the branch
    // actually taken, so a chart that has never needed one of them still
    // works until it does. Both are the same two roles for a tangible and
    // an intangible asset: a gain on selling a patent is still a gain.
    if (disposal.outcome === 'GAIN') {
      const gainAccount = await this.resolver.resolve('GAIN_ON_DISPOSAL');
      lines.push({ accountId: gainAccount.id, credit: disposal.gainLoss });
    } else if (disposal.outcome === 'LOSS') {
      const lossAccount = await this.resolver.resolve('LOSS_ON_DISPOSAL');
      lines.push({ accountId: lossAccount.id, debit: disposal.gainLoss.abs() });
    }

    let postedReferenceNumber = '';
    const disposed = await this.assetUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'ASSET_DISPOSAL',
        entryDate: disposedDate,
        createdByFounderId: input.disposedByFounderId,
        reason: `Asset disposed: ${asset.name}`,
        lines,
      });
      postedReferenceNumber = entry.referenceNumber;

      // Every period that had not yet posted is closed as SKIPPED. Left
      // SCHEDULED they would be picked up by the very next run of the
      // posting job and depreciate an asset the business no longer owns —
      // straight through TR-DEP-01's ceiling, because the disposal has
      // already removed the cost.
      await ctx.depreciationScheduleRepository.deleteUnpostedFrom(asset.id, 1);

      return ctx.assetRepository.markDisposed(asset.id, {
        disposalJournalEntryId: entry.id,
        disposalProceeds: proceeds,
        disposalDate: disposedDate,
        disposedAt: new Date(),
        disposedByFounderId: input.disposedByFounderId,
      });
    });

    this.publishDisposed(disposed, postedReferenceNumber);
    return disposed;
  }

  // ── FR-112: categories, and their editable defaults ───────────────────

  async listCategories(
    filter: { includeArchived?: boolean; assetClass?: AssetClass } = {},
  ): Promise<AssetCategory[]> {
    return this.categories.findMany(filter);
  }

  async createCategory(input: CreateAssetCategoryInput): Promise<AssetCategory> {
    const name = input.name.trim();
    if (!name) {
      throw new ValidationError('A category needs a name');
    }
    if (!Number.isInteger(input.defaultUsefulLifeMonths) || input.defaultUsefulLifeMonths < 1) {
      throw new ValidationError(
        'A default useful life must be a whole number of months, at least 1',
      );
    }
    const existing = await this.categories.findByName(name);
    if (existing) {
      throw new ConflictError(`A category named "${name}" already exists`);
    }
    return this.categories.create({
      id: generateId(),
      name,
      assetClass: input.assetClass,
      defaultUsefulLifeMonths: input.defaultUsefulLifeMonths,
      defaultDepreciationMethod: input.defaultDepreciationMethod ?? 'STRAIGHT_LINE',
    });
  }

  async updateCategory(id: string, input: UpdateAssetCategoryInput): Promise<AssetCategory> {
    const existing = await this.categories.findById(id);
    if (!existing) {
      throw new NotFoundError(`Asset category ${id} does not exist`);
    }
    if (
      input.defaultUsefulLifeMonths !== undefined &&
      (!Number.isInteger(input.defaultUsefulLifeMonths) || input.defaultUsefulLifeMonths < 1)
    ) {
      throw new ValidationError(
        'A default useful life must be a whole number of months, at least 1',
      );
    }
    if (
      existing.assetClass === 'INTANGIBLE' &&
      input.defaultDepreciationMethod !== undefined &&
      input.defaultDepreciationMethod !== 'STRAIGHT_LINE' &&
      input.defaultDepreciationMethod !== 'NONE'
    ) {
      throw new ValidationError(
        'Patents, software and licences are always written off evenly, the same amount every month. Choose that, or None.',
      );
    }
    // Editing a default does NOT touch any asset already classified here.
    // FR-112 calls these defaults, and a default that reached backwards
    // would silently restate schedules that have already posted entries.
    return this.categories.update(id, input);
  }

  async archiveCategory(id: string): Promise<void> {
    const existing = await this.categories.findById(id);
    if (!existing) {
      throw new NotFoundError(`Asset category ${id} does not exist`);
    }
    await this.categories.archive(id);
  }

  // ── shared ────────────────────────────────────────────────────────────

  /**
   * The term combinations that are not merely unusual but incoherent —
   * each one a state whose schedule would be arithmetically undefined or
   * would contradict a stated requirement. Collected in one place because
   * two callers need them (acquisition here, revision in
   * DepreciationService) and a rule enforced in one of two places is a rule
   * with a way round it.
   */
  private validateTerms(terms: {
    assetClass: AssetClass;
    cost: Prisma.Decimal;
    salvageValue: Prisma.Decimal;
    usefulLifeMonths: number;
    legalLifeMonths?: number;
    depreciationMethod: CreateAssetInput['depreciationMethod'];
    totalExpectedUnits: Prisma.Decimal | null;
  }): void {
    if (terms.salvageValue.isNegative()) {
      throw new ValidationError('A salvage value cannot be negative');
    }
    if (terms.salvageValue.greaterThan(terms.cost)) {
      throw new ValidationError('A salvage value cannot be greater than the asset cost');
    }
    if (!Number.isInteger(terms.usefulLifeMonths) || terms.usefulLifeMonths < 1) {
      throw new ValidationError('A useful life must be a whole number of months, at least 1');
    }
    if (terms.assetClass === 'TANGIBLE' && terms.legalLifeMonths != null) {
      throw new ValidationError(
        'A legal life belongs to an intangible asset. A tangible asset has only a useful life.',
      );
    }
    if (
      terms.legalLifeMonths != null &&
      (!Number.isInteger(terms.legalLifeMonths) || terms.legalLifeMonths < 1)
    ) {
      throw new ValidationError('A legal life must be a whole number of months, at least 1');
    }
    // FR-121 says intangibles amortize STRAIGHT-LINE, in those words. The
    // other two methods are not merely discouraged for them — a patent does
    // not produce units, and a declining balance on a legal right is not a
    // thing the requirement contemplates.
    if (
      terms.assetClass === 'INTANGIBLE' &&
      terms.depreciationMethod !== 'STRAIGHT_LINE' &&
      terms.depreciationMethod !== 'NONE'
    ) {
      throw new ValidationError(
        'Patents, software and licences are always written off evenly, the same amount every month. Choose that, or None if it never loses value.',
      );
    }
    if (terms.depreciationMethod === 'UNITS_OF_PRODUCTION') {
      if (terms.totalExpectedUnits === null || !terms.totalExpectedUnits.greaterThan(0)) {
        throw new ValidationError(
          'Units of production needs a total expected units figure greater than zero — it is what the per-unit rate is divided by.',
        );
      }
    } else if (terms.totalExpectedUnits !== null) {
      throw new ValidationError(
        'Total expected units only applies to the units-of-production method.',
      );
    }
  }

  /** Best-effort, post-commit only -- postWithinTransaction never
   * publishes anything on its own, so journal.posted is republished
   * here so Dashboard/Timeline/Audit Trail see this entry like any
   * other normal posting (same reasoning as Client/Vendor Due's own
   * receipt/payment publishers). */
  private publishAcquired(asset: Asset, referenceNumber: string): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: asset.acquisitionJournalEntryId,
          referenceNumber,
          entryType: 'ASSET_CONVERSION',
          createdByFounderId: asset.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('asset.created', {
          assetId: asset.id,
          name: asset.name,
          createdByFounderId: asset.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed -- same reasoning as every other
      // post-commit publisher in this codebase.
    }
  }

  private publishDisposed(asset: Asset, referenceNumber: string): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: asset.disposalJournalEntryId!,
          referenceNumber,
          entryType: 'ASSET_DISPOSAL',
          createdByFounderId: asset.disposedByFounderId!,
        }),
      );
      this.events.publish(
        createEvent('asset.disposed', {
          assetId: asset.id,
          disposalJournalEntryId: asset.disposalJournalEntryId!,
          disposedByFounderId: asset.disposedByFounderId!,
        }),
      );
    } catch {
      // Deliberately swallowed.
    }
  }
}

export const assetRegisterService = new AssetRegisterServiceImpl();
