import type { MoneyDeposit } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateMoneyDepositData,
  MoneyDepositListFilter,
  MoneyDepositRepository,
} from './types.js';

export class PrismaMoneyDepositRepository implements MoneyDepositRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateMoneyDepositData): Promise<MoneyDeposit> {
    return this.db.moneyDeposit.create({
      data: {
        id: data.id,
        date: data.date,
        amount: data.amount,
        moneyAccountId: data.moneyAccountId,
        reason: data.reason,
        relatedFounderId: data.relatedFounderId,
        note: data.note,
        journalEntryId: data.journalEntryId,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async findMany(filter: MoneyDepositListFilter = {}): Promise<MoneyDeposit[]> {
    return this.db.moneyDeposit.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.moneyAccountId ? { moneyAccountId: filter.moneyAccountId } : {}),
      },
      orderBy: { date: 'desc' },
    });
  }

  async findById(id: string): Promise<MoneyDeposit | null> {
    return this.db.moneyDeposit.findUnique({ where: { id } });
  }

  async archive(id: string): Promise<void> {
    await this.db.moneyDeposit.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const moneyDepositRepository = new PrismaMoneyDepositRepository();
