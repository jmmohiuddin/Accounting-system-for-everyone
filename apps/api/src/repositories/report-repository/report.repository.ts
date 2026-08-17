import type { Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { LedgerLine, LedgerLineFilter, ReportRepository, StatementLine } from './types.js';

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

  async findLedgerLines(filter: LedgerLineFilter): Promise<LedgerLine[]> {
    const entryDate: Prisma.DateTimeFilter = {};
    if (filter.from) entryDate.gte = filter.from;
    if (filter.to) entryDate.lte = filter.to;
    const dated = Boolean(filter.from || filter.to);

    return this.db.journalLine.findMany({
      where: {
        ...(filter.accountIds ? { accountId: { in: filter.accountIds } } : {}),
        ...(dated ? { journalEntry: { entryDate } } : {}),
      },
      include: {
        journalEntry: {
          include: {
            // The counter-account join. `select` on the account keeps this
            // to the three fields a ledger row prints — a ledger reads a
            // lot of rows, and pulling every account column for every
            // sibling line of every entry would be the same query several
            // times as wide for no reader's benefit.
            lines: { include: { account: { select: { id: true, code: true, name: true } } } },
          },
        },
      },
      orderBy: [
        { journalEntry: { entryDate: 'asc' } },
        { journalEntry: { serverCreatedAt: 'asc' } },
        { id: 'asc' },
      ],
    }) as Promise<LedgerLine[]>;
  }
}

export const reportRepository = new PrismaReportRepository();
