import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Application-level encryption for TOTP secrets at rest (Architecture
 * SEC-02, per founder decision 2026-07-20): a TOTP secret is a live
 * credential the server must recover verbatim to check a 6-digit code, so
 * it cannot be a one-way hash like a password — but it also must never sit
 * in the database as plaintext. AES-256-GCM with a random IV per call and
 * an authentication tag (tamper-evident: decryption fails loudly on any
 * modification, not silently on garbage output).
 *
 * The key comes only from `MFA_ENCRYPTION_KEY` (env, 32 bytes) — never
 * derived from a JWT secret, which has a different rotation contract.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // GCM's recommended nonce length

function keyBuffer(): Buffer {
  return Buffer.from(env.MFA_ENCRYPTION_KEY, 'hex');
}

/** Encrypts a plaintext TOTP secret. Output format:
 * `<ivBase64>.<authTagBase64>.<ciphertextBase64>` — stored verbatim in
 * Founder.mfaSecretEncrypted. */
export function encryptMfaSecret(plainSecret: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, keyBuffer(), iv);
  const ciphertext = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${ciphertext.toString('base64')}`;
}

/** Decrypts a value produced by `encryptMfaSecret`. Throws (never returns
 * a wrong-but-plausible value) if the ciphertext is malformed or the
 * auth tag doesn't verify — a corrupted/tampered secret must fail loudly,
 * not silently produce a secret that never validates a real code. */
export function decryptMfaSecret(encrypted: string): string {
  const [ivB64, authTagB64, ciphertextB64] = encrypted.split('.');
  if (!ivB64 || !authTagB64 || !ciphertextB64) {
    throw new Error('Malformed encrypted MFA secret');
  }
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');

  const decipher = createDecipheriv(ALGORITHM, keyBuffer(), iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}
