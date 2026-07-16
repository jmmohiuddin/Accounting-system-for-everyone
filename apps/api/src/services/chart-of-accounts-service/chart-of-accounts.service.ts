import type { AccountType, PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { NotFoundError } from '../../errors/AppError.js';
import type { AccountSummary, ChartOfAccountsService } from './types.js';

export class ChartOfAccountsServiceImpl implements ChartOfAccountsService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async list(filter?: { type?: AccountType }): Promise<AccountSummary[]> {
    return this.db.account.findMany({
      where: filter?.type ? { type: filter.type } : undefined,
      orderBy: { code: 'asc' },
    });
  }

  async getByCode(code: string): Promise<AccountSummary> {
    const account = await this.db.account.findUnique({ where: { code } });
    if (!account) {
      throw new NotFoundError(`Account ${code} does not exist in the Chart of Accounts`);
    }
    return account;
  }

  async isPostable(code: string): Promise<boolean> {
    const account = await this.db.account.findUnique({ where: { code } });
    return account !== null && account.archivedAt === null;
  }
}

export const chartOfAccountsService = new ChartOfAccountsServiceImpl();
