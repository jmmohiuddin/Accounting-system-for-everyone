import type { ClosePeriodRun } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CloseRunCreateData, CloseRunRepository, CloseRunUpdateData } from './types.js';

export class PrismaCloseRunRepository implements CloseRunRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CloseRunCreateData): Promise<ClosePeriodRun> {
    return this.db.closePeriodRun.create({ data });
  }

  async findById(id: string): Promise<ClosePeriodRun | null> {
    return this.db.closePeriodRun.findUnique({ where: { id } });
  }

  async findInProgressForPeriod(fiscalPeriodId: string): Promise<ClosePeriodRun | null> {
    return this.db.closePeriodRun.findFirst({
      where: { fiscalPeriodId, status: 'IN_PROGRESS' },
      orderBy: { startedAt: 'desc' },
    });
  }

  async findAllForPeriod(fiscalPeriodId: string): Promise<ClosePeriodRun[]> {
    return this.db.closePeriodRun.findMany({
      where: { fiscalPeriodId },
      orderBy: { startedAt: 'desc' },
    });
  }

  async update(id: string, data: CloseRunUpdateData): Promise<ClosePeriodRun> {
    // Same conditional-spread reason as FiscalPeriodRepository.updateStatus:
    // an omitted field must leave the stored value alone, which a plain
    // `{ completedAt: data.completedAt }` would instead overwrite with
    // undefined-becomes-unset semantics that differ per Prisma version.
    return this.db.closePeriodRun.update({
      where: { id },
      data: {
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.completedAt !== undefined ? { completedAt: data.completedAt } : {}),
        ...(data.verificationResult !== undefined
          ? { verificationResult: data.verificationResult }
          : {}),
      },
    });
  }
}

export const closeRunRepository = new PrismaCloseRunRepository();
