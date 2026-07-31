import type { RecurringItemRenewal } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateRecurringItemRenewalData, RecurringItemRenewalRepository } from './types.js';

export class PrismaRecurringItemRenewalRepository implements RecurringItemRenewalRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateRecurringItemRenewalData): Promise<RecurringItemRenewal> {
    return this.db.recurringItemRenewal.create({ data });
  }

  async findByRecurringItem(recurringItemId: string): Promise<RecurringItemRenewal[]> {
    return this.db.recurringItemRenewal.findMany({
      where: { recurringItemId },
      orderBy: { renewalDate: 'desc' },
    });
  }
}

export const recurringItemRenewalRepository = new PrismaRecurringItemRenewalRepository();
