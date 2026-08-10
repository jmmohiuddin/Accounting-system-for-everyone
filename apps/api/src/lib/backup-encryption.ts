import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Backup Engine (Architecture §29, founder decision 2026-08-10) —
 * client-side encryption for backup bundles (BK-02), same AES-256-GCM
 * shape as lib/mfa-encryption.ts but operating on raw Buffers (a JSON
 * export blob, or a Documents Vault file's bytes) rather than a single
 * short string, and writing binary output for a file on disk instead of
 * a base64-joined DB column value.
 *
 * The key comes only from `BACKUP_ENCRYPTION_KEY` (env, 32 bytes) — its
 * own dedicated key, never derived from or shared with
 * MFA_ENCRYPTION_KEY, which protects a different kind of secret with a
 * different rotation contract.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // GCM's recommended nonce length
const AUTH_TAG_LENGTH = 16;

function keyBuffer(): Buffer {
  return Buffer.from(env.BACKUP_ENCRYPTION_KEY, 'hex');
}

/** Output layout: `[12-byte IV][16-byte auth tag][ciphertext...]`. */
export function encryptBuffer(plaintext: Buffer): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, keyBuffer(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, ciphertext]);
}

/** Decrypts a value produced by `encryptBuffer`. Throws (never returns
 * wrong-but-plausible bytes) if the input is too short or the auth tag
 * doesn't verify — a corrupted or tampered backup must fail loudly. */
export function decryptBuffer(encrypted: Buffer): Buffer {
  if (encrypted.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Malformed encrypted backup data: buffer too short');
  }
  const iv = encrypted.subarray(0, IV_LENGTH);
  const authTag = encrypted.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = encrypted.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = createDecipheriv(ALGORITHM, keyBuffer(), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
