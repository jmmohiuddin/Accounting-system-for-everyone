import type { ReconciliationReport } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { ReconciliationReportCreateData, ReconciliationReportRepository } from './types.js';

export class PrismaReconciliationReportRepository implements ReconciliationReportRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: ReconciliationReportCreateData): Promise<ReconciliationReport> {
    return this.db.reconciliationReport.create({ data });
  }

  async findLatestByImport(statementImportId: string): Promise<ReconciliationReport | null> {
    return this.db.reconciliationReport.findFirst({
      where: { statementImportId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string): Promise<ReconciliationReport | null> {
    return this.db.reconciliationReport.findUnique({ where: { id } });
  }
}

export const reconciliationReportRepository = new PrismaReconciliationReportRepository();
