import { describe, expect, it } from 'vitest';
import { decryptBuffer, encryptBuffer } from '../../src/lib/backup-encryption.js';

describe('backup-encryption', () => {
  it('round-trips a buffer through encrypt -> decrypt', () => {
    const plaintext = Buffer.from('backup bundle contents, could be JSON or file bytes');
    const encrypted = encryptBuffer(plaintext);
    expect(encrypted.equals(plaintext)).toBe(false);
    expect(decryptBuffer(encrypted).equals(plaintext)).toBe(true);
  });

  it('round-trips an empty buffer', () => {
    const encrypted = encryptBuffer(Buffer.alloc(0));
    expect(decryptBuffer(encrypted).length).toBe(0);
  });

  it('round-trips binary (non-UTF8) content, e.g. a PDF-like byte sequence', () => {
    const plaintext = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x01, 0x80]);
    const encrypted = encryptBuffer(plaintext);
    expect(decryptBuffer(encrypted).equals(plaintext)).toBe(true);
  });

  it('produces different ciphertext each time (random IV) for the same plaintext', () => {
    const plaintext = Buffer.from('same content twice');
    expect(encryptBuffer(plaintext).equals(encryptBuffer(plaintext))).toBe(false);
  });

  it('output is IV(12) + authTag(16) + ciphertext', () => {
    const plaintext = Buffer.from('hello');
    const encrypted = encryptBuffer(plaintext);
    expect(encrypted.length).toBe(12 + 16 + plaintext.length);
  });

  it('throws on a tampered ciphertext instead of returning wrong bytes', () => {
    const encrypted = encryptBuffer(Buffer.from('sensitive financial data'));
    const tampered = Buffer.from(encrypted);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1]! + 1) % 256;
    expect(() => decryptBuffer(tampered)).toThrow();
  });

  it('throws on a truncated/malformed buffer', () => {
    expect(() => decryptBuffer(Buffer.from('too short'))).toThrow(/too short/);
  });
});
