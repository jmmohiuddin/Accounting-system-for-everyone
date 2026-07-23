import type { StatementLine } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { StatementLineCreateData, StatementLineRepository } from './types.js';

export class PrismaStatementLineRepository implements StatementLineRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async createMany(lines: StatementLineCreateData[]): Promise<number> {
    const result = await this.db.statementLine.createMany({ data: lines });
    return result.count;
  }

  async findByImport(statementImportId: string): Promise<StatementLine[]> {
    return this.db.statementLine.findMany({
      where: { statementImportId },
      orderBy: { date: 'asc' },
    });
  }

  async findById(id: string): Promise<StatementLine | null> {
    return this.db.statementLine.findUnique({ where: { id } });
  }
}

export const statementLineRepository = new PrismaStatementLineRepository();
