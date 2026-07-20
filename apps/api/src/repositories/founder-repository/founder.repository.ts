import type { Founder } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { FounderRepository } from './types.js';

export class PrismaFounderRepository implements FounderRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findAll(): Promise<Founder[]> {
    return this.db.founder.findMany({ orderBy: { name: 'asc' } });
  }

  async findById(id: string): Promise<Founder | null> {
    return this.db.founder.findUnique({ where: { id } });
  }

  async findByName(name: string): Promise<Founder | null> {
    return this.db.founder.findUnique({ where: { name } });
  }

  async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.founder.update({ where: { id }, data: { passwordHash } });
  }

  async setPendingMfaSecret(id: string, encryptedSecret: string): Promise<void> {
    await this.db.founder.update({
      where: { id },
      data: { mfaSecretEncrypted: encryptedSecret },
    });
  }

  async enableMfa(id: string): Promise<void> {
    await this.db.founder.update({ where: { id }, data: { mfaEnabled: true } });
  }

  async disableMfa(id: string): Promise<void> {
    await this.db.founder.update({
      where: { id },
      data: { mfaEnabled: false, mfaSecretEncrypted: null },
    });
  }
}

export const founderRepository = new PrismaFounderRepository();
