import { describe, expect, it } from 'vitest';
import { hashRefreshToken, ttlToMs } from '../../../src/services/auth-service/auth.service.js';

describe('ttlToMs', () => {
  it('parses seconds, minutes, hours, days', () => {
    expect(ttlToMs('45s')).toBe(45_000);
    expect(ttlToMs('15m')).toBe(900_000);
    expect(ttlToMs('12h')).toBe(43_200_000);
    expect(ttlToMs('30d')).toBe(2_592_000_000);
  });

  it('rejects unrecognized shapes loudly rather than guessing', () => {
    expect(() => ttlToMs('15')).toThrow(/Unrecognized TTL/);
    expect(() => ttlToMs('m15')).toThrow(/Unrecognized TTL/);
    expect(() => ttlToMs('2w')).toThrow(/Unrecognized TTL/);
    expect(() => ttlToMs('')).toThrow(/Unrecognized TTL/);
  });
});

describe('hashRefreshToken', () => {
  it('is deterministic and hex-shaped (sha256)', () => {
    const token = 'some-opaque-token';
    expect(hashRefreshToken(token)).toBe(hashRefreshToken(token));
    expect(hashRefreshToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('different tokens produce different hashes', () => {
    expect(hashRefreshToken('a')).not.toBe(hashRefreshToken('b'));
  });
});
