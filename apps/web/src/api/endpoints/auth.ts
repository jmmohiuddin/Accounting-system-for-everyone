import type { AuthTokensDto, LoginResultDto } from '@nfos/shared';
import { request } from '../http.js';

/** All calls here are `skipAuth: true` — login/mfa-login-verify have no
 * token to send yet (or, for the MFA step, only the short-lived challenge
 * token in the body), and refresh/logout authenticate via the refresh
 * token in the body, not an Authorization header; attaching a possibly-
 * stale access token here (or letting a 401 trigger `onUnauthorized`)
 * would be meaningless or recursive. See src/auth/auth-context.tsx for how
 * these compose into a session. The MFA enroll/disable calls DO need the
 * normal Authorization header (they act on the signed-in founder), so they
 * go through `request()` without `skipAuth`. */

export function login(name: string, password: string): Promise<LoginResultDto> {
  return request<LoginResultDto>('/auth/login', {
    method: 'POST',
    body: { name, password },
    skipAuth: true,
  });
}

/** Completes login after `login()` returned an MFA challenge. */
export function mfaLoginVerify(mfaToken: string, code: string): Promise<AuthTokensDto> {
  return request<AuthTokensDto>('/auth/mfa/login-verify', {
    method: 'POST',
    body: { mfaToken, code },
    skipAuth: true,
  });
}

export interface MfaEnrollmentStart {
  secret: string;
  otpauthUrl: string;
}

/** Starts (or restarts) TOTP enrollment for the signed-in founder. */
export function mfaEnrollStart(): Promise<MfaEnrollmentStart> {
  return request<MfaEnrollmentStart>('/auth/mfa/enroll', { method: 'POST' });
}

/** Confirms enrollment with a TOTP code and enables MFA. */
export function mfaEnrollVerify(code: string): Promise<void> {
  return request<void>('/auth/mfa/enroll/verify', { method: 'POST', body: { code } });
}

/** Disables MFA — requires the current password AND a current TOTP code. */
export function mfaDisable(password: string, code: string): Promise<void> {
  return request<void>('/auth/mfa/disable', { method: 'POST', body: { password, code } });
}

export function refresh(refreshToken: string): Promise<AuthTokensDto> {
  return request<AuthTokensDto>('/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
    skipAuth: true,
  });
}

export function logout(refreshToken: string): Promise<void> {
  return request<void>('/auth/logout', {
    method: 'POST',
    body: { refreshToken },
    skipAuth: true,
  });
}
