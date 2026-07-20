import { NotFoundError } from '../../errors/AppError.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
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
    private readonly founders: FounderRepository = founderRepository,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async listFounders(): Promise<FounderSummary[]> {
    const founders = await this.founders.findAll();
    return founders.map(({ id, name, mfaEnabled }) => ({ id, name, mfaEnabled }));
  }

  async getFounderById(id: string): Promise<FounderSummary> {
    const founder = await this.founders.findById(id);
    if (!founder) {
      throw new NotFoundError(`Founder ${id} does not exist`);
    }
    return { id: founder.id, name: founder.name, mfaEnabled: founder.mfaEnabled };
  }

  async getFounderProfile(id: string): Promise<FounderProfile> {
    return this.balances.getFounderEquity(id);
  }
}

export const founderService = new FounderServiceImpl();
