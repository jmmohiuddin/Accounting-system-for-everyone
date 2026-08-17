import type { PrepaidItem } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreatePrepaidItemData,
  PrepaidItemListFilter,
  PrepaidItemRepository,
} from './types.js';

export class PrismaPrepaidItemRepository implements PrepaidItemRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreatePrepaidItemData): Promise<PrepaidItem> {
    return this.db.prepaidItem.create({
      data: {
        id: data.id,
        description: data.description,
        totalAmount: data.totalAmount,
        coverageStart: data.coverageStart,
        coverageEnd: data.coverageEnd,
        periodCount: data.periodCount,
        prepaidAccountId: data.prepaidAccountId,
        expenseAccountId: data.expenseAccountId,
        sourceJournalEntryId: data.sourceJournalEntryId,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findById(id: string): Promise<PrepaidItem | null> {
    return this.db.prepaidItem.findUnique({ where: { id } });
  }

  /** Batched sibling of findById, for `proposeAdjustments`: a proposal list
   * joins every due schedule row back to its item, and doing that one query
   * per row would be N round-trips for a page the caller reads whole. */
  async findManyByIds(ids: string[]): Promise<PrepaidItem[]> {
    if (ids.length === 0) return [];
    return this.db.prepaidItem.findMany({ where: { id: { in: ids } } });
  }

  async findMany(filter: PrepaidItemListFilter = {}): Promise<PrepaidItem[]> {
    return this.db.prepaidItem.findMany({
      where: filter.includeArchived ? {} : { archivedAt: null },
      orderBy: { coverageStart: 'desc' },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.prepaidItem.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const prepaidItemRepository = new PrismaPrepaidItemRepository();
