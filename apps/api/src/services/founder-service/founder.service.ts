import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { NotFoundError } from '../../errors/AppError.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type { FounderProfile, FounderService, FounderSummary } from './types.js';

/**
 * Read-only founder queries. Never computes a balance itself — every
 * equity figure comes from Balance Engine (Development Specification:
 * "never duplicate balance calculation").
 */
export class FounderServiceImpl implements FounderService {
  constructor(
    private readonly db: PrismaClient = defaultPrisma,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async listFounders(): Promise<FounderSummary[]> {
    return this.db.founder.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } });
  }

  async getFounderById(id: string): Promise<FounderSummary> {
    const founder = await this.db.founder.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!founder) {
      throw new NotFoundError(`Founder ${id} does not exist`);
    }
    return founder;
  }

  async getFounderProfile(id: string): Promise<FounderProfile> {
    return this.balances.getFounderEquity(id);
  }
}

export const founderService = new FounderServiceImpl();
