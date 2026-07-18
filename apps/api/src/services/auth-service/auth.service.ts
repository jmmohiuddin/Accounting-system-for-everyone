import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { Founder } from '@prisma/client';
import { env } from '../../config/env.js';
import { generateId } from '../../lib/id.js';
import { AuthenticationError } from '../../errors/AppError.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { refreshTokenRepository } from '../../repositories/refresh-token-repository/refresh-token.repository.js';
import type { RefreshTokenRepository } from '../../repositories/refresh-token-repository/types.js';
import type { AuthService, IssuedRefreshToken, RotatedRefreshToken } from './types.js';

/** One uniform failure for every credential problem (unknown name, no
 * password set, wrong password) — the response must not reveal which. */
const CREDENTIALS_MESSAGE = 'Invalid founder name or password';
const REFRESH_MESSAGE = 'Invalid or expired refresh token';

/** Verified against whenever the founder lookup fails, so a rejected login
 * costs one Argon2 verification regardless of WHY it was rejected —
 * response timing must not reveal whether a founder name exists. Generated
 * per-process; the password it hashes is random and never accepted. */
const dummyHashPromise = argon2.hash(randomBytes(32).toString('hex'));

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Parses the env TTL shorthand ("15m", "12h", "30d") into milliseconds.
 * Fails loudly on an unrecognized shape — a silently-wrong session
 * lifetime is worse than a startup crash. */
export function ttlToMs(ttl: string): number {
  const match = /^(\d+)([smhd])$/.exec(ttl.trim());
  if (!match) {
    throw new Error(`Unrecognized TTL format: "${ttl}" (expected e.g. "15m", "12h", "30d")`);
  }
  const value = Number(match[1]);
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[
    match[2] as 's' | 'm' | 'h' | 'd'
  ];
  return value * unit;
}

export class AuthServiceImpl implements AuthService {
  constructor(
    private readonly founders: FounderRepository = founderRepository,
    private readonly refreshTokens: RefreshTokenRepository = refreshTokenRepository,
    private readonly refreshTtlMs: number = ttlToMs(env.JWT_REFRESH_TTL),
  ) {}

  async verifyCredentials(name: string, password: string): Promise<Founder> {
    const founder = await this.founders.findByName(name);

    if (!founder || !founder.passwordHash) {
      // Equalize timing with the real-verification path before rejecting.
      await argon2.verify(await dummyHashPromise, password).catch(() => false);
      throw new AuthenticationError(CREDENTIALS_MESSAGE);
    }

    const valid = await argon2.verify(founder.passwordHash, password).catch(() => false);
    if (!valid) {
      throw new AuthenticationError(CREDENTIALS_MESSAGE);
    }
    return founder;
  }

  async issueRefreshToken(founderId: string): Promise<IssuedRefreshToken> {
    const { token, expiresAt } = await this.issueWithId(founderId);
    return { token, expiresAt };
  }

  private async issueWithId(founderId: string): Promise<IssuedRefreshToken & { id: string }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.refreshTtlMs);
    const id = generateId();
    await this.refreshTokens.create({
      id,
      founderId,
      tokenHash: hashRefreshToken(token),
      expiresAt,
    });
    return { id, token, expiresAt };
  }

  async rotateRefreshToken(token: string): Promise<RotatedRefreshToken> {
    const existing = await this.refreshTokens.findByTokenHash(hashRefreshToken(token));
    if (!existing) {
      throw new AuthenticationError(REFRESH_MESSAGE);
    }

    if (existing.revokedAt) {
      // A once-valid token presented again after rotation/logout is replay —
      // either a stale client or a stolen token. The safe response is the
      // same either way: this founder re-authenticates everywhere.
      await this.refreshTokens.revokeAllForFounder(existing.founderId);
      throw new AuthenticationError(REFRESH_MESSAGE);
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new AuthenticationError(REFRESH_MESSAGE);
    }

    const replacement = await this.issueWithId(existing.founderId);
    // Link old -> new for session-lineage auditability.
    await this.refreshTokens.revoke(existing.id, replacement.id);

    return {
      token: replacement.token,
      expiresAt: replacement.expiresAt,
      founderId: existing.founderId,
    };
  }

  async revokeRefreshToken(token: string): Promise<void> {
    const existing = await this.refreshTokens.findByTokenHash(hashRefreshToken(token));
    if (existing && !existing.revokedAt) {
      await this.refreshTokens.revoke(existing.id);
    }
  }
}

export const authService = new AuthServiceImpl();
