import type { Prisma, ReconciliationMatch } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  ReconciliationMatchCreateData,
  ReconciliationMatchFilters,
  ReconciliationMatchRepository,
  ReconciliationMatchUpdateData,
} from './types.js';

export class PrismaReconciliationMatchRepository implements ReconciliationMatchRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: ReconciliationMatchCreateData): Promise<ReconciliationMatch> {
    return this.db.reconciliationMatch.create({ data });
  }

  async createMany(rows: ReconciliationMatchCreateData[]): Promise<number> {
    const result = await this.db.reconciliationMatch.createMany({ data: rows });
    return result.count;
  }

  async update(id: string, data: ReconciliationMatchUpdateData): Promise<ReconciliationMatch> {
    return this.db.reconciliationMatch.update({ where: { id }, data });
  }

  async findById(id: string): Promise<ReconciliationMatch | null> {
    return this.db.reconciliationMatch.findUnique({ where: { id } });
  }

  async findByStatementLine(statementLineId: string): Promise<ReconciliationMatch[]> {
    return this.db.reconciliationMatch.findMany({ where: { statementLineId } });
  }

  async findByJournalLine(journalLineId: string): Promise<ReconciliationMatch[]> {
    return this.db.reconciliationMatch.findMany({ where: { journalLineId } });
  }

  async findByStatementImport(
    statementImportId: string,
    filters: ReconciliationMatchFilters = {},
  ): Promise<ReconciliationMatch[]> {
    return this.db.reconciliationMatch.findMany({
      where: {
        ...buildFilterWhere(filters),
        OR: [
          { statementLine: { statementImportId } },
          // OUTSTANDING rows (journalLineId set, statementLineId null)
          // don't belong to any statement import directly — matched via
          // moneyAccountId + no statement line, filtered in by the
          // service layer's own query instead when relevant. Excluded
          // here intentionally: this method's contract is "everything
          // this specific import touched."
        ],
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findByMoneyAccount(
    moneyAccountId: string,
    filters: ReconciliationMatchFilters = {},
  ): Promise<ReconciliationMatch[]> {
    return this.db.reconciliationMatch.findMany({
      where: { moneyAccountId, ...buildFilterWhere(filters) },
      orderBy: { createdAt: 'asc' },
    });
  }
}

function buildFilterWhere(
  filters: ReconciliationMatchFilters,
): Prisma.ReconciliationMatchWhereInput {
  const where: Prisma.ReconciliationMatchWhereInput = {};
  if (filters.matchType) where.matchType = filters.matchType;
  if (filters.resolution) where.resolution = filters.resolution;
  return where;
}

export const reconciliationMatchRepository = new PrismaReconciliationMatchRepository();
