import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { Founder } from '@prisma/client';
import { env } from '../../config/env.js';
import { generateId } from '../../lib/id.js';
import { generateMfaSecret, buildMfaOtpAuthUrl, verifyMfaToken } from '../../lib/mfa.js';
import { encryptMfaSecret, decryptMfaSecret } from '../../lib/mfa-encryption.js';
import { AuthenticationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { refreshTokenRepository } from '../../repositories/refresh-token-repository/refresh-token.repository.js';
import type { RefreshTokenRepository } from '../../repositories/refresh-token-repository/types.js';
import type {
  AuthService,
  IssuedRefreshToken,
  MfaEnrollmentStart,
  RotatedRefreshToken,
} from './types.js';

/** One uniform failure for every credential problem (unknown name, no
 * password set, wrong password) — the response must not reveal which. */
const CREDENTIALS_MESSAGE = 'Invalid founder name or password';
const REFRESH_MESSAGE = 'Invalid or expired refresh token';
/** One uniform failure for every TOTP problem (no enrollment pending, MFA
 * not enabled, wrong code) — same "don't reveal which part failed"
 * reasoning as CREDENTIALS_MESSAGE. */
const MFA_CODE_MESSAGE = 'Invalid authentication code';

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
    private readonly events: EventPublisher = eventBus,
  ) {}

  async verifyCredentials(name: string, password: string): Promise<Founder> {
    return this.checkPassword(await this.founders.findByName(name), password);
  }

  async verifyCredentialsById(founderId: string, password: string): Promise<Founder> {
    return this.checkPassword(await this.founders.findById(founderId), password);
  }

  private async checkPassword(founder: Founder | null, password: string): Promise<Founder> {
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

  async revokeRefreshToken(token: string): Promise<string | null> {
    const existing = await this.refreshTokens.findByTokenHash(hashRefreshToken(token));
    if (existing && !existing.revokedAt) {
      await this.refreshTokens.revoke(existing.id);
      return existing.founderId;
    }
    return null;
  }

  async lookupFounderIdByName(name: string): Promise<string | null> {
    const founder = await this.founders.findByName(name);
    return founder?.id ?? null;
  }

  async startMfaEnrollment(founderId: string): Promise<MfaEnrollmentStart> {
    const founder = await this.founders.findById(founderId);
    if (!founder) {
      throw new AuthenticationError(CREDENTIALS_MESSAGE);
    }
    const secret = generateMfaSecret();
    await this.founders.setPendingMfaSecret(founderId, encryptMfaSecret(secret));
    return { secret, otpauthUrl: buildMfaOtpAuthUrl(founder.name, secret) };
  }

  async confirmMfaEnrollment(founderId: string, code: string): Promise<void> {
    const founder = await this.founders.findById(founderId);
    if (!founder?.mfaSecretEncrypted) {
      throw new AuthenticationError(MFA_CODE_MESSAGE);
    }
    if (!verifyMfaToken(code, decryptMfaSecret(founder.mfaSecretEncrypted))) {
      throw new AuthenticationError(MFA_CODE_MESSAGE);
    }
    await this.founders.enableMfa(founderId);
    this.events.publish(createEvent('founder.updated', { founderId, change: 'mfa-enabled' }));
  }

  async verifyMfaLoginCode(founderId: string, code: string): Promise<Founder> {
    const founder = await this.founders.findById(founderId);
    if (!founder?.mfaEnabled || !founder.mfaSecretEncrypted) {
      throw new AuthenticationError(MFA_CODE_MESSAGE);
    }
    if (!verifyMfaToken(code, decryptMfaSecret(founder.mfaSecretEncrypted))) {
      throw new AuthenticationError(MFA_CODE_MESSAGE);
    }
    return founder;
  }

  async disableMfa(founderId: string, password: string, code: string): Promise<void> {
    // Re-authentication, not the ambient session: a valid access token
    // alone must never be sufficient to turn MFA off (founder decision
    // 2026-07-20). Password first (uniform-timing check), then TOTP.
    const founder = await this.verifyCredentialsById(founderId, password);
    if (!founder.mfaEnabled || !founder.mfaSecretEncrypted) {
      throw new AuthenticationError(MFA_CODE_MESSAGE);
    }
    if (!verifyMfaToken(code, decryptMfaSecret(founder.mfaSecretEncrypted))) {
      throw new AuthenticationError(MFA_CODE_MESSAGE);
    }
    await this.founders.disableMfa(founderId);
    this.events.publish(createEvent('founder.updated', { founderId, change: 'mfa-disabled' }));
  }
}

export const authService = new AuthServiceImpl();
