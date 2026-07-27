import type { Asset } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  AssetListFilter,
  AssetRepository,
  CreateAssetData,
  DisposeAssetData,
  UpdateAssetData,
} from './types.js';

export class PrismaAssetRepository implements AssetRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateAssetData): Promise<Asset> {
    return this.db.asset.create({
      data: {
        id: data.id,
        name: data.name,
        category: data.category,
        purchaseDate: data.purchaseDate,
        cost: data.cost,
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
        ...(filter.category ? { category: filter.category } : {}),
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

  async archive(id: string): Promise<void> {
    await this.db.asset.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async markDisposed(id: string, data: DisposeAssetData): Promise<Asset> {
    return this.db.asset.update({
      where: { id },
      data: {
        disposalJournalEntryId: data.disposalJournalEntryId,
        disposalProceeds: data.disposalProceeds,
        disposedAt: data.disposedAt,
        disposedByFounderId: data.disposedByFounderId,
        status: data.status,
      },
    });
  }
}

export const assetRepository = new PrismaAssetRepository();
