import type { Asset } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  AssetListFilter,
  AssetRepository,
  CreateAssetData,
  DisposeAssetData,
  ReviseDepreciationTermsData,
  UpdateAssetData,
} from './types.js';

/** How many digits an asset number carries after its prefix: FA-0001.
 * Four covers ten thousand assets; a business that passes that gets
 * FA-10000, which sorts and reads perfectly well and is a great deal
 * better than refusing to create the asset. */
const ASSET_NUMBER_DIGITS = 4;

export class PrismaAssetRepository implements AssetRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateAssetData): Promise<Asset> {
    return this.db.asset.create({
      data: {
        id: data.id,
        assetNumber: data.assetNumber,
        name: data.name,
        description: data.description,
        assetClass: data.assetClass,
        categoryId: data.categoryId,
        purchaseDate: data.purchaseDate,
        inServiceDate: data.inServiceDate,
        cost: data.cost,
        salvageValue: data.salvageValue,
        usefulLifeMonths: data.usefulLifeMonths,
        legalLifeMonths: data.legalLifeMonths,
        depreciationMethod: data.depreciationMethod,
        totalExpectedUnits: data.totalExpectedUnits,
        assetAccountId: data.assetAccountId,
        accumulatedAccountId: data.accumulatedAccountId,
        expenseAccountId: data.expenseAccountId,
        notes: data.notes,
        acquisitionJournalEntryId: data.acquisitionJournalEntryId,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findMany(filter: AssetListFilter = {}): Promise<Asset[]> {
    let entityIdsForTag: string[] | undefined;
    if (filter.tagId) {
      const attachments = await this.db.entityTag.findMany({
        where: { entityType: 'asset', tagId: filter.tagId },
        select: { entityId: true },
      });
      entityIdsForTag = attachments.map((a) => a.entityId);
    }

    return this.db.asset.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
        ...(filter.assetClass ? { assetClass: filter.assetClass } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(entityIdsForTag ? { id: { in: entityIdsForTag } } : {}),
      },
      orderBy: { purchaseDate: 'desc' },
    });
  }

  async findById(id: string): Promise<Asset | null> {
    return this.db.asset.findUnique({ where: { id } });
  }

  async update(id: string, data: UpdateAssetData): Promise<Asset> {
    return this.db.asset.update({ where: { id }, data });
  }

  async reviseDepreciationTerms(id: string, data: ReviseDepreciationTermsData): Promise<Asset> {
    return this.db.asset.update({
      where: { id },
      data: {
        salvageValue: data.salvageValue,
        usefulLifeMonths: data.usefulLifeMonths,
        // `?? null` rather than leaving them out: this write is the
        // COMPLETE set of terms, so an intangible that has lost its legal
        // life must actually lose it. Omitting the key would leave the old
        // value in place and the schedule would be generated from terms the
        // row does not hold.
        legalLifeMonths: data.legalLifeMonths ?? null,
        depreciationMethod: data.depreciationMethod,
        totalExpectedUnits: data.totalExpectedUnits ?? null,
      },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.asset.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async markDisposed(id: string, data: DisposeAssetData): Promise<Asset> {
    return this.db.asset.update({
      where: { id },
      data: {
        disposalJournalEntryId: data.disposalJournalEntryId,
        disposalProceeds: data.disposalProceeds,
        disposalDate: data.disposalDate,
        disposedAt: data.disposedAt,
        disposedByFounderId: data.disposedByFounderId,
        // No longer a caller-supplied target status. The old enum let the
        // caller pick between SOLD and DISPOSED; the new one has a single
        // terminal value, and whether the disposal was a sale is already
        // stated by `disposalProceeds` — a fact, rather than a second label
        // that could contradict it.
        status: 'DISPOSED',
      },
    });
  }

  async markFullyDepreciated(id: string): Promise<boolean> {
    const result = await this.db.asset.updateMany({
      where: { id, status: 'ACTIVE' },
      data: { status: 'FULLY_DEPRECIATED' },
    });
    return result.count === 1;
  }

  async nextAssetNumber(prefix: string): Promise<string> {
    // Ordering by the STRING is equivalent to ordering by the number only
    // while every number is zero-padded to the same width — which stops
    // being true at FA-10000, where a string sort puts FA-9999 last. So the
    // maximum is taken from the PARSED suffix rather than trusted from the
    // sort: read the newest few by string, then take the numeric maximum of
    // what came back. Reading ten instead of one costs nothing and removes
    // the only case where the padding assumption bites.
    const recent = await this.db.asset.findMany({
      where: { assetNumber: { startsWith: `${prefix}-` } },
      orderBy: { assetNumber: 'desc' },
      take: 10,
      select: { assetNumber: true },
    });

    let highest = 0;
    for (const row of recent) {
      const parsed = Number.parseInt(row.assetNumber.slice(prefix.length + 1), 10);
      if (Number.isFinite(parsed) && parsed > highest) highest = parsed;
    }

    return `${prefix}-${String(highest + 1).padStart(ASSET_NUMBER_DIGITS, '0')}`;
  }
}

export const assetRepository = new PrismaAssetRepository();
