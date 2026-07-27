import { Prisma, type Asset } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { assetRepository } from '../../repositories/asset-repository/asset.repository.js';
import type { AssetRepository } from '../../repositories/asset-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { assetUnitOfWork } from '../../repositories/asset-unit-of-work/asset-unit-of-work.js';
import type { AssetUnitOfWork } from '../../repositories/asset-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService, JournalLineInput } from '../journal-posting/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import type {
  AssetListFilter,
  AssetRegisterService,
  CreateAssetInput,
  DisposeAssetInput,
  UpdateAssetInput,
} from './types.js';

const FIXED_ASSETS_ACCOUNT_CODE = '1500';
const GAIN_ON_DISPOSAL_ACCOUNT_CODE = '7100';
const LOSS_ON_DISPOSAL_ACCOUNT_CODE = '6800';

export class AssetRegisterServiceImpl implements AssetRegisterService {
  constructor(
    private readonly assets: AssetRepository = assetRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly assetUow: AssetUnitOfWork = assetUnitOfWork,
    private readonly events: EventPublisher = eventBus,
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
      this.accounts,
      input.moneyAccountId,
    );
    const fixedAssetsAccount = await this.accounts.getByCodeOrThrow(FIXED_ASSETS_ACCOUNT_CODE);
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

    const fixedAssetsAccount = await this.accounts.getByCodeOrThrow(FIXED_ASSETS_ACCOUNT_CODE);
    const gainLoss = proceeds.minus(asset.cost);
    const disposedDate = input.entryDate ?? new Date();

    const lines: JournalLineInput[] = [];

    if (proceeds.greaterThan(0)) {
      const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
        this.moneyAccounts,
        this.accounts,
        input.moneyAccountId!,
      );
      lines.push({
        accountId: moneyGLAccount.id,
        debit: proceeds,
        moneyAccountId: moneyAccount.id,
      });
    }

    lines.push({ accountId: fixedAssetsAccount.id, credit: asset.cost });

    if (gainLoss.greaterThan(0)) {
      const gainAccount = await this.accounts.getByCodeOrThrow(GAIN_ON_DISPOSAL_ACCOUNT_CODE);
      lines.push({ accountId: gainAccount.id, credit: gainLoss });
    } else if (gainLoss.lessThan(0)) {
      const lossAccount = await this.accounts.getByCodeOrThrow(LOSS_ON_DISPOSAL_ACCOUNT_CODE);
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
