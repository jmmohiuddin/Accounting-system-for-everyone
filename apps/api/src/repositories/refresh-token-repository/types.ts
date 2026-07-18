import type { RefreshToken } from '@prisma/client';

/**
 * Persistence for refresh-token sessions. Stores/retrieves rows only —
 * every auth rule (what counts as expired, what a revoked-token replay
 * means, when to revoke everything) lives in the Auth Service. Note the
 * repository only ever sees token HASHES; the opaque token itself never
 * reaches this layer.
 */
export interface RefreshTokenRepository {
  create(data: {
    id: string;
    founderId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshToken>;
  findByTokenHash(tokenHash: string): Promise<RefreshToken | null>;
  /** Marks one token revoked, optionally linking the token that replaced it
   * (rotation). Idempotence is the caller's concern. */
  revoke(id: string, replacedByTokenId?: string): Promise<void>;
  /** Revokes every active token a founder has — logout-everywhere, and the
   * Auth Service's replay response. */
  revokeAllForFounder(founderId: string): Promise<void>;
}
