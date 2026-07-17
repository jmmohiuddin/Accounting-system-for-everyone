import type { ReferenceNumberCounter } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { ReferenceNumberRepository } from './types.js';

export class PrismaReferenceNumberRepository implements ReferenceNumberRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findCounterForYear(year: number): Promise<ReferenceNumberCounter | null> {
    return this.db.referenceNumberCounter.findUnique({ where: { year } });
  }
}

export const referenceNumberRepository = new PrismaReferenceNumberRepository();
