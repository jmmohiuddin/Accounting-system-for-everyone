import { describe, expect, it } from 'vitest';
import { decryptMfaSecret, encryptMfaSecret } from '../../src/lib/mfa-encryption.js';

describe('mfa-encryption', () => {
  it('round-trips a secret through encrypt -> decrypt', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const encrypted = encryptMfaSecret(secret);
    expect(encrypted).not.toBe(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptMfaSecret(encrypted)).toBe(secret);
  });

  it('produces a different ciphertext each time (random IV) for the same secret', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    expect(encryptMfaSecret(secret)).not.toBe(encryptMfaSecret(secret));
  });

  it('is three dot-separated base64 segments (iv.authTag.ciphertext)', () => {
    const encrypted = encryptMfaSecret('JBSWY3DPEHPK3PXP');
    expect(encrypted.split('.')).toHaveLength(3);
  });

  it('throws on a tampered ciphertext instead of returning a wrong value', () => {
    const encrypted = encryptMfaSecret('JBSWY3DPEHPK3PXP');
    const [iv, authTag, ciphertext] = encrypted.split('.');
    const tampered = `${iv}.${authTag}.${Buffer.from('tampered-bytes!!').toString('base64')}${ciphertext?.slice(-2)}`;
    expect(() => decryptMfaSecret(tampered)).toThrow();
  });

  it('throws on a malformed (non three-part) value', () => {
    expect(() => decryptMfaSecret('not-a-valid-encrypted-value')).toThrow(/Malformed/);
    expect(() => decryptMfaSecret('a.b')).toThrow(/Malformed/);
    expect(() => decryptMfaSecret('')).toThrow(/Malformed/);
  });
});
