import { Prisma, type JournalLine } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { DebitCreditTotals, JournalLineCreateData, JournalLineRepository } from './types.js';

export class PrismaJournalLineRepository implements JournalLineRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: JournalLineCreateData): Promise<JournalLine> {
    return this.db.journalLine.create({ data });
  }

  async aggregateDebitCredit(where: Prisma.JournalLineWhereInput): Promise<DebitCreditTotals> {
    const result = await this.db.journalLine.aggregate({
      where,
      _sum: { debit: true, credit: true },
    });
    return {
      debit: result._sum.debit ?? new Prisma.Decimal(0),
      credit: result._sum.credit ?? new Prisma.Decimal(0),
    };
  }
}

export const journalLineRepository = new PrismaJournalLineRepository();
