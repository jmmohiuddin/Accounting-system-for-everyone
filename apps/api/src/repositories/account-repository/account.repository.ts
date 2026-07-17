import type { Account, EquitySubtype } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { AccountListFilter, AccountRepository } from './types.js';

export class PrismaAccountRepository implements AccountRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findMany(filter: AccountListFilter = {}): Promise<Account[]> {
    return this.db.account.findMany({
      where: {
        ...(filter.type ? { type: filter.type } : {}),
        ...(filter.includeArchived ? {} : { archivedAt: null }),
      },
      orderBy: { code: 'asc' },
    });
  }

  async findByCode(code: string): Promise<Account | null> {
    return this.db.account.findUnique({ where: { code } });
  }

  async findById(id: string): Promise<Account | null> {
    return this.db.account.findUnique({ where: { id } });
  }

  async findFirstByFounderAndSubtype(
    founderId: string,
    equitySubtype: EquitySubtype,
  ): Promise<Account | null> {
    return this.db.account.findFirst({ where: { founderId, equitySubtype } });
  }

  async getByCodeOrThrow(code: string): Promise<Account> {
    return this.db.account.findUniqueOrThrow({ where: { code } });
  }

  async getByIdOrThrow(id: string): Promise<Account> {
    return this.db.account.findUniqueOrThrow({ where: { id } });
  }

  async getFirstByFounderAndSubtypeOrThrow(
    founderId: string,
    equitySubtype: EquitySubtype,
  ): Promise<Account> {
    return this.db.account.findFirstOrThrow({ where: { founderId, equitySubtype } });
  }
}

export const accountRepository = new PrismaAccountRepository();
