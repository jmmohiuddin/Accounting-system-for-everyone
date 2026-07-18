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
 */
export interface AuthService {
  /** Throws AuthenticationError (single, uniform message) on any failure. */
  verifyCredentials(name: string, password: string): Promise<Founder>;
  issueRefreshToken(founderId: string): Promise<IssuedRefreshToken>;
  /** Rotates a presented refresh token; throws AuthenticationError if it is
   * unknown, expired, or revoked (revoked ⇒ replay ⇒ all sessions revoked). */
  rotateRefreshToken(token: string): Promise<RotatedRefreshToken>;
  /** Logout — revokes the presented token if it is active. Idempotent:
   * unknown/already-revoked tokens are a no-op, never an error. */
  revokeRefreshToken(token: string): Promise<void>;
}
