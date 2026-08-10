import type { Budget } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  BudgetListFilter,
  BudgetRepository,
  CreateBudgetData,
  UpdateBudgetData,
} from './types.js';

export class PrismaBudgetRepository implements BudgetRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateBudgetData): Promise<Budget> {
    return this.db.budget.create({
      data: {
        id: data.id,
        categoryAccountId: data.categoryAccountId,
        month: data.month,
        amount: data.amount,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findMany(filter: BudgetListFilter = {}): Promise<Budget[]> {
    return this.db.budget.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.month ? { month: filter.month } : {}),
        ...(filter.categoryAccountId ? { categoryAccountId: filter.categoryAccountId } : {}),
      },
      orderBy: [{ month: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async findById(id: string): Promise<Budget | null> {
    return this.db.budget.findUnique({ where: { id } });
  }

  async update(id: string, data: UpdateBudgetData): Promise<Budget> {
    return this.db.budget.update({ where: { id }, data: { amount: data.amount } });
  }

  async archive(id: string): Promise<void> {
    await this.db.budget.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const budgetRepository = new PrismaBudgetRepository();
