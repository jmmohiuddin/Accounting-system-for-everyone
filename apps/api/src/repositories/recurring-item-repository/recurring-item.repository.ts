import type { RecurringItem } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateRecurringItemData,
  RecurringItemListFilter,
  RecurringItemRepository,
  RecurringItemWithRenewals,
  UpdateRecurringItemData,
} from './types.js';

export class PrismaRecurringItemRepository implements RecurringItemRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateRecurringItemData): Promise<RecurringItem> {
    return this.db.recurringItem.create({ data });
  }

  async findMany(filter: RecurringItemListFilter = {}): Promise<RecurringItem[]> {
    return this.db.recurringItem.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.vendorId ? { vendorId: filter.vendorId } : {}),
      },
      orderBy: { nextRenewalDate: 'asc' },
    });
  }

  async findById(id: string): Promise<RecurringItemWithRenewals | null> {
    return this.db.recurringItem.findUnique({
      where: { id },
      include: { renewals: { orderBy: { renewalDate: 'desc' } } },
    });
  }

  async update(id: string, data: UpdateRecurringItemData): Promise<RecurringItem> {
    return this.db.recurringItem.update({ where: { id }, data });
  }

  async archive(id: string): Promise<void> {
    await this.db.recurringItem.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const recurringItemRepository = new PrismaRecurringItemRepository();
