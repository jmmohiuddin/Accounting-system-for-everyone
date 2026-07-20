import type { Founder } from '@prisma/client';

/**
 * Persistence for the Founder aggregate. Deliberately contains no rule
 * about how many founders may exist (Architecture SEC-01's "exactly two,
 * ever") or what a founder's derived equity is -- those are Service Layer
 * concerns (Equity Engine, Balance Engine). This repository only reads and
 * writes rows.
 */
export interface FounderRepository {
  /** All founders, ordered by name -- exactly the ordering every current
   * caller already depends on. */
  findAll(): Promise<Founder[]>;
  findById(id: string): Promise<Founder | null>;
  /** Login lookup -- founder name is the unique login identifier (a private
   * 2-founder system has no separate username/email concept). */
  findByName(name: string): Promise<Founder | null>;
  /** Persists a new Argon2id password hash. Storage only -- hashing and
   * password policy live in the Auth Service / set-password CLI. */
  setPasswordHash(id: string, passwordHash: string): Promise<void>;

  /** Stores a pending (not-yet-confirmed) encrypted TOTP secret, without
   * enabling MFA -- enrollment-verify flips `mfaEnabled` separately once a
   * real code has been checked against it. Overwrites any previous pending
   * secret (Storage only; encryption lives in lib/mfa-encryption.ts). */
  setPendingMfaSecret(id: string, encryptedSecret: string): Promise<void>;
  /** Marks MFA enabled for a founder that already has an encrypted secret
   * stored (enrollment-verify's success path). */
  enableMfa(id: string): Promise<void>;
  /** Clears both the encrypted secret and the enabled flag -- used by
   * MFA-disable (password + TOTP re-verification) and the CLI break-glass
   * reset (auth:reset-mfa). There are deliberately no recovery codes. */
  disableMfa(id: string): Promise<void>;
}
