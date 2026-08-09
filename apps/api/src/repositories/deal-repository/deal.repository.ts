import type { Deal } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateDealData, DealListFilter, DealRepository, UpdateDealData } from './types.js';

export class PrismaDealRepository implements DealRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateDealData): Promise<Deal> {
    return this.db.deal.create({
      data: {
        id: data.id,
        clientId: data.clientId,
        title: data.title,
        description: data.description,
        totalValue: data.totalValue,
        startDate: data.startDate,
        expectedDeliveryDate: data.expectedDeliveryDate,
        paymentTerms: data.paymentTerms,
        deliverables: data.deliverables,
        includedFeatures: data.includedFeatures,
        notes: data.notes,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findMany(filter: DealListFilter = {}): Promise<Deal[]> {
    return this.db.deal.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.clientId ? { clientId: filter.clientId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string): Promise<Deal | null> {
    return this.db.deal.findUnique({ where: { id } });
  }

  async update(id: string, data: UpdateDealData): Promise<Deal> {
    return this.db.deal.update({ where: { id }, data });
  }

  async markCompleted(id: string): Promise<Deal> {
    return this.db.deal.update({
      where: { id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
  }

  async archive(id: string): Promise<void> {
    await this.db.deal.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const dealRepository = new PrismaDealRepository();
