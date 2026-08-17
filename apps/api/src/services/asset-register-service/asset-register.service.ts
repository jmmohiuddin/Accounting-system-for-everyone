import { Prisma, type Asset } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { assetRepository } from '../../repositories/asset-repository/asset.repository.js';
import type { AssetRepository } from '../../repositories/asset-repository/types.js';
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
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { accumulatedDepreciationFor } from './accumulated-depreciation.js';
import type {
  AssetListFilter,
  AssetRegisterService,
  CreateAssetInput,
  DisposeAssetInput,
  UpdateAssetInput,
} from './types.js';

export class AssetRegisterServiceImpl implements AssetRegisterService {
  constructor(
    private readonly assets: AssetRepository = assetRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly assetUow: AssetUnitOfWork = assetUnitOfWork,
    private readonly events: EventPublisher = eventBus,
    /** Appended last, following this codebase's append-only constructor
     * convention, so no existing positional construction had to change.
     * Read by `accumulatedDepreciationFor` only — disposal needs the
     * asset's accumulated depreciation, and the ledger is where that
     * lives. Deliberately read OUTSIDE the unit of work, like every other
     * lookup `disposeAsset` performs before it opens one. */
    private readonly journalLines: JournalLineRepository = journalLineRepository,
  ) {}

  async acquireAsset(input: CreateAssetInput): Promise<Asset> {
    if (!input.name.trim()) {
      throw new ValidationError('An asset needs a name');
    }
    const cost = new Prisma.Decimal(input.cost);
    if (!cost.greaterThan(0)) {
      throw new ValidationError('An asset cost must be greater than zero');
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    // Acquiring an asset moves value from a Money Location into the
    // business's fixed-asset holding — the FIXED_ASSET role, never the
    // account that happens to sit at one code today (R-11).
    const fixedAssetsAccount = await this.resolver.resolve('FIXED_ASSET');
    const purchaseDate = input.purchaseDate ?? new Date();

    let postedReferenceNumber = '';
    const asset = await this.assetUow.runSerializable(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'ASSET_CONVERSION',
        entryDate: purchaseDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Asset acquired: ${input.name}`,
        lines: [
          { accountId: fixedAssetsAccount.id, debit: cost },
          { accountId: moneyGLAccount.id, credit: cost, moneyAccountId: moneyAccount.id },
        ],
      });
      postedReferenceNumber = entry.referenceNumber;

      return ctx.assetRepository.create({
        id: generateId(),
        name: input.name,
        category: input.category,
        purchaseDate,
        cost,
        notes: input.notes,
        acquisitionJournalEntryId: entry.id,
        createdByFounderId: input.createdByFounderId,
      });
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
    if (input.status && input.status !== 'IN_USE' && input.status !== 'IDLE') {
      throw new ValidationError(
        'Status can only be set to IN_USE or IDLE here -- disposing an asset is a separate action',
      );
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

    // Disposal credits the asset back out of the same role acquireAsset
    // debited it into — see there for why this is a role, not a code.
    const fixedAssetsAccount = await this.resolver.resolve('FIXED_ASSET');

    // FR-115: a disposal removes the asset's COST **and** its ACCUMULATED
    // DEPRECIATION, and gain or loss is whatever balances the entry. So the
    // figure the sale is measured against is BOOK VALUE, never cost.
    //
    // This used to read `proceeds.minus(asset.cost)` (AUD-07). That is only
    // correct while accumulated depreciation is zero — which it is today,
    // and which is precisely what made it dangerous instead of obviously
    // wrong: right numbers now, silently wrong ones on every disposal the
    // moment depreciation lands, with nothing failing. Deriving from book
    // value is correct in both worlds.
    //
    // `accumulated-depreciation.ts` is the single source of this number and
    // documents at length why it is zero today and what a future
    // depreciation engine must do to make it non-zero.
    const accumulatedDepreciation = await accumulatedDepreciationFor(
      asset.id,
      this.resolver,
      this.journalLines,
    );
    const bookValue = asset.cost.minus(accumulatedDepreciation);
    const gainLoss = proceeds.minus(bookValue);
    const disposedDate = input.entryDate ?? new Date();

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
    // out. Emitted only when there is something to clear — which today is
    // never, so this line is absent and the posted entry is byte-identical
    // to the one this code produced before (proved in
    // asset-register.service.test.ts). Resolving the role only on the
    // branch that needs it is the same discipline the GAIN/LOSS lines
    // below already follow, and is why a chart with no
    // accumulated-depreciation account keeps working.
    if (accumulatedDepreciation.greaterThan(0)) {
      const accumulatedDepreciationAccount = await this.resolver.resolve(
        'ACCUMULATED_DEPRECIATION',
      );
      lines.push({
        accountId: accumulatedDepreciationAccount.id,
        debit: accumulatedDepreciation,
      });
    }

    lines.push({ accountId: fixedAssetsAccount.id, credit: asset.cost });

    // Selling above or below BOOK VALUE lands in whichever of the two
    // disposal roles the sign calls for — resolved only on the branch
    // actually taken, so a chart that has never needed one of them still
    // works until it does.
    if (gainLoss.greaterThan(0)) {
      const gainAccount = await this.resolver.resolve('GAIN_ON_DISPOSAL');
      lines.push({ accountId: gainAccount.id, credit: gainLoss });
    } else if (gainLoss.lessThan(0)) {
      const lossAccount = await this.resolver.resolve('LOSS_ON_DISPOSAL');
      lines.push({ accountId: lossAccount.id, debit: gainLoss.abs() });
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

      return ctx.assetRepository.markDisposed(asset.id, {
        disposalJournalEntryId: entry.id,
        disposalProceeds: proceeds,
        disposedAt: disposedDate,
        disposedByFounderId: input.disposedByFounderId,
        status: input.targetStatus,
      });
    });

    this.publishDisposed(disposed, postedReferenceNumber);
    return disposed;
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

  private publishDisposed(asset: Asset, referenceNumber: string, moneyAccountId?: string): void {
    void moneyAccountId;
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
