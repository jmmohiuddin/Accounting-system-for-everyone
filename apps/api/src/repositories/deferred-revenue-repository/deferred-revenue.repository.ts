import type { DeferredRevenueItem } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateDeferredRevenueItemData,
  DeferredRevenueItemListFilter,
  DeferredRevenueItemRepository,
} from './types.js';

export class PrismaDeferredRevenueItemRepository implements DeferredRevenueItemRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateDeferredRevenueItemData): Promise<DeferredRevenueItem> {
    return this.db.deferredRevenueItem.create({
      data: {
        id: data.id,
        description: data.description,
        totalAmount: data.totalAmount,
        coverageStart: data.coverageStart,
        coverageEnd: data.coverageEnd,
        periodCount: data.periodCount,
        deferredAccountId: data.deferredAccountId,
        revenueAccountId: data.revenueAccountId,
        clientId: data.clientId,
        sourceJournalEntryId: data.sourceJournalEntryId,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findById(id: string): Promise<DeferredRevenueItem | null> {
    return this.db.deferredRevenueItem.findUnique({ where: { id } });
  }

  /** Batched sibling of findById -- see PrismaPrepaidItemRepository's note. */
  async findManyByIds(ids: string[]): Promise<DeferredRevenueItem[]> {
    if (ids.length === 0) return [];
    return this.db.deferredRevenueItem.findMany({ where: { id: { in: ids } } });
  }

  async findMany(filter: DeferredRevenueItemListFilter = {}): Promise<DeferredRevenueItem[]> {
    return this.db.deferredRevenueItem.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.clientId ? { clientId: filter.clientId } : {}),
      },
      orderBy: { coverageStart: 'desc' },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.deferredRevenueItem.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const deferredRevenueItemRepository = new PrismaDeferredRevenueItemRepository();
