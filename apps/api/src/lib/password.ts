import argon2 from 'argon2';

/**
 * Password hashing utility (Argon2id — the current recommended default).
 * Phase 1 will call these from the real founder-login service; nothing here
 * is wired to a database table yet.
 */
export async function hashPassword(plainText: string): Promise<string> {
  return argon2.hash(plainText, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plainText: string): Promise<boolean> {
  return argon2.verify(hash, plainText);
}
