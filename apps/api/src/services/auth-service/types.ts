import type { Founder } from '@prisma/client';

/** A newly-issued refresh token. `token` is the opaque secret handed to the
 * client exactly once — only its SHA-256 hash is ever stored. */
export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

export interface RotatedRefreshToken extends IssuedRefreshToken {
  founderId: string;
}

/** Returned by `startMfaEnrollment` — `secret` is shown to the founder
 * exactly once (manual entry fallback); `otpauthUrl` is what the frontend
 * renders as a QR code. Neither value is ever stored in plaintext. */
export interface MfaEnrollmentStart {
  secret: string;
  otpauthUrl: string;
}

/**
 * Founder authentication (Phase 1C). Owns every auth RULE — credential
 * verification, refresh-token issuance/rotation/revocation, replay
 * response. Deliberately framework-free: JWT signing is transport
 * plumbing and stays in the auth controller (which has the Fastify JWT
 * instance); this service never sees an access token.
 *
 * Security posture:
 *  - Passwords: Argon2id, verified in constant shape (an unknown founder
 *    name costs one dummy verification, so response timing does not reveal
 *    which of the two names is valid).
 *  - Refresh tokens: 256-bit opaque randoms; storage sees SHA-256 hashes
 *    only. Every refresh rotates: the presented token is revoked and
 *    linked to its replacement.
 *  - Replay: presenting a revoked token is treated as theft — every
 *    session that founder has is revoked immediately.
 *  - MFA (Architecture SEC-02, founder decision 2026-07-20): TOTP secrets
 *    are application-level encrypted at rest (lib/mfa-encryption.ts), never
 *    plaintext, never hashed. Recovery is CLI-only (`auth:reset-mfa`) —
 *    there are deliberately no recovery codes. Disabling MFA requires BOTH
 *    the current password and a current TOTP code; a valid session alone
 *    is never sufficient. Rollout is opt-in: a founder without MFA enrolled
 *    keeps logging in with password only until they choose to enroll.
 */
export interface AuthService {
  /** Throws AuthenticationError (single, uniform message) on any failure. */
  verifyCredentials(name: string, password: string): Promise<Founder>;
  /** Same credential check as `verifyCredentials`, keyed by founder id
   * instead of name — used for re-authentication of an already-identified
   * founder (MFA disable), never for login itself. */
  verifyCredentialsById(founderId: string, password: string): Promise<Founder>;
  issueRefreshToken(founderId: string): Promise<IssuedRefreshToken>;
  /** Rotates a presented refresh token; throws AuthenticationError if it is
   * unknown, expired, or revoked (revoked ⇒ replay ⇒ all sessions revoked). */
  rotateRefreshToken(token: string): Promise<RotatedRefreshToken>;
  /** Logout — revokes the presented token if it is active and returns the
   * founder it belonged to (for the auth.logout audit event); returns
   * null for an unknown/already-revoked token. Idempotent either way —
   * never an error. */
  revokeRefreshToken(token: string): Promise<string | null>;
  /** Read-only, name -> id lookup — used only to attribute a failed login
   * attempt to a real founder in the audit trail (Architecture §22
   * AT-01) without changing the login response itself, which stays
   * uniform regardless (Auth Service's own timing-safe design). */
  lookupFounderIdByName(name: string): Promise<string | null>;

  /** Begins (or restarts) enrollment: generates a new TOTP secret, stores
   * it encrypted as PENDING (does not enable MFA), returns the plaintext
   * secret + otpauth URL for the founder to add to an authenticator app.
   * Calling this again before verifying replaces the pending secret. */
  startMfaEnrollment(founderId: string): Promise<MfaEnrollmentStart>;
  /** Confirms enrollment: checks `code` against the pending secret and, on
   * success, enables MFA. Throws AuthenticationError on a wrong code or if
   * no enrollment is pending. */
  confirmMfaEnrollment(founderId: string, code: string): Promise<void>;
  /** Checks `code` against a founder's already-ENABLED secret — used by the
   * login-verify step (second factor after password). Throws
   * AuthenticationError if MFA isn't enabled or the code is wrong. */
  verifyMfaLoginCode(founderId: string, code: string): Promise<Founder>;
  /** Disables MFA: requires both the current password and a current TOTP
   * code (a valid session token alone is not sufficient — founder decision
   * 2026-07-20). Clears the stored secret entirely; no recovery codes are
   * generated or retained. */
  disableMfa(founderId: string, password: string, code: string): Promise<void>;
}
