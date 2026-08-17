import type { Policy, Prisma } from '@prisma/client';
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

  /**
   * `upsert` on the primary key, so saving a setting is one round trip and
   * cannot race a concurrent save into a duplicate-key error.
   *
   * `updatedAt` is deliberately not passed — the column is `@updatedAt`, so
   * Prisma stamps it on every write. Setting it by hand would let a caller
   * lie about when a value last changed, and the settings screen shows that
   * timestamp as the evidence of when the founder last touched the figure.
   */
  async upsert(key: string, value: Prisma.InputJsonValue): Promise<Policy> {
    return this.db.policy.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }
}

export const policyRepository = new PrismaPolicyRepository();
