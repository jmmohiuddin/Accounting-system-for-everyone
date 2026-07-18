import type { RefreshToken } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { RefreshTokenRepository } from './types.js';

export class PrismaRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: {
    id: string;
    founderId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshToken> {
    return this.db.refreshToken.create({ data });
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshToken | null> {
    return this.db.refreshToken.findUnique({ where: { tokenHash } });
  }

  async revoke(id: string, replacedByTokenId?: string): Promise<void> {
    await this.db.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date(), replacedByTokenId },
    });
  }

  async revokeAllForFounder(founderId: string): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { founderId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export const refreshTokenRepository = new PrismaRefreshTokenRepository();
