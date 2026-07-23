import type { StatementImport } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { StatementImportCreateData, StatementImportRepository } from './types.js';

export class PrismaStatementImportRepository implements StatementImportRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: StatementImportCreateData): Promise<StatementImport> {
    return this.db.statementImport.create({ data });
  }

  async findById(id: string): Promise<StatementImport | null> {
    return this.db.statementImport.findUnique({ where: { id } });
  }

  async findByContentHash(
    moneyAccountId: string,
    contentHash: string,
  ): Promise<StatementImport | null> {
    return this.db.statementImport.findUnique({
      where: { moneyAccountId_contentHash: { moneyAccountId, contentHash } },
    });
  }

  async findByMoneyAccount(moneyAccountId: string): Promise<StatementImport[]> {
    return this.db.statementImport.findMany({
      where: { moneyAccountId },
      orderBy: { periodStart: 'desc' },
    });
  }

  async markCompleted(id: string, completedAt: Date): Promise<StatementImport> {
    return this.db.statementImport.update({
      where: { id },
      data: { status: 'COMPLETED', completedAt },
    });
  }

  async reopen(id: string): Promise<StatementImport> {
    return this.db.statementImport.update({
      where: { id },
      data: { status: 'IN_PROGRESS', completedAt: null },
    });
  }
}

export const statementImportRepository = new PrismaStatementImportRepository();
