import type { Policy } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { PolicyRepository } from './types.js';

export class PrismaPolicyRepository implements PolicyRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findAll(): Promise<Policy[]> {
    return this.db.policy.findMany({ orderBy: { key: 'asc' } });
  }

  async findByKey(key: string): Promise<Policy | null> {
    return this.db.policy.findUnique({ where: { key } });
  }
}

export const policyRepository = new PrismaPolicyRepository();
