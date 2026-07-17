import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { ReportRepository, StatementLine } from './types.js';

export class PrismaReportRepository implements ReportRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findStatementLinesForAccount(accountId: string): Promise<StatementLine[]> {
    return this.db.journalLine.findMany({
      where: { accountId },
      include: { journalEntry: true },
      orderBy: [
        { journalEntry: { entryDate: 'asc' } },
        { journalEntry: { serverCreatedAt: 'asc' } },
      ],
    });
  }
}

export const reportRepository = new PrismaReportRepository();
