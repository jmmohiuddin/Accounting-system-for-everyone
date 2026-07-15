import { authenticator } from 'otplib';
import { env } from '../config/env.js';

/**
 * TOTP MFA utility (Architecture SEC-02: mandatory MFA for both founders).
 * Phase 1 wires this into the real enrollment/login flow; this module only
 * provides the primitives so that plumbing exists before business logic does.
 */
export function generateMfaSecret(): string {
  return authenticator.generateSecret();
}

export function buildMfaOtpAuthUrl(founderEmailOrName: string, secret: string): string {
  return authenticator.keyuri(founderEmailOrName, env.MFA_ISSUER, secret);
}

export function verifyMfaToken(token: string, secret: string): boolean {
  return authenticator.verify({ token, secret });
}
