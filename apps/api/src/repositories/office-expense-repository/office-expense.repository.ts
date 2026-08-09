import type { OfficeExpense } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateOfficeExpenseData,
  OfficeExpenseListFilter,
  OfficeExpenseRepository,
} from './types.js';

export class PrismaOfficeExpenseRepository implements OfficeExpenseRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateOfficeExpenseData): Promise<OfficeExpense> {
    return this.db.officeExpense.create({
      data: {
        id: data.id,
        date: data.date,
        category: data.category,
        description: data.description,
        amount: data.amount,
        moneyAccountId: data.moneyAccountId,
        responsiblePerson: data.responsiblePerson,
        note: data.note,
        journalEntryId: data.journalEntryId,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findMany(filter: OfficeExpenseListFilter = {}): Promise<OfficeExpense[]> {
    return this.db.officeExpense.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.moneyAccountId ? { moneyAccountId: filter.moneyAccountId } : {}),
      },
      orderBy: { date: 'desc' },
    });
  }

  async findById(id: string): Promise<OfficeExpense | null> {
    return this.db.officeExpense.findUnique({ where: { id } });
  }

  async archive(id: string): Promise<void> {
    await this.db.officeExpense.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const officeExpenseRepository = new PrismaOfficeExpenseRepository();
