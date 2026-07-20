import { beforeEach, describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import { authenticator } from 'otplib';
import type { Founder, RefreshToken } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { AuthenticationError } from '../../../src/errors/AppError.js';
import { AuthServiceImpl } from '../../../src/services/auth-service/auth.service.js';
import type { FounderRepository } from '../../../src/repositories/founder-repository/types.js';
import type { RefreshTokenRepository } from '../../../src/repositories/refresh-token-repository/types.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';

/**
 * MFA behavior of AuthServiceImpl, entirely against in-memory fakes — same
 * dependency-injection pattern as test/repositories/dependency-injection.test.ts,
 * no live database needed. Real otplib/argon2 are used (not mocked): a test
 * that only asserted "verifyMfaToken was called" could pass against a
 * broken TOTP window or a swapped secret and never notice.
 */

class InMemoryFounderRepository implements FounderRepository {
  constructor(private readonly founders: Founder[]) {}
  async findAll(): Promise<Founder[]> {
    return [...this.founders];
  }
  async findById(id: string): Promise<Founder | null> {
    return this.founders.find((f) => f.id === id) ?? null;
  }
  async findByName(name: string): Promise<Founder | null> {
    return this.founders.find((f) => f.name === name) ?? null;
  }
  async setPasswordHash(id: string, passwordHash: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) founder.passwordHash = passwordHash;
  }
  async setPendingMfaSecret(id: string, encryptedSecret: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) founder.mfaSecretEncrypted = encryptedSecret;
  }
  async enableMfa(id: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) founder.mfaEnabled = true;
  }
  async disableMfa(id: string): Promise<void> {
    const founder = this.founders.find((f) => f.id === id);
    if (founder) {
      founder.mfaEnabled = false;
      founder.mfaSecretEncrypted = null;
    }
  }
}

