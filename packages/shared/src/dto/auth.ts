import type { IsoDateString } from '../common.js';
import type { FounderSummaryDto } from './founder.js';

/** Mirrors the response shape apps/api/src/routes/auth.ts's zod
 * `TokensResponse` schema already validates against — refresh always
 * returns this exact shape (a refresh token can only exist after MFA, if
 * enabled, was already verified once). Defined once here so the frontend
 * SDK types against the real contract instead of a hand-guessed duplicate. */
export interface AuthTokensDto {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: IsoDateString;
  founder: FounderSummaryDto;
}

/** `POST /auth/login`'s response when the founder has MFA enabled: no
 * tokens yet, just a short-lived `mfaToken` that only `POST
 * /auth/mfa/login-verify` accepts (Architecture SEC-02). */
export interface MfaChallengeDto {
  mfaRequired: true;
  mfaToken: string;
  expiresIn: number;
}

/** `POST /auth/login`'s response when no second factor is required —
 * either the founder has no MFA enrolled (rollout policy: temporarily
 * allowed) or the caller reached this via `POST /auth/mfa/login-verify`.
 * `mfaRequired: false` is the discriminant against `MfaChallengeDto`. */
export type FullLoginDto = { mfaRequired: false } & AuthTokensDto;

export type LoginResultDto = FullLoginDto | MfaChallengeDto;
