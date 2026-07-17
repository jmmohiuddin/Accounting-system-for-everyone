import type { FiscalPeriod } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { FiscalPeriodRepository } from './types.js';

export class PrismaFiscalPeriodRepository implements FiscalPeriodRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findAll(): Promise<FiscalPeriod[]> {
    return this.db.fiscalPeriod.findMany({ orderBy: { periodStart: 'asc' } });
  }

  async findById(id: string): Promise<FiscalPeriod | null> {
    return this.db.fiscalPeriod.findUnique({ where: { id } });
  }

  async findContaining(date: Date = new Date()): Promise<FiscalPeriod | null> {
    return this.db.fiscalPeriod.findFirst({
      where: { periodStart: { lte: date }, periodEnd: { gte: date } },
    });
  }
}

export const fiscalPeriodRepository = new PrismaFiscalPeriodRepository();