class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  private tokens: RefreshToken[] = [];
  async create(data: {
    id: string;
    founderId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<RefreshToken> {
    const token: RefreshToken = {
      ...data,
      createdAt: new Date(),
      revokedAt: null,
      replacedByTokenId: null,
    };
    this.tokens.push(token);
    return token;
  }
  async findByTokenHash(tokenHash: string): Promise<RefreshToken | null> {
    return this.tokens.find((t) => t.tokenHash === tokenHash) ?? null;
  }
  async revoke(id: string, replacedByTokenId?: string): Promise<void> {
    const token = this.tokens.find((t) => t.id === id);
    if (token) {
      token.revokedAt = new Date();
      token.replacedByTokenId = replacedByTokenId ?? null;
    }
  }
  async revokeAllForFounder(founderId: string): Promise<void> {
    for (const t of this.tokens) {
      if (t.founderId === founderId) t.revokedAt = new Date();
    }
  }
}

class RecordingEventPublisher implements EventPublisher {
  events: NfosEvent[] = [];
  publish(event: NfosEvent): void {
    this.events.push(event);
  }
}

function fakeFounder(overrides: Partial<Founder> = {}): Founder {
  return {
    id: generateId(),
    name: 'Test Founder',
    passwordHash: null,
    mfaSecretEncrypted: null,
    mfaEnabled: false,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

describe('AuthServiceImpl — MFA', () => {
  let founders: InMemoryFounderRepository;
  let service: AuthServiceImpl;
  let events: RecordingEventPublisher;
  let founder: Founder;

  beforeEach(async () => {
    founder = fakeFounder({ passwordHash: await argon2.hash('correct-horse-battery-staple') });
    founders = new InMemoryFounderRepository([founder]);
    events = new RecordingEventPublisher();
    service = new AuthServiceImpl(
      founders,
      new InMemoryRefreshTokenRepository(),
      2_592_000_000,
      events,
    );
  });

  describe('startMfaEnrollment', () => {
    it('generates a secret, stores it encrypted as pending, and does not enable MFA', async () => {
      const result = await service.startMfaEnrollment(founder.id);
      expect(result.secret).toMatch(/^[A-Z2-7]+$/); // base32
      expect(result.otpauthUrl).toContain('otpauth://totp/');
      expect(result.otpauthUrl).toContain(encodeURIComponent(founder.name));

      const stored = await founders.findById(founder.id);
      expect(stored?.mfaSecretEncrypted).toBeTruthy();
      expect(stored?.mfaSecretEncrypted).not.toContain(result.secret);
      expect(stored?.mfaEnabled).toBe(false);
    });

    it('restarting enrollment replaces the pending secret', async () => {
      const first = await service.startMfaEnrollment(founder.id);
      const second = await service.startMfaEnrollment(founder.id);
      expect(second.secret).not.toBe(first.secret);
    });
  });

  describe('confirmMfaEnrollment', () => {
    it('rejects when no enrollment is pending', async () => {
      await expect(service.confirmMfaEnrollment(founder.id, '123456')).rejects.toThrow(
        AuthenticationError,
      );
    });

    it('rejects a wrong code and leaves MFA disabled', async () => {
      await service.startMfaEnrollment(founder.id);
      await expect(service.confirmMfaEnrollment(founder.id, '000000')).rejects.toThrow(
        AuthenticationError,
      );
      expect((await founders.findById(founder.id))?.mfaEnabled).toBe(false);
    });

    it('enables MFA on a correct code and publishes founder.updated', async () => {
      const { secret } = await service.startMfaEnrollment(founder.id);
      const code = authenticator.generate(secret);

      await service.confirmMfaEnrollment(founder.id, code);

      expect((await founders.findById(founder.id))?.mfaEnabled).toBe(true);
      expect(events.events).toContainEqual(
        expect.objectContaining({
          eventType: 'founder.updated',
          payload: { founderId: founder.id, change: 'mfa-enabled' },
        }),
      );
    });
  });

  describe('verifyMfaLoginCode', () => {
    it('rejects when MFA is not enabled for the founder', async () => {
      await expect(service.verifyMfaLoginCode(founder.id, '123456')).rejects.toThrow(
        AuthenticationError,
      );
    });

    it('rejects a wrong code once MFA is enabled', async () => {
      const { secret } = await service.startMfaEnrollment(founder.id);
      await service.confirmMfaEnrollment(founder.id, authenticator.generate(secret));

      await expect(service.verifyMfaLoginCode(founder.id, '000000')).rejects.toThrow(
        AuthenticationError,
      );
    });

    it('returns the founder on a correct code', async () => {
      const { secret } = await service.startMfaEnrollment(founder.id);
      await service.confirmMfaEnrollment(founder.id, authenticator.generate(secret));

      const result = await service.verifyMfaLoginCode(founder.id, authenticator.generate(secret));
      expect(result.id).toBe(founder.id);
    });
  });

  describe('disableMfa', () => {
    async function enroll(): Promise<string> {
      const { secret } = await service.startMfaEnrollment(founder.id);
      await service.confirmMfaEnrollment(founder.id, authenticator.generate(secret));
      return secret;
    }

    it('rejects a wrong password, even with a correct code, and leaves MFA enabled', async () => {
      const secret = await enroll();
      await expect(
        service.disableMfa(founder.id, 'wrong-password', authenticator.generate(secret)),
      ).rejects.toThrow(AuthenticationError);
      expect((await founders.findById(founder.id))?.mfaEnabled).toBe(true);
    });

    it('rejects a wrong code, even with the correct password, and leaves MFA enabled', async () => {
      await enroll();
      await expect(
        service.disableMfa(founder.id, 'correct-horse-battery-staple', '000000'),
      ).rejects.toThrow(AuthenticationError);
      expect((await founders.findById(founder.id))?.mfaEnabled).toBe(true);
    });

    it('disables MFA and clears the stored secret when both password and code are correct', async () => {
      const secret = await enroll();
      await service.disableMfa(
        founder.id,
        'correct-horse-battery-staple',
        authenticator.generate(secret),
      );

      const stored = await founders.findById(founder.id);
      expect(stored?.mfaEnabled).toBe(false);
      expect(stored?.mfaSecretEncrypted).toBeNull();
      expect(events.events).toContainEqual(
        expect.objectContaining({
          eventType: 'founder.updated',
          payload: { founderId: founder.id, change: 'mfa-disabled' },
        }),
      );
    });
  });
});
