import type { MoneyAccount } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateMoneyAccountData,
  MoneyAccountListFilter,
  MoneyAccountRepository,
} from './types.js';

export class PrismaMoneyAccountRepository implements MoneyAccountRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateMoneyAccountData): Promise<MoneyAccount> {
    return this.db.moneyAccount.create({ data });
  }

  async findMany(filter: MoneyAccountListFilter = {}): Promise<MoneyAccount[]> {
    return this.db.moneyAccount.findMany({
      where: filter.includeArchived ? {} : { archivedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string): Promise<MoneyAccount | null> {
    return this.db.moneyAccount.findUnique({ where: { id } });
  }

  async archive(id: string): Promise<void> {
    await this.db.moneyAccount.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async rename(id: string, name: string): Promise<MoneyAccount> {
    return this.db.moneyAccount.update({ where: { id }, data: { name } });
  }
}

export const moneyAccountRepository = new PrismaMoneyAccountRepository();
