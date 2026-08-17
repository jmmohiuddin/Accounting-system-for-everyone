import type { Account, AccountRole, EquitySubtype } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  AccountListFilter,
  AccountRepository,
  CreateAccountData,
  UpdateAccountData,
} from './types.js';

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

  async findBySystemRole(role: AccountRole, founderId?: string): Promise<Account | null> {
    return this.db.account.findFirst({
      where: {
        systemRole: role,
        archivedAt: null,
        // `founderId: null` is NOT the same as omitting the key: a
        // business-wide role must match only the row with no owner, or a
        // per-owner account could satisfy a business-wide lookup.
        founderId: founderId ?? null,
      },
    });
  }

  async findAllWithSystemRole(): Promise<Account[]> {
    return this.db.account.findMany({
      where: { systemRole: { not: null }, archivedAt: null },
      orderBy: { code: 'asc' },
    });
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

  async create(data: CreateAccountData): Promise<Account> {
    return this.db.account.create({ data });
  }

  async update(id: string, data: UpdateAccountData): Promise<Account> {
    return this.db.account.update({ where: { id }, data });
  }

  async archive(id: string): Promise<Account> {
    return this.db.account.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async unarchive(id: string): Promise<Account> {
    return this.db.account.update({ where: { id }, data: { archivedAt: null } });
  }

  async findChildren(parentAccountId: string): Promise<Account[]> {
    return this.db.account.findMany({ where: { parentAccountId }, orderBy: { code: 'asc' } });
  }
}

export const accountRepository = new PrismaAccountRepository();
